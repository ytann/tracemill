import { expect, test } from 'bun:test'

import { AXIS_IDS, type AxisId } from './axis-id'
import type { AxisMeasureResult } from './axis-measure-result'
import { DefaultCurve } from './default-curve'
import { OwnHistoryCurve } from './own-history-curve'
import type { ReferenceCurve } from './reference-curve'
import { ScoreEngine, type ScoreInput } from './score-engine'

const GOOD: Record<AxisId, number> = { success: 0.85, reliability: 0.96, focus: 0.95, efficiency: 1.6, autonomy: 50, quality: 0.9 }

function axes(over: Partial<Record<AxisId, Partial<AxisMeasureResult>>> = {}, raws: Record<AxisId, number> = GOOD): AxisMeasureResult[] {
  return AXIS_IDS.map((axis) => ({
    axis, raw: raws[axis], n: 25, trust: 'counted' as const, evidenceRefs: [], enough: true, judgeId: null, ...over[axis],
  }))
}

function input(over: Partial<ScoreInput> = {}): ScoreInput {
  return {
    scope: { kind: 'project', id: 'p' }, mode: 'build', axes: axes(), tasksInScope: 10, finishedTotal: 30,
    curve: new DefaultCurve(), now: 123, ...over,
  }
}

const engine = new ScoreEngine()
const round1 = (x: number) => Math.round(x * 10) / 10

test('six good axes in build mode: weighted mean and grade', () => {
  const r = engine.score(input())
  expect(r.axes.map((a) => a.axis)).toEqual([...AXIS_IDS])
  for (const a of r.axes) expect(a.score).toBe(90)
  expect(r.composite).toBe(90)
  expect(r.grade).toBe('A')
  // efficiency has a score but weight 0 on the grade curve, so the note says so
  expect(r.notes).toEqual(['Efficiency compares you with your own usual, so it is shown but does not change the grade.'])
  expect(r.confidence).toBe('normal')
  expect(r.computedAt).toBe(123)
})

test('composite is the weighted mean of the axis scores', () => {
  const raws = { success: 0.6, reliability: 0.96, focus: 0.7, efficiency: 1.0, autonomy: 20, quality: 0.75 }
  const r = engine.score(input({ axes: axes({}, raws) }))
  // efficiency (base 15) has weight 0 on the grade curve; the other five are scaled to 100: w * 100 / 85
  const w = [20, 10, 15, 0, 10, 30].map((x) => (x * 100) / 85)
  const expected = round1(r.axes.reduce((s, a, i) => s + (a.score as number) * w[i] / 100, 0))
  expect(r.composite).toBe(expected)
  expect(r.axes.find((a) => a.axis === 'success')!.score).toBe(70)
  expect(r.axes.find((a) => a.axis === 'reliability')!.score).toBe(90)
})

test('axis without enough data is dropped and weights renormalised', () => {
  const r = engine.score(input({ axes: axes({ autonomy: { enough: false } }) }))
  const a = r.axes.find((x) => x.axis === 'autonomy')!
  expect(a.dropped).toBe('no-data')
  expect(a.score).toBeNull()
  expect(a.weight).toBe(0)
  // build without autonomy (10) and efficiency (15): 75 left, so success is 20 * 100 / 75
  expect(r.axes.find((x) => x.axis === 'success')!.weight).toBeCloseTo((20 * 100) / 75, 9)
  expect(r.notes[0]).toStartWith('Worked out from 5 of 6 areas.')
  expect(r.notes[0]).toBe('Worked out from 5 of 6 areas. Left out: Autonomy (not enough data).')
})

test('raw null is dropped too, and a missing axis counts as not enough', () => {
  const list = axes({ focus: { raw: null, n: 0 } }).filter((a) => a.axis !== 'quality')
  const r = engine.score(input({ axes: list }))
  expect(r.axes.find((a) => a.axis === 'focus')!.dropped).toBe('no-data')
  expect(r.axes.find((a) => a.axis === 'quality')!.dropped).toBe('no-data')
  expect(r.notes[0]).toBe('Worked out from 4 of 6 areas. Left out: Focus, Quality (not enough data).')
})

test('research: quality not-in-mode, no missing-data note', () => {
  const r = engine.score(input({ mode: 'research' }))
  const q = r.axes.find((a) => a.axis === 'quality')!
  expect(q.dropped).toBe('not-in-mode')
  expect(q.weight).toBe(0)
  // research without quality (0) and efficiency (25 base, 0 on the grade curve): 75 left
  expect(r.axes.filter((a) => a.dropped === null).map((a) => a.weight)).toEqual([25 * 100 / 75, 10 * 100 / 75, 20 * 100 / 75, 0, 20 * 100 / 75])
  expect(r.notes.join(' ')).not.toContain('Worked out')
  expect(r.composite).toBe(90)
})

test('research with missing data counts possible as 5', () => {
  const r = engine.score(input({ mode: 'research', axes: axes({ autonomy: { enough: false } }) }))
  expect(r.notes[0]).toStartWith('Worked out from 4 of 5 areas.')
})

test('floor holds success down with an own curve whose median is 0', () => {
  const s = {} as Record<AxisId, number[]>
  for (const a of AXIS_IDS) s[a] = Array.from({ length: 30 }, () => 0)
  const r = engine.score(input({ curve: new OwnHistoryCurve('all', s, 30), axes: axes({}, { ...GOOD, success: 0 }) }))
  const a = r.axes.find((x) => x.axis === 'success')!
  expect(a.score as number).toBeLessThanOrEqual(40)
  expect(a.floorApplied).toBe(true)
  expect(r.notes).toContain('Success is held down by a fixed floor because many tasks failed.')
})

test('floor not applied when curve score is already lower', () => {
  const r = engine.score(input({ axes: axes({}, { ...GOOD, success: 0.1 }) }))
  const a = r.axes.find((x) => x.axis === 'success')!
  expect(a.score).toBe(20)
  expect(a.floorApplied).toBe(false)
})

test('early estimate boundary at 20', () => {
  const low = engine.score(input({ finishedTotal: 19 }))
  expect(low.earlyEstimate).toBe(true)
  expect(low.confidence).toBe('low')
  expect(low.notes).toContain('Early estimate: you have 19 finished tasks; 20 are needed for a steady score.')
  expect(engine.score(input({ finishedTotal: 20 })).earlyEstimate).toBe(false)
})

test('small sample boundary at 5 and custom limit', () => {
  const four = engine.score(input({ tasksInScope: 4 }))
  expect(four.smallSample).toBe(true)
  expect(four.confidence).toBe('low')
  expect(four.notes).toContain('Small sample: 4 tasks in this scope; 5 are needed.')
  expect(engine.score(input({ tasksInScope: 5 })).smallSample).toBe(false)
  expect(engine.score(input({ tasksInScope: 3, smallSampleBelow: 3 })).smallSample).toBe(false)
  expect(engine.score(input({ tasksInScope: 2, smallSampleBelow: 3 })).smallSample).toBe(true)
})

test('counts', () => {
  const r = engine.score(input({ finishedTotal: 7, tasksInScope: 2, smallSampleBelow: 4 }))
  expect(r.counts).toEqual({ finishedTotal: 7, neededTotal: 20, inScope: 2, neededScope: 4 })
})

test('weakest is the lowest score; ties go to the earlier axis', () => {
  expect(engine.score(input()).weakest).toBe('success')
  const raws = { ...GOOD, focus: 0.7, quality: 0.7 }
  const r = engine.score(input({ axes: axes({}, raws) }))
  expect(r.weakest).toBe('focus')
  const r2 = engine.score(input({ axes: axes({}, { ...GOOD, autonomy: 8 }) }))
  expect(r2.weakest).toBe('autonomy')
})

test('weakest ignores dropped axes', () => {
  const r = engine.score(input({ mode: 'research', axes: axes({}, { ...GOOD, quality: 0 }) }))
  expect(r.weakest).not.toBe('quality')
})

test('no axes: composite and grade null, low confidence', () => {
  const r = engine.score(input({ axes: [] }))
  expect(r.composite).toBeNull()
  expect(r.grade).toBeNull()
  expect(r.weakest).toBeNull()
  expect(r.confidence).toBe('low')
  expect(r.axes).toHaveLength(6)
  expect(r.axes.every((a) => a.dropped === 'no-data' && a.weight === 0)).toBe(true)
})

test('one axis left: composite equals its score, weight 100', () => {
  const only = axes().map((a) => ({ ...a, enough: a.axis === 'focus' }))
  const r = engine.score(input({ axes: only }))
  expect(r.composite).toBe(90)
  expect(r.axes.find((a) => a.axis === 'focus')!.weight).toBe(100)
})

test('curve version copied and judge id from an AI-judged axis', () => {
  const r = engine.score(input({ axes: axes({ quality: { trust: 'ai-judged', judgeId: 'claude-haiku' } }) }))
  expect(r.curveVersion).toBe('default-2')
  expect(r.judgeId).toBe('claude-haiku')
  expect(r.axes.find((a) => a.axis === 'quality')!.trust).toBe('ai-judged')
  expect(engine.score(input()).judgeId).toBe('')
})

test('non-finite raw gives score 0 without throwing', () => {
  const r = engine.score(input({ axes: axes({}, { ...GOOD, focus: NaN, efficiency: Infinity }) }))
  expect(r.axes.find((a) => a.axis === 'focus')!.score).toBe(0)
  expect(r.axes.find((a) => a.axis === 'efficiency')!.score).toBe(0)
})

test('two modes give two different composites for the same axes', () => {
  const raws = { success: 0.6, reliability: 0.96, focus: 0.7, efficiency: 1.0, autonomy: 20, quality: 0.5 }
  const a = engine.score(input({ mode: 'build', axes: axes({}, raws) }))
  const b = engine.score(input({ mode: 'ops', axes: axes({}, raws) }))
  expect(a.composite).not.toBe(b.composite)
  expect(a.mode).toBe('build')
  expect(b.mode).toBe('ops')
})

test('grade respects the axis floor of the grade rule', () => {
  const r = engine.score(input({ axes: axes({}, { ...GOOD, autonomy: 8 }) }))
  // autonomy 40 under A floor of 60: B at best
  expect(r.grade).not.toBe('A')
})

test('a no-data axis carries its missing reason onto the axis and into the notes', () => {
  const why = 'No commits or test results were recorded for this project, so success cannot be measured.'
  const r = engine.score(input({ axes: axes({ success: { enough: false, raw: null, missingReason: why } }) }))
  const s = r.axes.find((a) => a.axis === 'success')!
  expect(s.dropped).toBe('no-data')
  expect(s.missingReason).toBe(why)
  expect(r.notes).toContain(why)
  expect(r.axes.find((a) => a.axis === 'reliability')!.missingReason).toBeUndefined()
})

test('efficiency on the default (grade) curve is shown with weight 0 and does not change the composite', () => {
  const r = engine.score(input({ axes: axes({}, { ...GOOD, efficiency: 0.5 }) }))
  const e = r.axes.find((a) => a.axis === 'efficiency')!
  expect(e.score).not.toBeNull()
  expect(e.dropped).toBeNull()
  expect(e.weight).toBe(0)
  expect(e.againstUsual).toBe(true)
  expect(r.axes.find((a) => a.axis === 'success')!.weight).toBeCloseTo((20 * 100) / 85, 9)
  expect(r.composite).toBe(90)
  expect(r.grade).toBe('A')
  expect(r.weakest).not.toBe('efficiency')
  expect(r.notes).toContain('Efficiency compares you with your own usual, so it is shown but does not change the grade.')
})

test('efficiency alone with data: composite and grade are null', () => {
  const list = axes({ success: { enough: false }, reliability: { enough: false }, focus: { enough: false }, autonomy: { enough: false }, quality: { enough: false } })
  const r = engine.score(input({ axes: list }))
  expect(r.axes.find((a) => a.axis === 'efficiency')!.weight).toBe(0)
  expect(r.composite).toBeNull()
  expect(r.grade).toBeNull()
})

test('efficiency counts on the own-history curve (vs your usual)', () => {
  const own = { kind: 'own', version: 'own-1:all:30:00000000', mode: 'all', map: (axis: AxisId) => (axis === 'efficiency' ? 10 : 90) } as unknown as ReferenceCurve
  const r = engine.score(input({ curve: own }))
  expect(r.axes.find((a) => a.axis === 'efficiency')!.weight).toBe(15)
  expect(r.composite).toBe(78)
})
