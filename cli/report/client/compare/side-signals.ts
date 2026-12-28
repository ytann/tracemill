import type { ProcessEvent } from '../../../../hooks/process/event'
import { TaskTags } from '../../../../hooks/process/analysis/task-tags'
import { TestResult } from '../../../../hooks/process/analysis/test-result'
import { TestStep } from '../../../trajectory/test-step'

export interface Signals {
  /** times you stepped in: corrections, permission prompts and questions */
  stepIns: number
  /** what Quality marks down: corrections, git reverts and restores, and tasks whose final tests fail */
  qualitySignals: number
}

/** The logged events the Autonomy and Quality figures rest on, counted as the score's measure source counts them. */
export class SideSignals {
  static of(events: ProcessEvent[]): Signals {
    let corrections = 0
    let prompts = 0
    let questions = 0
    let reverts = 0
    /** per task, whether its last test result failed */
    const failing = new Map<string, boolean>()
    for (const e of [...events].sort((a, b) => a.ts - b.ts)) {
      if (e.prompt_tag === 'correction' && e.actor.kind === 'main') corrections++
      if (e.permission) prompts++
      if (e.event_type === 'decision') questions++
      if (e.raw_tool === 'Bash' && e.command_head === 'git' && (e.command_sub === 'revert' || e.command_sub === 'restore')) reverts++
      const isRun = e.event_type === 'tool_call' && TestStep.isTest(e.command_head, e.command_sub)
      const result = TestResult.of(e, isRun)
      // the last run decides; one without a count leaves the task open
      if (isRun || result !== null) failing.set(TaskTags.key(e), result === 'fail')
    }
    return {
      stepIns: corrections + prompts + questions,
      qualitySignals: corrections + reverts + [...failing.values()].filter(Boolean).length,
    }
  }
}
