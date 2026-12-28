import type { ItemState, ListState } from './list-types'

export interface Blocking { item: string; why: string }

/** what stands in the name of an item for a reason that is about the whole list */
const LIST = '(list)'

/** complete only when every check passed on one and the same version of the project */
export class Completion {
  static of(state: ListState, currentHash: string): { complete: boolean; blocking: Blocking[] } {
    const blocking: Blocking[] = []
    const add = (item: string, why: string): number => blocking.push({ item, why })
    if (!state.approved) add(LIST, 'the list is not approved')
    if (state.items.length === 0) add(LIST, 'the list is empty')
    const run = state.finalRun?.projectHash === currentHash ? state.finalRun : null
    if (run === null) add(LIST, 'no final run on the current version of the project')
    for (const i of state.items) {
      const why = Completion.why(i, currentHash, run?.results ?? null)
      if (why !== null) add(i.item.id, why)
    }
    return { complete: blocking.length === 0, blocking }
  }

  private static why(i: ItemState, hash: string, results: { item: string; passed: boolean }[] | null): string | null {
    if (!i.approved && i.state !== 'assumed') return 'not approved yet'
    if (i.state === 'assumed') return null
    if (i.state !== 'proven') return i.state
    if (i.unsteadyOn.includes(hash)) return 'its check both passed and failed on this version'
    if (results === null) return null
    const r = results.find((x) => x.item === i.item.id)
    if (r === undefined) return 'not in the last final run'
    return r.passed ? null : 'its check failed in the final run'
  }
}
