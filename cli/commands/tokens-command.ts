import { ActivityMapper } from '../../hooks/process/activity-map'
import type { ProcessEvent } from '../../hooks/process/event'
import { FileTaskMarkStore } from '../judge/file-task-mark-store'
import { JudgeText } from '../judge/judge-text'
import { taskIdOf } from '../judge/task-mark'
import { TokenBill, type PriceWeights, type TokenBillResult } from '../tokens/token-bill'
import type { GoalTokens, ProofKind, TokenEfficiency, WasteReason } from '../tokens/token-efficiency'
import { TokenEfficiencyMeter } from '../tokens/token-efficiency-meter'
import { TokenGoalStore } from '../tokens/token-goal-store'
import { TokenLog } from '../tokens/token-log'
import { TokenWords } from '../tokens/token-words'
import { CaseData } from './case-data'
import type { CliEnv } from './cli-env'

const USAGE = [
  'usage: tokens <case> [--goal <name>] [--weights <weights>] [--json] [--root <eventsRoot>]',
  '       tokens <case> --aside <task> | --keep <task>',
  '       tokens <case> --name "<goal>" --tasks <task,task> | --unname "<goal>"',
].join('\n')
const WEIGHT_HINT = 'Tokens of each kind cost different amounts. Add --weights input=..,output=..,cache-read=..,cache-write=.. from your price list to see where the cost is.'
const TOP = 8
/** a range wider than this says little; then the log's own proofs are counted out */
const WIDE = 0.6
const RANGE = 'The low end is the output the log ties to a result that stood; the high end adds output that nothing ties to one and nothing shows to be in vain.'
const ASIDE_TOP = 10
const VALUES = new Set(['--root', '--goal', '--weights', '--aside', '--keep', '--name', '--tasks', '--unname'])

const WASTE: WasteReason[] = ['corrected', 'redone', 'failed', 'repeated', 'dropped']
const PROOF: Record<ProofKind, string> = {
  mark: 'you marked it done', commit: 'committed', tests: 'its tests passed', approval: 'you approved it',
}

/** how much of what the model wrote reached a result that stood, for a project and each goal in it */
export class TokensCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const flags = new Map<string, string>()
    const names: string[] = []
    let json = false
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!
      if (a === '--json') json = true
      else if (VALUES.has(a) && args[i + 1] !== undefined && !flags.has(a)) flags.set(a, args[++i]!)
      else if (a.startsWith('--')) return TokensCommand.usage(env)
      else names.push(a)
    }
    const [name] = names
    const says = ['--aside', '--keep', '--name', '--unname'].filter((f) => flags.has(f))
    if (name === undefined || names.length !== 1 || says.length > 1 || flags.has('--name') !== flags.has('--tasks')) return TokensCommand.usage(env)
    if (says.length > 0 && (json || flags.has('--goal') || flags.has('--weights'))) return TokensCommand.usage(env)
    // one goal's answer has no bill to weigh
    if (flags.has('--goal') && flags.has('--weights')) return TokensCommand.usage(env)
    const weightsText = flags.get('--weights')
    const weights = weightsText === undefined ? null : TokenBill.weights(weightsText)
    if (weightsText !== undefined && weights === null) {
      env.err(`Bad --weights value. Use: --weights input=1,output=5,cache-read=0.1,cache-write=1.25.\n${USAGE}`)
      return 2
    }

    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const events = await CaseData.events(env, name, config)
    if (events.length === 0) {
      env.err(`No events for ${name}.${await CaseData.known(env)}`)
      return 1
    }
    const store = new TokenGoalStore(env.files, TokenGoalStore.pathFor(env.pipelineDir, name))
    const marksStore = new FileTaskMarkStore(env.files, FileTaskMarkStore.pathFor(env.pipelineDir))
    // without what the user said, the figure could be wrong, so there is none
    const goalsWhy = await TokensCommand.unreadable(() => store.load())
    if (goalsWhy !== null) {
      env.err(`Not measured: what you said about the goals of ${name} cannot be read. ${goalsWhy}. Correct that file, or move it away to start over: your named goals and the tasks you left out or put back are in it.`)
      return 1
    }
    if (says.length === 1) return TokensCommand.say(says[0]!, flags, events, store, env)

    const marksWhy = await TokensCommand.unreadable(() => marksStore.load())
    if (marksWhy !== null) {
      env.err(`Not measured: your marks on tasks cannot be read. ${marksWhy}. The file is ${FileTaskMarkStore.pathFor(env.pipelineDir)}; correct it, or put back the copy next to it that ends in .bak.`)
      return 1
    }
    const marks = await marksStore.load()
    const result = TokenEfficiencyMeter.measure({
      events, saved: await store.load(), mapper: ActivityMapper.shared(config.mapping),
      marks: Object.fromEntries(marks.map((m) => [taskIdOf(m.input), m.mark])),
      sessionBranches: await env.sessionBranches?.([...new Set(events.map((e) => e.session_id))]),
    })
    const wanted = flags.get('--goal')
    if (wanted !== undefined) {
      const said = wanted.toLowerCase()
      const same = result.goals.filter((g) => g.key === said || g.id === wanted)
      const named = result.goals.filter((g) => g.name.toLowerCase() === said)
      const [goal, ...others] = [same, named, result.goals.filter((g) => g.name.toLowerCase().includes(said))].find((l) => l.length > 0) ?? []
      if (goal === undefined) {
        env.err(`No goal in ${name} is called ${JudgeText.clean(wanted)}. See the goals with: tokens ${name}`)
        return 1
      }
      if (others.length > 0) {
        env.err([`${others.length + 1} goals in ${name} match "${JudgeText.clean(wanted)}". Say which one by its key:`, ...[goal, ...others].map((g) => `  ${TokensCommand.line(g)}`)].join('\n'))
        return 2
      }
      env.out(json ? JSON.stringify({ case: name, goal }, null, 2) : TokensCommand.goalText(goal).join('\n'))
      return 0
    }
    const bill = TokenBill.of(events, weights)
    env.out(json ? JSON.stringify({ case: name, ...result, bill }, null, 2) : [...TokensCommand.text(name, result), ...TokensCommand.billText(bill, weights)].join('\n'))
    return 0
  }

  /** why a file of the user's cannot be read; null when it can */
  private static async unreadable(load: () => Promise<unknown>): Promise<string | null> {
    try {
      await load()
      return null
    } catch (e) {
      return JudgeText.clean(e instanceof Error ? e.message : String(e), 400)
    }
  }

  private static usage(env: CliEnv): number {
    env.err(USAGE)
    return 2
  }

  private static async say(flag: string, flags: Map<string, string>, events: ProcessEvent[], store: TokenGoalStore, env: CliEnv): Promise<number> {
    if (flag === '--unname') return TokensCommand.unname(flags.get(flag)!, store, env)
    const known = [...new TokenLog(events).tasks.keys()]
    const asked = (flag === '--name' ? flags.get('--tasks')! : flags.get(flag)!).split(',').map((t) => t.trim()).filter(Boolean)
    const ids: string[] = []
    for (const id of asked) {
      const hits = known.includes(id) ? [id] : known.filter((k) => k.startsWith(id.split('/')[0]!) && k.split('/')[1] === id.split('/')[1])
      if (hits.length !== 1) {
        env.err(`${hits.length === 0 ? 'No task' : 'More than one task'} here is called ${JudgeText.clean(id)}. A task id looks like ${TokensCommand.short(known[0]!)}. Nothing was changed.`)
        return 1
      }
      ids.push(hits[0]!)
    }
    if (ids.length === 0 || (flag !== '--name' && ids.length !== 1)) return TokensCommand.usage(env)
    if (flag === '--aside') {
      await store.leaveOut(ids[0]!)
      env.out(`Left out ${TokensCommand.short(ids[0]!)}: it no longer counts, for or against.`)
    } else if (flag === '--keep') {
      await store.putBack(ids[0]!, await TokensCommand.ruleLeavesOut(ids[0]!, events, store))
      env.out(`Put back ${TokensCommand.short(ids[0]!)}: it counts again.`)
    } else {
      const goal = TokenGoalStore.cleanName(flags.get('--name')!)
      if (goal === '') return TokensCommand.usage(env)
      await store.name(goal, ids)
      env.out(`"${goal}" is now a goal with ${TokensCommand.many(ids.length, 'task')}.`)
    }
    return 0
  }

  private static async unname(wanted: string, store: TokenGoalStore, env: CliEnv): Promise<number> {
    const goal = TokenGoalStore.cleanName(wanted)
    if (await store.unname(goal)) {
      env.out(`"${goal}" is no longer a goal of yours. Its tasks are sorted by the rules again.`)
      return 0
    }
    const names = (await store.load()).goals.map((g) => `"${JudgeText.clean(g.name)}"`)
    env.err(`You named no goal "${goal}". ${names.length === 0 ? 'You have named none here.' : `You named: ${names.join(', ')}.`} Nothing was changed.`)
    return 1
  }

  /** whether the off-topic rule would leave the task out if the user had said nothing about it */
  private static async ruleLeavesOut(id: string, events: ProcessEvent[], store: TokenGoalStore): Promise<boolean> {
    const now = await store.load()
    const saved = { ...now, aside: now.aside.filter((t) => t !== id), keep: now.keep.filter((t) => t !== id) }
    return TokenEfficiencyMeter.measure({ events, saved }).aside.some((a) => a.taskId === id)
  }

  private static text(name: string, r: TokenEfficiency): string[] {
    const p = r.project
    const total = TokenEfficiencyMeter.counted(p.tally)
    const lines: string[] = []
    if (p.low === null) {
      lines.push(p.tally.aside > 0 ? 'Not measured: everything in the log was left out as off topic.' : 'Not measured: this log does not say how much the model wrote.')
    } else {
      lines.push(TokensCommand.answer(p))
      if (p.low !== p.high) lines.push(RANGE)
      lines.push(`${name}: the model wrote ${TokensCommand.count(total)} tokens in ${TokensCommand.many(r.tasks.measured - r.aside.filter((a) => a.tokens > 0).length, 'task')}.`)
      if (r.tasks.measured < r.tasks.total) lines.push(`Not measured: ${r.tasks.total - r.tasks.measured} of ${r.tasks.total} tasks, whose log holds no token count. They are not in this figure.`)
      if (p.high! - p.low! > WIDE) {
        lines.push(`The range is wide: this log holds ${TokensCommand.many(r.proofs!.commits, 'commit')} and ${r.proofs!.countedTestPasses} test ${r.proofs!.countedTestPasses === 1 ? 'pass' : 'passes'} with a count, so little can be tied to a result.`)
        lines.push(`Claude Code's own transcripts may hold more. To look: backfill <project folder> --out <new folder>, then tokens ${name} --root <new folder>`)
      }
      lines.push('', 'Where it went', ...TokensCommand.parts(p))
      lines.push('', 'Goals')
      const goals = r.goals.filter((g) => g.low !== null)
      if (goals.length === 0) lines.push('  No goal found: no feature branch, and nothing that was committed, tested or approved.')
      for (const g of goals.slice(0, TOP)) lines.push(`  ${TokensCommand.line(g)}: ${TokensCommand.share(g)} (${TokensCommand.proof(g)})`)
      if (goals.length > TOP) lines.push(`  and ${goals.length - TOP} more; --json has them all`)
      if (r.rest && r.rest.low !== null) lines.push(`  ${TokensCommand.count(TokenEfficiencyMeter.counted(r.rest.tally))} more in no goal: no commit, counted test pass or approval came after it`)
      if (goals.length > 0) lines.push(`One goal: tokens ${name} --goal ${goals[0]!.key}`)
      lines.push(...TokensCommand.unproven(p))
    }
    if (r.aside.length > 0) {
      lines.push('', `Left out as off topic: ${TokensCommand.many(r.aside.length, 'task')}, ${TokensCommand.count(p.tally.aside)} tokens`)
      for (const a of r.aside.slice(0, ASIDE_TOP)) lines.push(`  ${TokensCommand.short(a.taskId)}  ${JudgeText.clean(a.name, 70)}${a.by === 'user' ? ' (by you)' : ''}`)
      if (r.aside.length > ASIDE_TOP) lines.push(`  and ${r.aside.length - ASIDE_TOP} more; --json has them all`)
      lines.push(`Put one back: tokens ${name} --keep ${TokensCommand.short(r.aside[0]!.taskId)}`)
    } else lines.push('', 'Nothing was left out as off topic.')
    if (p.taskIds.length > 0) lines.push(`Leave a task out: tokens ${name} --aside <task>, with a task id like ${TokensCommand.short(p.taskIds.at(-1)!)}`)
    return lines
  }

  private static billText(bill: TokenBillResult, weights: PriceWeights | null): string[] {
    const lines = ['', 'All tokens']
    if (bill.total === null) {
      lines.push('  Not measured: this log holds no token counts.')
      return lines
    }
    const t = bill.total
    const sum = t.input + t.output + t.cacheRead + t.cacheWrite
    const noCache = t.cacheRead === 0 && t.cacheWrite === 0
    const kind = (label: string, n: number, measured = true): string =>
      measured
        ? `  ${label.padEnd(23)}${TokensCommand.count(n)} (${TokenWords.percent(n / sum)})`
        : `  ${label.padEnd(23)}not measured`
    lines.push(
      kind('Read again from cache', t.cacheRead, !noCache),
      kind('Written to cache', t.cacheWrite, !noCache),
      kind('New input', t.input),
      kind('Written by the model', t.output),
    )
    if (noCache) lines.push('  The log holds no cache counts.')
    if (bill.rows.length >= 2) {
      const names = bill.rows.map((r) => JudgeText.clean(r.who, 40) || 'agent')
      const pad = Math.max(...names.map((n) => n.length))
      lines.push('', 'By agent type')
      bill.rows.forEach((r, i) => {
        const size = r.input + r.output + r.cacheRead + r.cacheWrite
        const parts = noCache
          ? `${TokensCommand.count(r.input)} input, ${TokensCommand.count(r.output)} written`
          : `${TokensCommand.count(r.cacheRead)} read from cache, ${TokensCommand.count(r.cacheWrite)} written to cache, ${TokensCommand.count(r.input)} input, ${TokensCommand.count(r.output)} written`
        lines.push(`  ${names[i]!.padEnd(pad)}  ${TokensCommand.count(size)} (${TokenWords.percent(size / sum)}): ${parts}`)
      })
    }
    if (weights === null) {
      lines.push('', WEIGHT_HINT)
    } else if (bill.weighted === null) {
      lines.push('', 'Weighted share', '  Not measured: no tokens in this log have a weight above 0.')
    } else {
      const s = bill.weighted.shares
      const w = bill.weighted.weights
      const row = (label: string, share: number, n: number, weight: number, measured = true): string =>
        measured
          ? `  ${label.padEnd(23)}${TokenWords.percent(share)} (${TokensCommand.count(n)} tokens, weight ${weight})`
          : `  ${label.padEnd(23)}not measured`
      lines.push(
        '',
        `Weighted share (input=${w.input}, output=${w.output}, cache-read=${w.cacheRead}, cache-write=${w.cacheWrite})`,
        row('Read again from cache', s.cacheRead, t.cacheRead, w.cacheRead, !noCache),
        row('Written to cache', s.cacheWrite, t.cacheWrite, w.cacheWrite, !noCache),
        row('New input', s.input, t.input, w.input),
        row('Written by the model', s.output, t.output, w.output),
      )
    }
    return lines
  }

  private static goalText(g: GoalTokens): string[] {
    const head = `${JudgeText.clean(g.name)} (${g.key}, ${TokenWords.day(g.since!)}, ${TokensCommand.proof(g)})`
    if (g.low === null) return [head, 'Not measured: the log does not say how much the model wrote for this goal.']
    const lines = [head, TokensCommand.answer(g), ...(g.low === g.high ? [] : [RANGE]), '', 'Where it went', ...TokensCommand.parts(g), '', `Tasks: ${g.taskIds.map(TokensCommand.short).join(', ')}`]
    lines.push(...TokensCommand.unproven(g))
    if (g.worst.length > 0) lines.push('', 'Largest wasted steps')
    for (const w of g.worst) lines.push(`  ${TokensCommand.count(w.tokens)}  ${TokenWords.use(w.reason)}, in ${TokensCommand.short(w.taskId)}`)
    return lines
  }

  /** the units of work with most output that nothing ties to a result */
  private static unproven(g: GoalTokens): string[] {
    const list = g.unproven ?? []
    if (list.length === 0) return []
    return ['', 'Largest work with no trace to a result', ...list.map((u) => `  ${TokensCommand.count(u.tokens)}  ${JudgeText.clean(u.name, 70)}, in ${TokensCommand.short(u.taskId)}`)]
  }

  /** "g3  14 Dec 2026  89k  start testing" */
  private static line(g: GoalTokens): string {
    const day = TokenWords.day(g.since!)
    return `${g.key}  ${day}  ${TokensCommand.count(TokenEfficiencyMeter.counted(g.tally))}  ${JudgeText.clean(g.name, 80).replace(`, ${day}`, '')}`
  }

  private static answer(g: GoalTokens): string {
    const [low, high] = [TokenWords.percent(g.low!), TokenWords.percent(g.high!)]
    if (low === high) return `${low} of the output reached a result that stood.`
    if (g.tally.reached === 0) return `Nothing in the log shows a result that stood, so at most ${high} of the output can have reached one.`
    return `Between ${low} and ${high} of the output reached a result that stood.`
  }

  private static parts(g: GoalTokens): string[] {
    const total = TokenEfficiencyMeter.counted(g.tally)
    const row = (n: number, text: string): string => `  ${TokenWords.percent(n / total).padStart(8)}  ${text}`
    return [
      row(g.tally.reached, TokenWords.use('reached')),
      ...(g.tally.unproven > 0 ? [row(g.tally.unproven, TokenWords.use('unproven'))] : []),
      ...WASTE.filter((reason) => g.tally.wasted[reason] > 0).map((reason) => row(g.tally.wasted[reason], TokenWords.use(reason))),
    ]
  }

  private static share(g: GoalTokens): string {
    const [low, high] = [TokenWords.percent(g.low!), TokenWords.percent(g.high!)]
    return low === high ? low : `${low} to ${high}`
  }

  private static proof(g: GoalTokens): string {
    return g.proof === null ? 'nothing shows yet that it stood' : PROOF[g.proof]
  }

  private static short(taskId: string): string {
    const [session = '', task = ''] = taskId.split('/')
    return JudgeText.clean(`${session.slice(0, 8)}/${task}`)
  }

  private static count(n: number): string {
    return n >= 999_500 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)
  }

  private static many(n: number, noun: string): string {
    return `${n} ${noun}${n === 1 ? '' : 's'}`
  }
}
