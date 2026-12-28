import type { ErrorKind } from '../error-kind'

export interface GuardCall { tool: string; head: string; sub: string; files: string[]; ok: boolean | null; error?: ErrorKind }

const MAX_CALLS = 500

/** the calls one agent made in a session, oldest first, at most 500 */
export class GuardHistory {
  private items: GuardCall[] = []

  /** a short-lived view over calls someone else keeps; they are not copied */
  static over(calls: GuardCall[]): GuardHistory {
    const h = new GuardHistory()
    h.items = calls
    return h
  }

  add(c: GuardCall): void {
    this.items.push({ ...c, files: [...c.files] })
    if (this.items.length > MAX_CALLS) this.items.shift()
  }

  calls(): readonly GuardCall[] {
    return this.items
  }
}
