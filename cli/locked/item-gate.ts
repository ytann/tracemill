export type State = 'open' | 'reserved' | 'proven' | 'stale' | 'assumed' | 'blocked'
export type Action = 'reserve' | 'check-passed' | 'check-failed' | 'release' | 'lose' | 'assume' | 'unconfirm' | 'block' | 'unblock'

/** the table of what may happen to an item; it has no imports, so it can be proven on its own */
export class ItemGate {
  /** the state after the action; null when the action is not allowed */
  static next(state: State, action: Action): State | null {
    switch (action) {
      case 'reserve': return state === 'open' || state === 'stale' ? 'reserved' : null
      case 'check-passed': return state === 'reserved' ? 'proven' : null
      case 'check-failed': return state === 'reserved' ? 'open' : null
      case 'release': return state === 'reserved' ? 'open' : null
      case 'lose': return state === 'proven' ? 'stale' : null
      case 'assume': return state === 'proven' ? null : 'assumed'
      case 'unconfirm': return state === 'assumed' ? 'open' : null
      case 'block': return state === 'proven' || state === 'assumed' ? null : 'blocked'
      case 'unblock': return state === 'blocked' ? 'open' : null
    }
  }
}
