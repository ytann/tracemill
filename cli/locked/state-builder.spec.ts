import { expect, test } from 'bun:test'

import { Mulberry32 } from '../hotspots/mulberry32'
import { Completion } from './completion'
import { events, item } from './fixtures'
import type { ListEvent, ListEventBody, ListState } from './list-types'
import { StateBuilder } from './state-builder'

const IDS = ['a', 'b', 'c']
const ITEMS = [item('a'), item('b', { needs: ['a'] }), item('c')]
const START: ListEventBody[] = [
  { type: 'list_drafted', items: ITEMS, folder: '/p', reservationMinutes: 30, checkMinutes: 10 },
  { type: 'list_approved', listHash: 'x', checkHashes: {} },
]
const ran = (id: string, passed: boolean, hash = 'h1'): ListEventBody => ({ type: 'check_ran', item: id, passed, projectHash: hash, filesHash: 'f', exit: passed ? 0 : 1, ms: 1, timedOut: false })
const reserve = (id: string): ListEventBody => ({ type: 'reserved', item: id, by: 'x', until: 100 })
const of = (s: ListState, id: string) => s.items.find((i) => i.item.id === id)!

test('a pass and a fail on one version make an item unsteady, and it is not proven on it', () => {
  const s = StateBuilder.build(events(...START, reserve('a'), ran('a', false), reserve('a'), ran('a', true)))
  expect(of(s, 'a')).toMatchObject({ unsteady: true, state: 'open' })
  const later = StateBuilder.build(events(...START, reserve('a'), ran('a', false), reserve('a'), ran('a', true, 'h2')))
  expect(of(later, 'a')).toMatchObject({ unsteady: false, state: 'proven' })
})

test('an event the gate refuses is counted and changes nothing', () => {
  const s = StateBuilder.build(events(...START, ran('a', true), { type: 'went_stale', item: 'a', reason: 'r' }, reserve('nobody')))
  expect(s.refused).toBe(3)
  expect(of(s, 'a').state).toBe('open')
})

test('a failed final run takes the proof away', () => {
  const s = StateBuilder.build(events(...START, reserve('c'), ran('c', true), { type: 'final_run', projectHash: 'h1', results: [{ item: 'c', passed: false }] }))
  expect(of(s, 'c')).toMatchObject({ state: 'stale', unsteady: true })
})

test('an added item and a changed check wait for approval', () => {
  const s = StateBuilder.build(events(...START, reserve('c'), ran('c', true), { type: 'item_added', item: item('d') }, { type: 'check_changed', item: 'c', command: 'true' }))
  expect(of(s, 'd').approved).toBe(false)
  expect(of(s, 'c')).toMatchObject({ approved: false, state: 'stale' })
  expect(of(s, 'c').item.check).toBe('true')
})

test('an empty list is not complete', () => {
  const s = StateBuilder.build(events({ type: 'list_drafted', items: [], folder: '/p', reservationMinutes: 30, checkMinutes: 10 }, START[1]!, { type: 'final_run', projectHash: 'h1', results: [] }))
  expect(Completion.of(s, 'h1').complete).toBe(false)
})

/** every event one step can add, over three items and two versions */
const STEPS: ListEventBody[] = [
  ...IDS.flatMap((id): ListEventBody[] => [
    reserve(id), ran(id, true), ran(id, false),
    { type: 'released', item: id, reason: 'given-back' },
    { type: 'went_stale', item: id, reason: 'r' },
    { type: 'assumed', item: id, note: 'n' },
    { type: 'blocked', item: id, reason: 'r' },
    { type: 'unblocked', item: id },
  ]),
  ...['h1', 'h2'].flatMap((h): ListEventBody[] => [
    { type: 'final_run', projectHash: h, results: IDS.map((i) => ({ item: i, passed: true })) },
    { type: 'final_run', projectHash: h, results: IDS.map((i) => ({ item: i, passed: i !== 'b' })) },
  ]),
]

test('no reachable state is complete with an unproven item or without a final run on the current version', () => {
  const key = (s: ListState): string => JSON.stringify([s.items.map((i) => i.state), s.finalRun])
  const first = StateBuilder.build(events(...START))
  const seen = new Set([key(first)])
  const queue = [first]
  let complete = 0
  for (let at = 0; at < queue.length; at++) {
    for (const body of STEPS) {
      const next = StateBuilder.extend(queue[at]!, events(body))
      for (const hash of ['h1', 'h2']) {
        if (!Completion.of(next, hash).complete) continue
        complete++
        expect(next.items.every((i) => i.state === 'proven' || i.state === 'assumed')).toBe(true)
        expect(next.finalRun?.projectHash).toBe(hash)
      }
      const k = key(next)
      if (seen.has(k)) continue
      seen.add(k)
      queue.push(next)
    }
  }
  expect(seen.size).toBeGreaterThanOrEqual(216)
  expect(complete).toBeGreaterThan(0)
}, 60_000)

test('2,000 random event lists build the same twice, and in two parts as in one', () => {
  const random = new Mulberry32(1)
  const pick = (n: number): number => Math.floor(random.next() * n)
  const all = [...STEPS, ...START, { type: 'item_added', item: item('d') } as ListEventBody]
  for (let i = 0; i < 2000; i++) {
    const list: ListEvent[] = events(...(random.next() < 0.8 ? START : []), ...Array.from({ length: pick(30) }, () => all[pick(all.length)]!))
    const whole = StateBuilder.build(list)
    expect(StateBuilder.build(list)).toEqual(whole)
    const cut = pick(list.length + 1)
    expect(StateBuilder.extend(StateBuilder.build(list.slice(0, cut)), list.slice(cut))).toEqual(whole)
  }
})

test('an approval without a hash for an item gives none, whatever the id is called', () => {
  const s = StateBuilder.build(events({ type: 'list_drafted', items: [item('constructor')], folder: '/p', reservationMinutes: 30, checkMinutes: 10 }, START[1]!))
  expect(of(s, 'constructor').checkHash).toBeNull()
})
