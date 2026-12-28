import type { ActivityMapper } from '../activity-map'
import type { ProcessEvent } from '../event'
import { TestResult } from './test-result'
import { TaskTags } from './task-tags'

export type Ending = 'corrected' | 'failing' | 'committed' | 'passed' | 'none'

/** worst first, which is also the order they are shown in */
export const ENDINGS: [Ending, string][] = [
  ['corrected', 'Corrected'], ['failing', 'Left failing'], ['committed', 'Committed'], ['passed', 'Tests passed, no commit'], ['none', 'No commit or test'],
]

/** How each task turned out, keyed like TaskTags.key. The first of these that applies. */
export class TaskEndings {
  static of(events: ProcessEvent[], mapper: ActivityMapper): Map<string, Ending> {
    const tasks = new Map<string, ProcessEvent[]>()
    for (const e of [...events].sort((a, b) => a.ts - b.ts)) {
      const key = TaskTags.key(e)
      const list = tasks.get(key)
      if (list) list.push(e)
      else tasks.set(key, [e])
    }
    return new Map([...tasks].map(([key, list]) => [key, TaskEndings.ending(list, mapper)]))
  }

  /** how many of `keys` (all tasks when not given) ended each way */
  static count(endings: Map<string, Ending>, keys: Iterable<string> = endings.keys()): Record<Ending, number> {
    const counts: Record<Ending, number> = { corrected: 0, failing: 0, committed: 0, passed: 0, none: 0 }
    for (const key of keys) {
      const ending = endings.get(key)
      if (ending !== undefined) counts[ending] += 1
    }
    return counts
  }

  private static ending(events: ProcessEvent[], mapper: ActivityMapper): Ending {
    if (events.some((e) => e.prompt_tag === 'correction')) return 'corrected'
    let testsFail = false
    let testsPass = false
    let lastCall: ProcessEvent | undefined
    for (const e of events) {
      if (e.event_type !== 'tool_call') continue
      lastCall = e
      if (mapper.map(e).group !== 'Run tests') continue
      // the last run decides; one that the log cannot settle leaves the task open
      const result = TestResult.of(e, true)
      testsFail = result === 'fail'
      testsPass = result === 'pass'
    }
    if (testsFail || lastCall?.outcome.status === 'fail') return 'failing'
    if (events.some((e) => e.event_type === 'commit')) return 'committed'
    // the last test run passed: the task ended on a check, so it is not "no signal"
    return testsPass ? 'passed' : 'none'
  }
}
