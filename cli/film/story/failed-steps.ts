import type { ProcessEvent } from '../../../hooks/process/event'
import { WorkClock } from './work-clock'

/** What the failed steps alone took. The repair after them is not in it: the log does not say which work was repair. */
export class FailedSteps {
  static cost(events: ProcessEvent[], ids: ReadonlySet<string>): { ms: number; tokens: number } {
    const last = new Map<string, ProcessEvent>()
    let [ms, tokens] = [0, 0]
    for (const e of [...events].sort((a, b) => a.ts - b.ts)) {
      const before = last.get(e.session_id)
      last.set(e.session_id, e)
      if (!ids.has(e.id)) continue
      if (before !== undefined) ms += WorkClock.active([before, e])
      tokens += Number.isFinite(e.tokens.output) ? Math.max(0, e.tokens.output) : 0
    }
    return { ms, tokens }
  }
}
