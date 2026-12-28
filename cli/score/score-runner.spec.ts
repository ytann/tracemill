import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { MemoryScoreStore } from '../query/memory-score-store'
import { AXIS_IDS } from './axis-id'
import { MeasureDb } from './measure-db.fixture'
import { MeasuredHistorySource } from './measured-history-source'
import { ScopeMeasurer } from './scope-measurer'
import { ScoreRunner } from './score-runner'
import { SqliteGoalCheckSource } from './sqlite-goal-check-source'
import { SqliteMeasureSource } from './sqlite-measure-source'

let m: MeasureDb
let source: SqliteMeasureSource
let store: MemoryScoreStore
let goals: SqliteGoalCheckSource
const lookup = { passed: () => false }
const NOW = 1_800_000_000_000

beforeEach(async () => {
  m = await MeasureDb.create()
})
afterEach(async () => {
  source?.close()
  goals?.close()
  await m.close()
})

/** n finished tasks over 2 projects, each with 10 steps and one prompt per session */
function fill(n: number, signals = true, mode = 'build'): void {
  for (let i = 0; i < n; i++) {
    const project = i % 2 === 0 ? 'p1' : 'p2'
    const session = `s${i % 5}`
    m.task({ session, task: `T-${i}`, project, mode, outcome: i % 4 === 0 ? 'corrected' : 'committed', corrections: i % 4 === 0 ? 1 : 0,
      started: 1_000 + i, ended: 2_000 + i, steps: 20, failed: i % 3, tokensIn: 500 + i * 10, tokensOut: 500, active: 30_000 + i * 1000 })
    m.step({ id: `t${i}`, session, task: `T-${i}`, ts: 5_000 + i, head: 'bun', sub: 'test', outcome: 'ok', passed: 2 })
    if (signals) m.step({ id: `p${i}`, session, task: `T-${i}`, ts: 4_000 + i, event: 'user_prompt', tool: '' })
  }
}

function runner(): ScoreRunner {
  source = new SqliteMeasureSource(m.path)
  goals = new SqliteGoalCheckSource(m.path, null, 1)
  store = new MemoryScoreStore()
  return new ScoreRunner(source, ScopeMeasurer.standard(source, lookup, goals).measures, store, { smallSampleBelow: 5, now: () => NOW })
}

test('25 finished tasks: composite, grade, default curve for the grade, own curve for vs usual, stored result found (S-01 data half)', () => {
  fill(25)
  const r = runner()
  const curves = spyOn(store, 'saveCurve')
  for (const scope of [{ kind: 'session', id: 's1' }, { kind: 'project', id: 'p1' }, { kind: 'week', id: '1969-12-29' }] as const) {
    const res = r.run(scope)
    expect(res.axes.map((a) => a.axis)).toEqual([...AXIS_IDS])
    expect(res.axes.filter((a) => a.dropped === null)).toHaveLength(6)
    expect(res.axes.every((a) => a.raw !== null)).toBe(true)
    expect(res.composite).not.toBeNull()
    expect(res.grade).not.toBeNull()
    expect(res.earlyEstimate).toBe(false)
    expect(store.find(scope, res.mode)).toEqual(res)
  }
  const proj = store.find({ kind: 'project', id: 'p1' }, 'build')!
  expect(proj.curveVersion).toBe('default-2')
  expect(proj.vsUsual).toEqual(r.run({ kind: 'project', id: 'p1' }).vsUsual)
  expect(proj.vsUsual!.finishedTasks).toBe(25)
  // your own curve is kept, with its anchor rows
  expect(curves).toHaveBeenCalled()
  const [version] = curves.mock.calls[0]!
  expect(store.curveRows(version).length).toBeGreaterThan(0)
})

test('12 finished tasks: early estimate on the default curve', () => {
  fill(12)
  const res = runner().run({ kind: 'project', id: 'p1' })
  expect(res.earlyEstimate).toBe(true)
  expect(res.curveVersion).toBe('default-2')
  expect(res.notes.some((n) => n.startsWith('Early estimate'))).toBe(true)
})

test('under 20 finished tasks: vs usual is null', () => {
  fill(12)
  const res = runner().run({ kind: 'project', id: 'p1' })
  expect(res.vsUsual).toBeNull()
})

test('same session, two different histories: same composite and grade, different vs usual', () => {
  fill(25)
  const first = runner().run({ kind: 'session', id: 's1' })
  for (let i = 0; i < 15; i++) {
    m.task({ session: 'other', task: `X-${i}`, project: 'p3', outcome: 'corrected', corrections: 1, failed: 6, steps: 20,
      started: 1_000 + i, ended: 2_000 + i, tokensIn: 9_000 + i * 500, tokensOut: 9_000, active: 900_000 + i * 50_000 })
  }
  const second = runner().run({ kind: 'session', id: 's1' })
  expect(second.composite).toBe(first.composite)
  expect(second.grade).toBe(first.grade)
  expect(second.vsUsual!.composite).not.toBe(first.vsUsual!.composite)
})

test('a scope with 4 tasks is a small sample', () => {
  fill(25)
  const res = runner().run({ kind: 'session', id: 's0' }) // 5 tasks: s0 holds i = 0,5,10,15,20
  expect(res.counts.inScope).toBe(5)
  const small = runner().run({ kind: 'project', id: 'nothing' })
  expect(small.smallSample).toBe(true)
  m.task({ session: 'solo', task: 'T-a' })
  m.task({ session: 'solo', task: 'T-b' })
  m.task({ session: 'solo', task: 'T-c' })
  m.task({ session: 'solo', task: 'T-d' })
  source.close()
  const again = runner().run({ kind: 'session', id: 'solo' })
  expect(again.counts.inScope).toBe(4)
  expect(again.smallSample).toBe(true)
})

test('no Autonomy data is dropped as no-data with a composite note (S-07)', () => {
  fill(25, false)
  const res = runner().run({ kind: 'project', id: 'p1' })
  const a = res.axes.find((x) => x.axis === 'autonomy')!
  expect(a.dropped).toBe('no-data')
  expect(a.score).toBeNull()
  expect(res.composite).not.toBeNull()
  expect(res.notes.some((n) => n.includes('Autonomy') && n.includes('not enough data'))).toBe(true)
})

test('mode switch changes the composite and drops Quality as not-in-mode for research', () => {
  fill(25)
  const r = runner()
  const build = r.run({ kind: 'project', id: 'p1' })
  const research = r.run({ kind: 'project', id: 'p1' }, 'research')
  expect(build.mode).toBe('build')
  expect(research.mode).toBe('research')
  expect(research.composite).not.toBe(build.composite)
  expect(research.axes.find((a) => a.axis === 'quality')!.dropped).toBe('not-in-mode')
})

test('default mode is the most common one; ties go build, fix, research, ops; none gives build', () => {
  fill(6, true, 'fix')
  expect(runner().run({ kind: 'project', id: 'p1' }).mode).toBe('fix')
  expect(runner().run({ kind: 'project', id: 'nothing' }).mode).toBe('build')
})

test('running twice gives the same result and writes nothing to the database', () => {
  fill(25)
  const r = runner()
  const first = r.run({ kind: 'project', id: 'p1' })
  expect(r.run({ kind: 'project', id: 'p1' })).toEqual(first)
  expect((m.db.query('SELECT COUNT(*) AS n FROM score').get() as { n: number }).n).toBe(0)
  expect((m.db.query('SELECT COUNT(*) AS n FROM task').get() as { n: number }).n).toBe(25)
})

test('history source and runner agree on the finished count', () => {
  fill(25)
  const r = runner()
  const h = new MeasuredHistorySource(source, ScopeMeasurer.standard(source, lookup, goals).measures)
  expect(h.finishedTaskCount()).toBe(25)
  expect(r.run({ kind: 'project', id: 'p1' }).counts.finishedTotal).toBe(25)
})
