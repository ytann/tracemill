import { expect, test } from 'bun:test'

import { AXIS_IDS, type AxisId } from './axis-id'
import { CurveChooser } from './curve-chooser'
import type { HistorySource } from './history-source'
import type { TaskMode } from './task-mode'

class FakeHistory implements HistorySource {
  constructor(private total: number, private perMode: number, private value: (i: number) => number = (i) => i + 1) {}
  finishedTaskCount(mode?: TaskMode): number {
    return mode ? this.perMode : this.total
  }
  perTaskValues(_axis: AxisId, mode?: TaskMode): number[] {
    return Array.from({ length: mode ? this.perMode : this.total }, (_, i) => this.value(i))
  }
}

test('total 5 and 19 give the default curve, early estimate', () => {
  for (const total of [0, 5, 19]) {
    const r = CurveChooser.choose(new FakeHistory(total, total))
    expect(r.curve.kind).toBe('default')
    expect(r.earlyEstimate).toBe(true)
    expect(r.finishedTotal).toBe(total)
  }
})

test('the grade always uses the default curve, however much history there is', () => {
  for (const [total, perMode] of [[20, 19], [30, 20], [500, 3]] as const) {
    const r = CurveChooser.choose(new FakeHistory(total, perMode))
    expect(r.curve.kind).toBe('default')
    expect(r.curve.version).toBe('default-2')
    expect(r.earlyEstimate).toBe(false)
    expect(r.finishedTotal).toBe(total)
  }
})

test('usual: null under 20 finished tasks', () => {
  expect(CurveChooser.usual(new FakeHistory(19, 19), 'fix')).toBeNull()
})

test('usual: total 20 with mode count 19 gives own all', () => {
  const c = CurveChooser.usual(new FakeHistory(20, 19), 'fix')!
  expect(c.kind).toBe('own')
  expect(c.mode).toBe('all')
})

test('usual: mode count 20 gives own with that mode', () => {
  const c = CurveChooser.usual(new FakeHistory(30, 20), 'fix')!
  expect(c.mode).toBe('fix')
  expect(c.version).toMatch(/^own-1:fix:20:/)
})

test('total 500', () => {
  const c = CurveChooser.usual(new FakeHistory(500, 3), 'ops')!
  expect(c.version).toMatch(/^own-1:all:500:/)
})

test('usual: all-equal values map to 70', () => {
  const c = CurveChooser.usual(new FakeHistory(30, 30, () => 0.9), 'build')!
  for (const a of AXIS_IDS) expect(c.map(a, 0.9)).toBe(70)
})
