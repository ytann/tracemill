import { ActivityMapper } from '../../hooks/process/activity-map'
import { TaskEndings } from '../../hooks/process/analysis/task-endings'
import { TraceBuilder } from '../../hooks/process/analysis/trace-builder'
import { GapAdvice } from '../mining/gap-advice'
import { GapFinder } from '../mining/gap-finder'
import { MistakeMiner, type MistakePattern } from '../mining/mistake-miner'
import { MistakeRanker, type MistakeOrder } from '../mining/mistake-ranker'
import { OutcomeContrast } from '../mining/outcome-contrast'
import { RankingCheck, type RankingCheckResult } from '../mining/ranking-check'
import { RoutineMiner } from '../mining/routine-miner'
import { StepFailureRates, type StepRate } from '../mining/step-failure-rate'
import { JudgeText } from '../judge/judge-text'
import { CaseData } from './case-data'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'

const USAGE = 'usage: gaps <case> [--root <eventsRoot>] [--order seen|rate|expected] [--check order] [--json]'
const ORDERS = new Set<MistakeOrder>(['seen', 'rate', 'expected'])
const TOP = 5

/** the repeated mistakes, repeated work and outcome contrast of one case */
export class GapsCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const json = args.includes('--json')
    const a = new CliArgs(args.filter((arg) => arg !== '--json'))
    const [name] = a.positional
    const orderArg = a.flag('--order') ?? 'seen'
    const check = a.flag('--check')
    if (name === undefined || a.positional.length !== 1 || !ORDERS.has(orderArg as MistakeOrder) || (check !== undefined && check !== 'order')) {
      env.err(USAGE)
      return 2
    }
    const order = orderArg as MistakeOrder
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const events = await CaseData.events(env, name, config)
    if (events.length === 0) {
      env.err(`No events for ${name}.${await CaseData.known(env)}`)
      return 1
    }
    const mapper = ActivityMapper.shared(config.mapping)
    const traces = TraceBuilder.build(events, 'task')
    const endings = TaskEndings.of(events, mapper)
    const rateMap = StepFailureRates.of(traces)
    const rates = order === 'seen' ? [...rateMap.values()] : MistakeRanker.rank([...rateMap.values()], traces.length, order)
    const mistakes = GapsCommand.sortMistakes(MistakeMiner.mine(traces), rates, order)
    const routines = RoutineMiner.mine(traces)
    const contrast = OutcomeContrast.compare(traces, endings, mapper)
    const gaps = GapFinder.find(mistakes)
    const rankingCheck = check === 'order' ? RankingCheck.run(traces) : undefined
    if (json) {
      const payload = {
        case: name, tasks: traces.length, mistakes, routines, contrast, gaps, rates,
        ...(rankingCheck === undefined ? {} : { rankingCheck }),
      }
      env.out(JSON.stringify(payload, GapsCommand.measured, 2))
      return 0
    }
    if (rankingCheck !== undefined) {
      env.out(GapsCommand.checkText(name, rankingCheck))
      return 0
    }
    const lines: string[] = [`Repeated mistakes in ${JudgeText.clean(name)} (${traces.length} tasks looked at)`]
    if (mistakes.length === 0) lines.push('No mistake came back in more than one task.')
    mistakes.slice(0, TOP).forEach((m, i) => {
      lines.push(`${i + 1}. ${JudgeText.clean(m.label)}. Seen ${m.occurrences} times in ${m.tasksHit} tasks. ${GapsCommand.tokens(m.tokensSpent, 'spent until it worked again')}`)
      const stepRate = rateMap.get(GapsCommand.stepOf(m))
      if (stepRate !== undefined && stepRate.tries > 0) {
        lines.push(`   Fails ${stepRate.failed} of ${stepRate.tries} times (${Math.round(stepRate.rate * 100)}%, range ${Math.round(stepRate.low * 100)}% to ${Math.round(stepRate.high * 100)}%).`)
      }
      lines.push(`   Could help: ${GapAdvice.for(m, gaps[i].part)}.`)
    })
    if (mistakes.some((m) => m.tokensSpent > 0)) lines.push('In a task where the step never worked again, only the failed calls are counted.')
    lines.push('Work you repeat')
    if (routines.length === 0) lines.push('No repeated work found.')
    routines.slice(0, TOP).forEach((r, i) => {
      lines.push(`${i + 1}. ${JudgeText.clean(r.label)}. In ${r.tasksHit} tasks. ${GapsCommand.tokens(r.tokensPerRun, 'each time')} The commands in it could run as one.`)
    })
    lines.push('What goes with failed tasks')
    if (contrast.length === 0) lines.push('Not enough finished tasks to compare (needs 10 good and 10 failed).')
    else {
      const standing = contrast.filter((c) => c.predictive).slice(0, TOP)
      if (standing.length === 0) lines.push('Nothing stands out between failed and good tasks.')
      standing.forEach((c, i) => {
        lines.push(`${i + 1}. ${JudgeText.clean(c.label)}: in ${c.badWith} of ${c.badTotal} failed tasks, ${c.goodWith} of ${c.goodTotal} good ones.`)
      })
    }
    lines.push('These come from your logs. They show what happens together, not what causes it.')
    env.out(lines.join('\n'))
    return 0
  }

  /** a step always costs tokens, so 0 means the log did not say */
  private static tokens(n: number, when: string): string {
    return n === 0 ? 'Tokens not measured.' : `About ${GapsCommand.count(n)} tokens ${when}.`
  }

  private static measured(key: string, value: unknown): unknown {
    return (key === 'tokensSpent' || key === 'tokensPerRun') && value === 0 ? null : value
  }

  private static count(n: number): string {
    return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)
  }

  private static stepOf(m: MistakePattern): string {
    return m.signature.split('|').slice(1, 5).join('|')
  }

  private static sortMistakes(mistakes: MistakePattern[], ranked: StepRate[], order: MistakeOrder): MistakePattern[] {
    if (order === 'seen') return mistakes
    const pos = new Map(ranked.map((r, i) => [r.signature, i]))
    return mistakes
      .map((m, i) => ({ m, i, rank: pos.get(GapsCommand.stepOf(m)) ?? ranked.length }))
      .sort((a, b) => a.rank - b.rank || a.i - b.i)
      .map((x) => x.m)
  }

  /** a share above 0 never reads 0% */
  private static percent(share: number): string {
    return share > 0 && share < 0.005 ? 'under 1%' : `${Math.round(share * 100)}%`
  }

  private static checkText(name: string, result: RankingCheckResult): string {
    const lines = [`Order check for ${JudgeText.clean(name)} (${result.earlierTasks} earlier tasks, ${result.laterTasks} later tasks, ${result.laterFailures} later failures)`]
    if (result.best === null) {
      lines.push('Not enough data to check orders (needs a failure in the earlier tasks, and failures in at least 2 later sessions).')
      for (const s of result.scores) lines.push(`- ${s.order}: not measured`)
      lines.push('Best order: not measured.')
      return lines.join('\n')
    }
    lines.push('Share of later failures in the first 10 steps:')
    for (const s of result.scores) {
      lines.push(s.hit === null
        ? `- ${s.order}: not measured`
        : `- ${s.order}: ${GapsCommand.percent(s.hit)} (${Math.round(s.hit * result.laterFailures)} of ${result.laterFailures})`)
    }
    const tie = result.tieWithin === null ? 'not measured' : `plus or minus ${Math.round(result.tieWithin * 100)}%`
    lines.push(`Best order: ${result.best} (tie range: ${tie}).`)
    lines.push('These come from your logs. They show what happens together, not what causes it.')
    return lines.join('\n')
  }
}
