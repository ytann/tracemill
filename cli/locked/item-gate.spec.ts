import { expect, test } from 'bun:test'

import { ItemGate, type Action, type State } from './item-gate'

const ACTIONS: Action[] = ['reserve', 'check-passed', 'check-failed', 'release', 'lose', 'assume', 'block', 'unblock']
const _ = null

// reserve, check-passed, check-failed, release, lose, assume, block, unblock
const TABLE: Record<State, (State | null)[]> = {
  open: ['reserved', _, _, _, _, 'assumed', 'blocked', _],
  reserved: [_, 'proven', 'open', 'open', _, 'assumed', 'blocked', _],
  proven: [_, _, _, _, 'stale', _, _, _],
  stale: ['reserved', _, _, _, _, 'assumed', 'blocked', _],
  assumed: [_, _, _, _, _, 'assumed', _, _],
  blocked: [_, _, _, _, _, 'assumed', 'blocked', 'open'],
}

test('all 6 states by all 8 actions', () => {
  for (const [state, row] of Object.entries(TABLE) as [State, (State | null)[]][]) {
    expect([state, ACTIONS.map((a) => ItemGate.next(state, a))]).toEqual([state, row])
  }
})

test('only an assumed item can be unconfirmed, and it is then open', () => {
  for (const state of Object.keys(TABLE) as State[]) expect([state, ItemGate.next(state, 'unconfirm')]).toEqual([state, state === 'assumed' ? 'open' : null])
})
