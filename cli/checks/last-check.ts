import type { ActivityMapper } from '../../hooks/process/activity-map'
import { TraceBuilder } from '../../hooks/process/analysis/trace-builder'
import type { ProcessEvent } from '../../hooks/process/event'
import { TEST_COMMANDS } from '../guards/guard-proposer'
import { StepKind } from '../tokens/step-kind'

export type LastCheck = {
  taskId: string
  state: 'tested-after-last-change' | 'changed-after-last-test' | 'never-tested' | 'no-change'
  lastChange: string | null
  lastTest: string | null
  filesSince: string[]
  /** how many files there are, given only when filesSince is cut */
  filesSinceTotal?: number
}

const FILES_MAX = 10

/** Reports whether each task ran tests after its last recorded change, as a fact only. */
export class LastCheckFinder {
  static of(events: ProcessEvent[], mapper: ActivityMapper): LastCheck[] {
    const kinds = new StepKind(mapper)
    return TraceBuilder.build(events, 'task').map((trace) => LastCheckFinder.check(trace.id, trace.events, kinds, mapper))
  }

  private static check(taskId: string, events: ProcessEvent[], kinds: StepKind, mapper: ActivityMapper): LastCheck {
    const changes: ProcessEvent[] = []
    let lastTest: ProcessEvent | null = null
    for (const e of events) {
      // a test run without a count still counts as a test run, whatever its result
      if (LastCheckFinder.isTest(e, kinds, mapper)) lastTest = e
      // only the edit tools: what a shell command or a helper's start changed is not certain
      else if (StepKind.isEdit(e)) changes.push(e)
    }
    const lastChange = changes.at(-1) ?? null
    // at the same time stamp the order is not known, so the change counts as after the test
    const since = changes.filter((e) => lastTest === null || e.ts >= lastTest.ts)
    const files = [...new Set(since.flatMap((e) => e.file_paths))]
    const state: LastCheck['state'] =
      lastChange === null ? 'no-change'
        : lastTest === null ? 'never-tested'
          : since.length === 0 ? 'tested-after-last-change'
            : 'changed-after-last-test'
    const check: LastCheck = { taskId, state, lastChange: lastChange?.id ?? null, lastTest: lastTest?.id ?? null, filesSince: files.slice(0, FILES_MAX) }
    if (files.length > FILES_MAX) check.filesSinceTotal = files.length
    return check
  }

  private static isTest(e: ProcessEvent, kinds: StepKind, mapper: ActivityMapper): boolean {
    if (e.event_type !== 'tool_call') return false
    const command = e.command_sub === '' ? e.command_head : `${e.command_head} ${e.command_sub}`
    return TEST_COMMANDS.includes(command) || kinds.testResult(e) !== null || mapper.map(e).group === 'Run tests'
  }
}
