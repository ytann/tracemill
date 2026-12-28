import { ItemGate, type Action } from './item-gate'
import type { Item, ItemState, ListEvent, ListState } from './list-types'

/** the state of a list is its events and nothing else: the same events give the same state */
export class StateBuilder {
  static build(events: ListEvent[]): ListState {
    return StateBuilder.extend({ items: [], folder: null, approved: false, listHash: null, reservationMinutes: 0, checkMinutes: 0, finalRun: null, refused: 0 }, events)
  }

  /** the state after more events; the state given is not changed */
  static extend(state: ListState, events: ListEvent[]): ListState {
    const next = structuredClone(state)
    for (const e of events) StateBuilder.apply(next, structuredClone(e))
    return next
  }

  private static apply(s: ListState, e: ListEvent): void {
    switch (e.type) {
      case 'list_drafted':
        // a locked list is not replaced
        if (s.approved) return void s.refused++
        Object.assign(s, { items: e.items.map((i) => StateBuilder.fresh(i)), folder: e.folder, listHash: null, reservationMinutes: e.reservationMinutes, checkMinutes: e.checkMinutes, finalRun: null })
        return
      case 'list_approved':
        s.approved = true
        s.listHash = e.listHash
        for (const i of s.items) Object.assign(i, { approved: true, checkHash: Object.hasOwn(e.checkHashes, i.item.id) ? e.checkHashes[i.item.id] : null })
        return
      case 'item_added':
        if (s.items.some((i) => i.item.id === e.item.id)) return void s.refused++
        s.items.push(StateBuilder.fresh(e.item))
        return
      case 'final_run':
        s.finalRun = { projectHash: e.projectHash, results: e.results }
        for (const r of e.results) {
          const i = s.items.find((x) => x.item.id === r.item)
          if (i === undefined) continue
          StateBuilder.seen(i, e.projectHash, r.passed)
          if (!r.passed && i.state === 'proven') StateBuilder.move(s, i, 'lose')
        }
        return
    }
    const i = s.items.find((x) => x.item.id === e.item)
    if (i === undefined) return void s.refused++
    switch (e.type) {
      case 'reserved':
        if (StateBuilder.move(s, i, 'reserve')) Object.assign(i, { by: e.by, until: e.until })
        return
      case 'released':
        StateBuilder.move(s, i, 'release')
        return
      case 'check_ran': {
        StateBuilder.seen(i, e.projectHash, e.passed)
        const proven = e.passed && !i.unsteadyOn.includes(e.projectHash)
        if (StateBuilder.move(s, i, proven ? 'check-passed' : 'check-failed') && proven) i.filesHash = e.filesHash
        return
      }
      case 'went_stale':
        if (StateBuilder.move(s, i, 'lose')) i.reason = e.reason
        return
      case 'assumed':
        if (StateBuilder.move(s, i, 'assume')) i.note = e.note
        return
      case 'blocked':
        if (StateBuilder.move(s, i, 'block')) i.reason = e.reason
        return
      case 'unblocked':
        StateBuilder.move(s, i, 'unblock')
        return
      case 'check_changed':
        i.item.check = e.command
        i.approved = false
        if (i.state === 'proven') StateBuilder.move(s, i, 'lose')
        // what the user assumed was the old check: the note goes with it
        if (i.state === 'assumed' && StateBuilder.move(s, i, 'unconfirm')) i.note = null
        return
      default:
        s.refused++
    }
  }

  private static move(s: ListState, i: ItemState, action: Action): boolean {
    const to = ItemGate.next(i.state, action)
    if (to === null) {
      s.refused++
      return false
    }
    i.state = to
    if (to !== 'reserved') Object.assign(i, { by: null, until: null })
    return true
  }

  private static seen(i: ItemState, hash: string, passed: boolean): void {
    const list = passed ? i.passedOn : i.failedOn
    if (!list.includes(hash)) list.push(hash)
    if (i.passedOn.includes(hash) && i.failedOn.includes(hash) && !i.unsteadyOn.includes(hash)) i.unsteadyOn.push(hash)
    i.unsteady = i.unsteadyOn.length > 0
  }

  private static fresh(item: Item): ItemState {
    return { item, state: 'open', approved: false, checkHash: null, by: null, until: null, filesHash: null, note: null, reason: null, passedOn: [], failedOn: [], unsteady: false, unsteadyOn: [] }
  }
}
