import { ActivityMapper } from '../activity-map'
import type { ProcessConfig } from '../config'
import type { ProcessEvent } from '../event'
import { Harness } from '../harness'
import type { FlagInput } from './flags'
import { LoopFlag } from './loop-flag'
import { MachineText } from './machine-text'
import { ProblemClassifier, type ProblemClass } from './problem-classifier'
import { ReworkFlag } from './rework-flag'
import { TaskEndings, type Ending } from './task-endings'
import { TaskTags } from './task-tags'
import { TestResult } from './test-result'
import { TraceBuilder } from './trace-builder'

/** What one task was and how it went. */
export interface TaskProfile {
  key: string; session_id: string; task_id: string; run_id: string; case: string
  started: number
  harness: string
  model: string
  problem_class: ProblemClass
  reason: string
  request: string
  finished: boolean
  /** tool calls up to the point the task ended clean; null when it did not */
  steps: number | null
  loops: number
  rework: number
  detours: number
  /** false when the session recorded no stages, so a return to one could not be seen */
  stagesRecorded: boolean
  /** the main agent's corrections in this task */
  corrections?: number
}

/** a request this short that names no work, such as "continue", goes on with the one before */
const FOLLOW_UP_WORDS = 5

interface Request { text: string; word?: string; inherited: boolean }

export class TaskProfiler {
  static of(events: ProcessEvent[], config: ProcessConfig): TaskProfile[] {
    const mapper = ActivityMapper.shared(config.mapping)
    const sorted = [...events].sort((a, b) => a.ts - b.ts)
    const input: FlagInput = { traces: TraceBuilder.build(sorted, 'task'), allEvents: sorted, mapper, config }
    const endings = TaskEndings.of(sorted, mapper)
    const loops = TaskProfiler.tally(LoopFlag.find(input).map((f) => f.trace_id))
    const returns = TaskProfiler.tally(TraceBuilder.build(sorted, 'run')
      .flatMap((t) => [...ReworkFlag.returns(t.events).values()].flatMap((list) => list.map(TaskTags.key))))
    const staged = new Set(sorted.filter((e) => e.event_type === 'stage_move').map((e) => e.session_id))
    const asked = new Map<string, ProcessEvent>()

    const profiles: TaskProfile[] = []
    for (const trace of input.traces) {
      const list = trace.events
      const first = list[0]!
      const requests = list.filter((e) => e.event_type === 'user_prompt' && e.prompt_tag === 'new_request' && !MachineText.is(e.intent))
      const own = requests[0]
      const earlier: Request = { text: asked.get(first.session_id)?.intent ?? '', word: asked.get(first.session_id)?.request_word, inherited: true }
      const request: Request = own !== undefined ? { text: own.intent, word: own.request_word, inherited: false } : earlier
      for (const e of requests) if (!asked.has(e.session_id) || !TaskProfiler.isFollowUp(e.intent)) asked.set(e.session_id, e)
      if (!list.some((e) => e.event_type === 'tool_call' || e.event_type === 'user_prompt')) continue

      const key = TaskTags.key(first)
      const steps = TaskProfiler.steps(list, mapper, endings.get(key))
      const looped = loops.get(key) ?? 0
      const rework = returns.get(key) ?? 0
      let kind = TaskProfiler.classify(list, mapper, request)
      if (kind.problem_class === 'general' && own !== undefined && TaskProfiler.isFollowUp(own.intent)) kind = TaskProfiler.classify(list, mapper, earlier)
      profiles.push({
        key,
        session_id: first.session_id,
        task_id: first.task_id,
        run_id: first.run_id,
        case: first.case,
        started: first.ts,
        harness: Harness.of(first),
        model: TaskProfiler.model(list),
        ...kind,
        request: request.text,
        finished: steps !== null,
        steps,
        loops: looped,
        rework,
        // a loop and a return in one task are the same stretch of work
        detours: looped + rework - (looped > 0 && rework > 0 ? 1 : 0),
        stagesRecorded: staged.has(first.session_id),
        corrections: list.filter((e) => e.event_type === 'user_prompt' && e.prompt_tag === 'correction' && e.actor.kind === 'main').length,
      })
    }
    return profiles
  }

  private static isFollowUp(text: string): boolean {
    return text.trim().split(/\s+/).length <= FOLLOW_UP_WORDS
      && ProblemClassifier.classify({ request: text, inherited: false, edited: [], commands: [], ranTests: false }).problem_class === 'general'
  }

  private static tally(keys: string[]): Map<string, number> {
    const counts = new Map<string, number>()
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
    return counts
  }

  private static model(events: ProcessEvent[]): string {
    const output = new Map<string, number>()
    for (const e of events) {
      const model = e.actor.model
      if (model && model !== '<synthetic>') output.set(model, (output.get(model) ?? 0) + (e.tokens?.output ?? 0))
    }
    let best = ''
    let most = -1
    for (const [model, tokens] of output) if (tokens > most) [best, most] = [model, tokens]
    return best
  }

  private static steps(events: ProcessEvent[], mapper: ActivityMapper, ending: Ending | undefined): number | null {
    if (ending === 'corrected' || ending === 'failing' || ending === 'none') return null
    let lastFailure = -1
    events.forEach((e, i) => {
      if (e.friction_kind === 'tool_error' || (e.event_type === 'tool_call' && e.outcome.status === 'fail')) lastFailure = i
    })
    const at = events.findIndex((e, i) => i > lastFailure && (e.event_type === 'commit'
      || (mapper.map(e).group === 'Run tests' && TestResult.of(e, true) === 'pass')))
    return at < 0 ? null : events.slice(0, at + 1).filter((e) => e.event_type === 'tool_call').length
  }

  private static classify(events: ProcessEvent[], mapper: ActivityMapper, request: Request): { problem_class: ProblemClass; reason: string } {
    const calls = events.filter((e) => e.event_type === 'tool_call')
    const groups = calls.map((e) => mapper.map(e).group)
    return ProblemClassifier.classify({
      request: request.text,
      word: request.word,
      inherited: request.inherited,
      edited: calls.filter((_, i) => groups[i] === 'Edit code' || groups[i] === 'Edit test').flatMap((e) => e.file_paths),
      commands: calls.filter((e) => e.raw_tool === 'Bash' && e.command_head !== '').map((e) => `${e.command_head} ${e.command_sub}`.trim()),
      ranTests: groups.includes('Run tests'),
      tools: calls.map((e) => e.raw_tool),
    })
  }
}
