import { ActivityMapper } from '../../hooks/process/activity-map'
import { DEFAULT_CONFIG } from '../../hooks/process/config'
import { TaskTags } from '../../hooks/process/analysis/task-tags'
import { GoalGrouper, type TaskGroup } from './goal-grouper'
import { GoalNamer } from './goal-namer'
import { FileNames } from './file-names'
import { ProofFinder, type Proof } from './proof-finder'
import { ProofLinks } from './proof-links'
import { RejectedWork } from './rejected-work'
import { StepKind } from './step-kind'
import type { GoalTokens, TokenEfficiency, TokenTally, TokenUse, WasteReason } from './token-efficiency'
import type { TokenEfficiencyInput } from './token-efficiency-input'
import { NO_TOKEN_GOALS } from './token-goals'
import { TokenLog, type TokenTask } from './token-log'
import { TopicFilter } from './topic-filter'
import { WasteFinder } from './waste-finder'
import { WorkUnit } from './work-unit'

/** where the output of one step went */
export interface StepUse { stepId: string; taskId: string; tokens: number; use: TokenUse; reason: WasteReason | null }

const WORST = 5

/** what a row of the result needs to know besides its steps */
interface Row { id: string; name: string; from: GoalTokens['from']; proof: GoalTokens['proof']; taskIds: string[]; key?: string }

/** Of the tokens the model wrote for a goal, how many have a trace to a result that stood. Rules in docs/token-efficiency.md. */
export class TokenEfficiencyMeter {
  static measure(input: TokenEfficiencyInput): TokenEfficiency {
    return TokenEfficiencyMeter.sort(input).result
  }

  /** the measure, and the use of every step that wrote tokens */
  static sort(input: TokenEfficiencyInput): { result: TokenEfficiency; steps: StepUse[] } {
    const log = new TokenLog(input.events)
    const saved = input.saved ?? NO_TOKEN_GOALS
    const marks = input.marks ?? {}
    const kinds = new StepKind(input.mapper ?? ActivityMapper.shared(DEFAULT_CONFIG.mapping))
    const branches = GoalGrouper.branchesOf(log, input.sessionBranches)
    const rejected = RejectedWork.find(log)
    const proofs = new ProofFinder(log, kinds, rejected, marks).find()

    const topic = new TopicFilter(log, new Set(Object.values(branches)))
    const byUser = new Set(saved.aside)
    const kept = new Set([...saved.keep, ...saved.goals.flatMap((g) => g.taskIds), ...Object.keys(marks)])
    const aside: TokenEfficiency['aside'] = []
    const onTopic: TokenTask[] = []
    const steps: StepUse[] = []
    for (const task of log.tasks.values()) {
      const by = byUser.has(task.id) ? 'user' as const : !kept.has(task.id) && topic.isAside(task) ? 'rule' as const : null
      if (by === null) {
        onTopic.push(task)
        continue
      }
      aside.push({ taskId: task.id, name: GoalNamer.ofTask(task), tokens: log.tokensOf(task), by })
      for (const i of task.at) TokenEfficiencyMeter.add(steps, log, i, 'aside', null)
    }

    const waste = new WasteFinder(log, kinds, rejected, marks)
    const goals: GoalTokens[] = []
    const groups = new GoalGrouper(log, branches, saved).group(onTopic, proofs)
    const proofsOf = (group: TaskGroup): Proof[] => group.tasks.flatMap((t) => proofs.get(t.id) ?? [])
    // the outcomes of one session follow from each other: work after the first can lead to the next
    const bySession = new Map<string, TaskGroup[]>()
    for (const g of groups) {
      if (g.from !== 'outcome') continue
      const session = g.tasks[0]!.sessionId
      const list = bySession.get(session)
      if (list === undefined) bySession.set(session, [g])
      else list.push(g)
    }
    const names = new FileNames(log.events.flatMap((e) => e.file_paths))
    const linksOf = (list: TaskGroup[]): ProofLinks => new ProofLinks(log, kinds, names, rejected, TokenEfficiencyMeter.placesOf(list), list.flatMap(proofsOf))
    const inSession = new Map([...bySession].map(([session, list]) => [session, linksOf(list)]))
    const keys = TokenEfficiencyMeter.keysOf(log, groups)
    const namer = new GoalNamer(log, kinds)
    namer.nameAll(groups, keys)
    const unitName = (unit: WorkUnit, i: number): string => namer.unitName(unit, i)
    const rest: { steps: StepUse[]; taskIds: string[] } = { steps: [], taskIds: [] }
    for (const group of groups) {
      const own = TokenEfficiencyMeter.uses(log, group, group.from === 'outcome' ? inSession.get(group.tasks[0]!.sessionId)! : linksOf([group]), waste)
      for (const s of own) steps.push(s)
      const taskIds = group.tasks.map((t) => t.id)
      if (group.from === null) {
        for (const s of own) rest.steps.push(s)
        rest.taskIds.push(...taskIds)
      } else goals.push(TokenEfficiencyMeter.goal({ id: group.id, name: group.name, from: group.from, proof: ProofFinder.best(proofsOf(group)), taskIds, key: keys.get(group.id)! }, own, log, unitName))
    }

    const working = [...log.tasks.values()].filter((t) => t.at.some((i) => StepKind.isWork(log.events[i]!)))
    const result: TokenEfficiency = {
      method: 1,
      project: TokenEfficiencyMeter.goal({ id: 'project', name: 'Whole project', from: 'outcome', proof: ProofFinder.best([...proofs.values()].flat()), taskIds: onTopic.map((t) => t.id) }, steps, log, unitName),
      goals: goals.sort((a, b) => TokenEfficiencyMeter.counted(b.tally) - TokenEfficiencyMeter.counted(a.tally)),
      rest: rest.taskIds.length === 0 ? null : TokenEfficiencyMeter.goal({ id: 'rest', name: 'Work in no goal', from: 'outcome', proof: null, taskIds: rest.taskIds }, rest.steps, log, unitName),
      proofs: {
        commits: log.events.filter((e) => e.event_type === 'commit').length,
        countedTestPasses: log.events.filter((e) => kinds.testResult(e) === 'pass').length,
        approvals: [...proofs.values()].flat().filter((p) => p.kind === 'approval').length,
        marks: [...log.tasks.keys()].filter((id) => marks[id] === 'done').length,
      },
      aside: aside.sort((a, b) => b.tokens - a.tokens),
      tasks: { total: working.length, measured: working.filter((t) => log.tokensOf(t) > 0).length },
    }
    return { result, steps }
  }

  /** everything the figure is a share of: what was left out as off topic is not in it */
  static counted(t: TokenTally): number {
    return t.reached + t.unproven + TokenEfficiencyMeter.wasted(t)
  }

  static wasted(t: TokenTally): number {
    return Object.values(t.wasted).reduce((sum, n) => sum + n, 0)
  }

  private static placesOf(groups: TaskGroup[]): number[] {
    return groups.flatMap((g) => g.tasks.flatMap((t) => t.at)).sort((a, b) => a - b)
  }

  private static uses(log: TokenLog, group: TaskGroup, links: ProofLinks, finder: WasteFinder): StepUse[] {
    const at = TokenEfficiencyMeter.placesOf([group])
    const waste = finder.find(at)
    const out: StepUse[] = []
    for (const i of at) {
      const reason = waste.get(i) ?? null
      TokenEfficiencyMeter.add(out, log, i, reason !== null ? 'wasted' : links.holds(i) ? 'reached' : 'unproven', reason)
    }
    return out
  }

  private static add(out: StepUse[], log: TokenLog, i: number, use: TokenUse, reason: WasteReason | null): void {
    const e = log.events[i]!
    const tokens = TokenLog.output(e)
    if (tokens > 0) out.push({ stepId: e.id, taskId: TaskTags.key(e), tokens, use, reason })
  }

  /** "g1" is the goal that started first, so a goal keeps its key while the log grows */
  private static keysOf(log: TokenLog, groups: TaskGroup[]): Map<string, string> {
    const first = (g: TaskGroup): number => g.tasks.reduce((low, t) => Math.min(low, t.at[0]!), Infinity)
    return new Map(groups.filter((g) => g.from !== null).sort((a, b) => first(a) - first(b)).map((g, k) => [g.id, `g${k + 1}`]))
  }

  /** the units of work that most tokens without a trace to a result are in */
  private static largestUnproven(steps: StepUse[], log: TokenLog, taskIds: string[], nameOf: (unit: WorkUnit, i: number) => string): NonNullable<GoalTokens['unproven']> {
    const sums = new Map<string, { tokens: number; largest: StepUse }>()
    for (const s of steps) {
      if (s.use !== 'unproven') continue
      const id = WorkUnit.idOf(log.events[log.place.get(s.stepId)!]!)
      const have = sums.get(id)
      if (!have) sums.set(id, { tokens: s.tokens, largest: s })
      else {
        have.tokens += s.tokens
        if (s.tokens > have.largest.tokens) have.largest = s
      }
    }
    const top = [...sums].sort((a, b) => b[1].tokens - a[1].tokens).slice(0, WORST)
    const units = new Map(top.map(([id, { largest }]) => [id, new WorkUnit(id, largest.taskId, log.events[log.place.get(largest.stepId)!]!.actor.agent_id ?? null)]))
    if (top.length > 0) {
      for (const taskId of taskIds) for (const i of log.tasks.get(taskId)!.at) units.get(WorkUnit.idOf(log.events[i]!))?.at.push(i)
    }
    return top.map(([id, { tokens, largest }]) => ({ stepId: largest.stepId, taskId: largest.taskId, name: nameOf(units.get(id)!, log.place.get(largest.stepId)!), tokens }))
  }

  private static goal(row: Row, steps: StepUse[], log: TokenLog, nameOf: (unit: WorkUnit, i: number) => string): GoalTokens {
    const tally: TokenTally = { reached: 0, wasted: { failed: 0, repeated: 0, redone: 0, corrected: 0, dropped: 0 }, unproven: 0, aside: 0 }
    for (const s of steps) {
      if (s.use === 'wasted') tally.wasted[s.reason!] += s.tokens
      else tally[s.use] += s.tokens
    }
    const counted = TokenEfficiencyMeter.counted(tally)
    return {
      ...row, tally,
      low: counted === 0 ? null : tally.reached / counted,
      high: counted === 0 ? null : (tally.reached + tally.unproven) / counted,
      ...TokenEfficiencyMeter.span(log, row.taskIds),
      unproven: TokenEfficiencyMeter.largestUnproven(steps, log, row.taskIds, nameOf),
      worst: steps.filter((s) => s.use === 'wasted').sort((a, b) => b.tokens - a.tokens).slice(0, WORST)
        .map((s) => ({ stepId: s.stepId, taskId: s.taskId, reason: s.reason!, tokens: s.tokens })),
    }
  }

  /** first and last time of its steps; none for a row without tasks */
  private static span(log: TokenLog, taskIds: string[]): { since?: number; until?: number } {
    let [since, until] = [Infinity, -Infinity]
    for (const id of taskIds) {
      const { at } = log.tasks.get(id)!
      since = Math.min(since, log.events[at[0]!]!.ts)
      until = Math.max(until, log.events[at.at(-1)!]!.ts)
    }
    return since === Infinity ? {} : { since, until }
  }
}
