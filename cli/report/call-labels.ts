import type { ProcessEvent } from '../../hooks/process/event'

/**
 * Puts a running number in place of each argument hash before events go into a page. A page is made to be sent on, and someone who has
 * the hash could test a guess of the call against it. Equal calls keep equal labels, which is all a page needs.
 */
export class CallLabels {
  private readonly labels = new Map<string, string>()

  of(events: ProcessEvent[]): ProcessEvent[] {
    return events.map((e) => (e.call_hash === undefined ? e : { ...e, call_hash: this.label(e.call_hash) }))
  }

  private label(hash: string): string {
    const known = this.labels.get(hash)
    if (known !== undefined) return known
    const label = `c${this.labels.size + 1}`
    this.labels.set(hash, label)
    return label
  }
}
