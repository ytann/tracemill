import { expect, test } from 'bun:test'

import { AXIS_IDS } from './axis-id'
import { DefaultCurve } from './default-curve'

test('version and kind', () => {
  const c = new DefaultCurve()
  expect(c.version).toBe('default-2')
  expect(c.kind).toBe('default')
  expect(c.mode).toBeNull()
})

test('each axis maps p10 to 40, p50 to 70, p90 to 90', () => {
  const c = new DefaultCurve()
  for (const axis of AXIS_IDS) {
    const [p10, p50, p90] = DefaultCurve.anchors(axis)
    expect(c.map(axis, p10)).toBeCloseTo(40, 9)
    expect(c.map(axis, p50)).toBeCloseTo(70, 9)
    expect(c.map(axis, p90)).toBeCloseTo(90, 9)
  }
})

test('shipped anchors', () => {
  expect(DefaultCurve.anchors('success')).toEqual([0.3, 0.6, 0.85])
  expect(DefaultCurve.anchors('reliability')).toEqual([0.75, 0.88, 0.96])
  expect(DefaultCurve.anchors('focus')).toEqual([0.7, 0.85, 0.95])
  expect(DefaultCurve.anchors('efficiency')).toEqual([0.5, 1.0, 1.6])
  expect(DefaultCurve.anchors('autonomy')).toEqual([8, 20, 50])
  expect(DefaultCurve.anchors('quality')).toEqual([0.5, 0.75, 0.9])
})
