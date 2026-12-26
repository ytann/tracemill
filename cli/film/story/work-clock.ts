import type { ProcessEvent } from '../../../hooks/process/event'

/** a longer silence is not counted as work */
export const LONG_GAP_MS = 5 * 60_000

/** Active time of a film: gaps between events of one session, without waits for the user and without long silences. A part and its whole are both counted here. */
export class WorkClock {
  /** ms worked; each session on its own */
  static active(events: ProcessEvent[]): number {
    const last = new Map<string, number>()
    let sum = 0
    for (const e of [...events].sort((a, b) => a.ts - b.ts)) {
      const gap = e.ts - (last.get(e.session_id) ?? e.ts)
      last.set(e.session_id, e.ts)
      if (gap <= LONG_GAP_MS && e.event_type !== 'user_prompt') sum += gap
    }
    return sum
  }

  static minutes(ms: number): number {
    return Math.round(ms / 60_000)
  }
}
