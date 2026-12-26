import type { ProcessEvent } from '../event'

/**
 * How a test run went, as far as the log can say. An "ok" without a count is not a pass: the status is that of the whole
 * shell line, and `bun test | tail` ends well whatever the tests did.
 */
export class TestResult {
  /** `isRun`: the step is a test command; a step whose output holds a count is a result whatever its command */
  static of(e: ProcessEvent, isRun: boolean): 'pass' | 'fail' | null {
    if (e.event_type !== 'tool_call') return null
    const passed = e.outcome.tests_passed ?? e.test_report?.passed ?? 0
    const failed = e.outcome.tests_failed ?? e.test_report?.failed ?? 0
    return TestResult.from(passed, failed, e.outcome.status, isRun)
  }

  static from(passed: number, failed: number, status: string, isRun: boolean): 'pass' | 'fail' | null {
    if (failed > 0) return 'fail'
    if (passed > 0) return status === 'fail' ? 'fail' : 'pass'
    return isRun && status === 'fail' ? 'fail' : null
  }
}
