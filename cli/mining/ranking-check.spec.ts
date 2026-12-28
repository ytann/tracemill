import { expect, test } from 'bun:test'

import type { Trace } from '../../hooks/process/analysis/trace-builder'
import { call, trace } from './mining-test-data'
import { RankingCheck } from './ranking-check'

function task(id: string, session: string, baseTs: number, specs: Array<{ tool: string; head?: string; sub?: string; path?: string; ok: boolean; count?: number }>): Trace {
  const events = []
  let k = 0
  for (const s of specs) {
    const n = s.count ?? 1
    for (let i = 0; i < n; i++) {
      k += 1
      events.push({ ...call({ tool: s.tool, head: s.head, sub: s.sub, path: s.path, session, status: s.ok ? 'ok' : 'fail' }), ts: baseTs + k })
    }
  }
  return trace(id, events)
}

test('ranking check: empty log returns null scores and null best', () => {
  const res = RankingCheck.run([])
  expect(res.earlierTasks).toBe(0)
  expect(res.laterTasks).toBe(0)
  expect(res.laterFailures).toBe(0)
  expect(res.best).toBeNull()
  expect(res.tieWithin).toBeNull()
  expect(res.scores).toEqual([
    { order: 'seen', hit: null },
    { order: 'rate', hit: null },
    { order: 'expected', hit: null },
  ])
})

test('ranking check: fewer than 2 later sessions returns null', () => {
  const traces = [
    task('t1', 's1', 1000, [{ tool: 'Edit', path: 'a.ts', ok: false }]),
    task('t2', 's2', 2000, [{ tool: 'Edit', path: 'a.ts', ok: false }]),
    task('t3', 's3', 3000, [{ tool: 'Edit', path: 'a.ts', ok: false }]),
  ]
  const res = RankingCheck.run(traces)
  expect(res.earlierTasks).toBe(1)
  expect(res.laterTasks).toBe(2)
  // Put both later tasks in same session to test < 2 sessions
  const sameSession = [
    task('t1', 's1', 1000, [{ tool: 'Edit', path: 'a.ts', ok: false }]),
    task('t2', 's2', 2000, [{ tool: 'Edit', path: 'a.ts', ok: false }]),
    task('t3', 's2', 3000, [{ tool: 'Edit', path: 'a.ts', ok: false }]),
  ]
  const res2 = RankingCheck.run(sameSession)
  expect(res2.best).toBeNull()
  expect(res2.tieWithin).toBeNull()
  expect(res.best).not.toBeNull()
})

test('ranking check: no later failures returns null', () => {
  const traces = Array.from({ length: 5 }, (_, i) => task(`t${i}`, `s${i}`, (i + 1) * 1000, [
    { tool: 'Edit', path: 'a.ts', ok: i < 3 ? false : true },
  ]))
  const res = RankingCheck.run(traces)
  expect(res.laterFailures).toBe(0)
  expect(res.best).toBeNull()
  expect(res.tieWithin).toBeNull()
  expect(res.scores.every((s) => s.hit === null)).toBe(true)
})

test('ranking check: deterministic result on repeat', () => {
  const traces = Array.from({ length: 10 }, (_, i) => task(`t${i}`, `s${i}`, (i + 1) * 10_000, [
    ...Array.from({ length: 12 }, (_, k) => ({ tool: 'Bash', head: `cmd${k}`, ok: k < 8 })),
    { tool: 'Bash', head: 'rare', ok: false },
  ]))
  const first = RankingCheck.run(traces)
  const second = RankingCheck.run(traces)
  expect(second).toEqual(first)
})

test('ranking check: picks the simpler order on a tie', () => {
  const traces = Array.from({ length: 10 }, (_, i) => task(`t${i}`, `s${i}`, (i + 1) * 10_000, [
    { tool: 'Edit', path: 'a.ts', ok: false, count: 2 },
    { tool: 'Read', path: 'a.ts', ok: true, count: 5 },
  ]))
  const res = RankingCheck.run(traces)
  expect(res.scores.map((s) => s.hit)).toEqual([1, 1, 1])
  expect(res.best).toBe('seen')
})

test('ranking check: constructed log where expected beats seen', () => {
  // 10 signatures with 2 fails in 6 tries each (seen = 2)
  // 1 signature ('target') with 1 fail in 10 tries (seen = 1, lower raw rate)
  // Under shrinkage, 'target' has the highest expected failures per task (higher tries * smoothed rate).
  // In later tasks, every failure comes from 'target'.
  const earlierNoise = Array.from({ length: 10 }, (_, k) => ([
    { tool: 'Bash', head: `noise${k}`, ok: false, count: 2 },
    { tool: 'Bash', head: `noise${k}`, ok: true, count: 4 },
  ])).flat()
  const traces: Trace[] = []
  for (let i = 0; i < 6; i++) {
    traces.push(task(`e${i}`, `es${i}`, (i + 1) * 100_000, [
      ...earlierNoise,
      { tool: 'Bash', head: 'target', ok: false, count: 1 },
      { tool: 'Bash', head: 'target', ok: true, count: 9 },
    ]))
  }
  for (let i = 0; i < 4; i++) {
    traces.push(task(`l${i}`, `ls${i}`, (i + 10) * 100_000, [
      { tool: 'Bash', head: 'target', ok: false, count: 5 },
      { tool: 'Bash', head: 'target', ok: true, count: 5 },
    ]))
  }
  const res = RankingCheck.run(traces)
  const seen = res.scores.find((s) => s.order === 'seen')!.hit!
  const expected = res.scores.find((s) => s.order === 'expected')!.hit!
  expect(expected).toBeGreaterThan(seen)
  expect(seen).toBe(0)
  expect(expected).toBe(1)
  expect(res.best).toBe('expected')
})

test('ranking check: what fails after the later tasks began is not known when the order is made', () => {
  const early = (late: boolean): Trace[] => {
    const t3 = task('t3', 's1', 3000, [{ tool: 'Bash', head: 'ok3', ok: true }, { tool: 'Bash', head: 'other', ok: false }])
    // the third task goes on long after the others: this failure is from the future
    if (late) t3.events.push({ ...call({ tool: 'Bash', head: 'rare', session: 's1', status: 'fail' }), ts: 99_000 })
    return [
      task('t1', 's1', 1000, [{ tool: 'Bash', head: 'ok1', ok: true }]), task('t2', 's1', 2000, [{ tool: 'Bash', head: 'ok2', ok: true }]), t3,
      task('t4', 's2', 4000, [{ tool: 'Bash', head: 'rare', ok: false }]), task('t5', 's3', 5000, [{ tool: 'Bash', head: 'rare', ok: false }]),
    ]
  }
  expect(RankingCheck.run(early(true))).toEqual(RankingCheck.run(early(false)))
  expect(RankingCheck.run(early(true)).scores.map((s) => s.hit)).toEqual([0, 0, 0])
})

test('ranking check: with no failure in the earlier tasks there is nothing to rank, so no order is best', () => {
  const res = RankingCheck.run([1, 2, 3, 4, 5].map((i) => task(`t${i}`, `s${i}`, i * 1000, [{ tool: 'Bash', head: 'a', ok: i <= 3 }])))
  expect([res.laterFailures, res.best, res.tieWithin, res.scores.map((s) => s.hit)]).toEqual([2, null, null, [null, null, null]])
})
