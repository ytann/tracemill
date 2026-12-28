import { expect, test } from 'bun:test'

import { item, memory } from './fixtures'
import type { ListEventBody } from './list-types'
import { ServiceLog } from './service-log'

const log = (files = memory()) => ({ files, log: new ServiceLog(files, '/pipe', 'my app/..', () => 7) })
const add = (l: ServiceLog, id: string) => l.transact(async (_, append) => append({ type: 'unblocked', item: id }))

test('events are numbered and appended, in a file with a safe name', async () => {
  const s = log()
  await add(s.log, 'a')
  await add(s.log, 'b')
  expect(s.log.path).toMatch(/^\/pipe\/lists\/my_app_\.\.-[0-9a-f]{8}\.jsonl$/)
  expect((await s.log.read()).events.map((e) => [e.n, e.ts, e.v])).toEqual([[1, 7, 1], [2, 7, 1]])
})

test('a torn last line is ignored and reported, and writing goes on', async () => {
  const s = log()
  await add(s.log, 'a')
  await s.files.append(s.log.path, '{"v":1,"n":2,"ty')
  expect(await s.log.read()).toMatchObject({ torn: 1 })
  await add(s.log, 'b')
  const read = await s.log.read()
  expect(read.torn).toBe(1)
  expect(read.events.map((e) => e.n)).toEqual([1, 2])
})

test('a damaged line that lost an event is refused', async () => {
  const s = log()
  await add(s.log, 'a')
  await add(s.log, 'b')
  await add(s.log, 'c')
  const text = (await s.files.read(s.log.path))!.split('\n')
  text[1] = 'broken'
  await s.files.write(s.log.path, text.join('\n'))
  await expect(s.log.read()).rejects.toThrow('damaged')
  await expect(add(s.log, 'd')).rejects.toThrow('damaged')
})

test('a line with a missing or wrong field is damage, also as the last line', async () => {
  const bad = [
    { type: 'list_drafted', folder: '/p', reservationMinutes: 30, checkMinutes: 10 },
    { type: 'list_drafted', items: [{ id: 'a' }], folder: '/p', reservationMinutes: 30, checkMinutes: 10 },
    { type: 'list_approved', listHash: 'x' },
    { type: 'list_approved', listHash: 'x', checkHashes: { a: 1 } },
    { type: 'item_added', item: null },
    { type: 'reserved', item: 'a', by: 'x', until: '1' },
    { type: 'check_ran', item: 'a', passed: 'yes', projectHash: 'h', filesHash: 'f', exit: 0, ms: 1, timedOut: false },
    { type: 'final_run', projectHash: 'h' },
    { type: 'final_run', projectHash: 'h', results: [null] },
    { type: 'unblocked' },
  ]
  for (const body of bad) {
    const s = log()
    await add(s.log, 'a')
    await s.files.append(s.log.path, `${JSON.stringify({ ...body, v: 1, n: 2, ts: 1 })}\n`)
    await expect(s.log.read()).rejects.toThrow('damaged at event 2')
  }
})

test('every kind of line as it is written is read back', async () => {
  const s = log()
  const bodies: ListEventBody[] = [
    { type: 'list_drafted', items: [item('a')], folder: '/p', reservationMinutes: 30, checkMinutes: 10 },
    { type: 'list_approved', listHash: 'x', checkHashes: { a: 'h' } },
    { type: 'item_added', item: item('b') },
    { type: 'reserved', item: 'a', by: 'x', until: 1 },
    { type: 'released', item: 'a', reason: 'expired' },
    { type: 'check_ran', item: 'a', passed: false, projectHash: 'h', filesHash: 'f', exit: null, ms: 1, timedOut: true },
    { type: 'went_stale', item: 'a', reason: 'r' },
    { type: 'assumed', item: 'a', note: '' },
    { type: 'blocked', item: 'a', reason: 'r' },
    { type: 'unblocked', item: 'a' },
    { type: 'check_changed', item: 'a', command: 'true' },
    { type: 'final_run', projectHash: 'h', results: [{ item: 'a', passed: true }] },
  ]
  for (const body of bodies) await s.log.transact(async (_, append) => append(body))
  expect((await s.log.read()).events.map((e) => e.type)).toEqual(bodies.map((b) => b.type))
})

test('names that clean to the same one get their own files; a clean name keeps its file', () => {
  const path = (name: string) => new ServiceLog(memory(), '/pipe', name, () => 1).path
  expect(path('a_b')).toBe('/pipe/lists/a_b.jsonl')
  expect(new Set(['a_b', 'a/b', 'a b', '.', '..', '_', ''].map(path)).size).toBe(7)
})
