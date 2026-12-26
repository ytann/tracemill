import type { ProcessEvent } from '../../hooks/process/event'

/**
 * A session that was resumed under a new id starts with a copy of the old one, so the same steps are in the log twice.
 * The model wrote those tokens once: the copy in the session that went on the longest is kept.
 */
export class SessionCopies {
  static drop(events: ProcessEvent[]): ProcessEvent[] {
    const size = new Map<string, number>()
    for (const e of events) size.set(e.session_id, (size.get(e.session_id) ?? 0) + 1)
    if (size.size < 2) return events
    const owner = new Map<string, string>()
    for (const e of events) {
      const key = SessionCopies.key(e)
      const have = owner.get(key)
      if (have === undefined || (have !== e.session_id && SessionCopies.before(e.session_id, have, size))) owner.set(key, e.session_id)
    }
    return events.filter((e) => owner.get(SessionCopies.key(e)) === e.session_id)
  }

  /** the id a step had in its transcript, with its time: the same in every copy */
  private static key(e: ProcessEvent): string {
    const own = e.id.startsWith(`${e.session_id}:`) ? e.id.slice(e.session_id.length + 1) : e.id
    return `${own}\n${e.ts}\n${e.event_type}`
  }

  private static before(a: string, b: string, size: Map<string, number>): boolean {
    const d = size.get(a)! - size.get(b)!
    return d > 0 || (d === 0 && a < b)
  }
}
