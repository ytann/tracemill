import { TaskProfiler } from '../../hooks/process/analysis/task-profiler'
import { TraceBuilder, type Trace } from '../../hooks/process/analysis/trace-builder'
import type { ProcessConfig } from '../../hooks/process/config'
import type { ProcessEvent } from '../../hooks/process/event'
import { GuardFile } from '../../hooks/process/guard/guard-file'
import { NoticeFile, type Notices, type PendingNotice } from '../../hooks/process/notices/notice-file'
import type { CliEnv } from '../commands/cli-env'
import { JudgeText } from '../judge/judge-text'
import { MistakeMiner, type MistakePattern } from '../mining/mistake-miner'
import { MIN_FINISHED_TASKS } from '../score/score-limits'

const MORE = 3
const QUIET_TASKS = 10
const END = '  /process-view'

export interface NoticeInput {
  caseName: string
  events: ProcessEvent[]
  config: ProcessConfig
  /** finished tasks across all projects, as the score counts them; null when the page has no score */
  finishedTotal: number | null
}

/**
 * Writes the one line the next session start shows, from the same mistakes `gaps` lists. No model is asked.
 * Nothing counts as said until the session start has shown it.
 */
export class NoticeBuilder {
  static async run(env: CliEnv, input: NoticeInput): Promise<void> {
    if (!input.config.warnings || input.events.length === 0) return
    const path = NoticeFile.path(env.pipelineDir, input.caseName)
    const notices = NoticeBuilder.fold(NoticeFile.parse(await env.files.read(path)) ?? NoticeFile.empty())
    const traces = TraceBuilder.build(input.events, 'task')
    const mistakes = MistakeMiner.mine(traces)
    const more = NoticeBuilder.more(notices, mistakes, env.now())
    const quiet = await NoticeBuilder.quiet(env, input, notices, traces, mistakes)
    notices.pending = more ?? (await NoticeBuilder.score(env, input.finishedTotal)) ?? quiet
    await env.files.write(path, NoticeFile.text(notices))
  }

  /** a shown line becomes the baseline of the next one */
  private static fold(n: Notices): Notices {
    const said = n.pending
    if (said === null || n.shownAt === null) return { ...n, shownAt: null }
    if (said.kind === 'more') n.seen[said.signature] = { count: said.count, ts: n.shownAt }
    if (said.kind === 'quiet') n.quiet.push(said.signature)
    return { ...n, pending: null, shownAt: null }
  }

  /** the mistake that came back most since its baseline; a new one only gets its baseline */
  private static more(n: Notices, mistakes: MistakePattern[], now: number): PendingNotice | null {
    let best: PendingNotice | null = null
    let most = MORE - 1
    for (const m of mistakes) {
      const seen = n.seen[m.signature]
      // fewer than before: logs were dropped, so counting starts again
      if (seen === undefined || m.occurrences < seen.count) {
        n.seen[m.signature] = { count: m.occurrences, ts: now }
        continue
      }
      const added = m.occurrences - seen.count
      if (added <= most) continue
      most = added
      const day = new Date(seen.ts).toLocaleDateString('en-US', { weekday: 'long' })
      best = { kind: 'more', signature: m.signature, count: m.occurrences, line: `Tracemill: "${m.label}" happened ${added} more times since ${day}.${END}` }
    }
    return best
  }

  /** a mistake a guard is on for, that did not come back in the last 10 finished tasks */
  private static async quiet(env: CliEnv, input: NoticeInput, n: Notices, traces: Trace[], mistakes: MistakePattern[]): Promise<PendingNotice | null> {
    const guards = GuardFile.parse(await env.files.read(GuardFile.path(env.pipelineDir, input.caseName)))
    const covered = new Set(guards.filter((g) => g.mode === 'on').flatMap((g) => g.rule.fromMistakes))
    for (const signature of Object.keys(n.inPlace)) if (!covered.has(signature)) delete n.inPlace[signature]
    for (const signature of covered) n.inPlace[signature] ??= env.now()
    const due = mistakes.filter((m) => covered.has(m.signature) && !n.quiet.includes(m.signature))
    if (due.length === 0) return null
    const finished = TaskProfiler.of(input.events, input.config).filter((t) => t.finished).map((t) => t.started).sort((a, b) => a - b)
    const times = new Map(input.events.map((e) => [e.id, e.ts]))
    const steps = MistakeMiner.steps(traces)
    for (const m of due) {
      const since = n.inPlace[m.signature]!
      const after = finished.filter((ts) => ts >= since)
      if (after.length < QUIET_TASKS) continue
      const from = after[after.length - QUIET_TASKS]!
      const happened = (steps.get(m.signature) ?? []).map((id) => times.get(id)!)
      const before = happened.filter((ts) => ts < since).length
      if (before === 0 || happened.some((ts) => ts >= from)) continue
      const tasks = traces.filter((t) => t.events[0]!.ts < since).length
      return { kind: 'quiet', signature: m.signature, line: `Tracemill: "${m.label}" 0 times in your last ${QUIET_TASKS} tasks, was ${before} in ${tasks}.${END}` }
    }
    return null
  }

  private static async score(env: CliEnv, finished: number | null): Promise<PendingNotice | null> {
    if (finished === null) return null
    const early = NoticeFile.scoreEarly(env.pipelineDir)
    if (finished < MIN_FINISHED_TASKS) {
      await env.files.write(early, '')
      return null
    }
    if ((await env.files.read(early)) === null || (await env.files.read(NoticeFile.scoreTold(env.pipelineDir))) !== null) return null
    return { kind: 'score', line: `Tracemill: ${MIN_FINISHED_TASKS} tasks finished, so your score is no longer an early estimate.${END}` }
  }
}
