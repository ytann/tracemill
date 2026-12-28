import { expect, test } from 'bun:test'

import { MistakeRanker } from './mistake-ranker'
import type { StepRate } from './step-failure-rate'

const rate = (signature: string, tries: number, failed: number, smoothed: number): StepRate => ({
  signature,
  tries,
  failed,
  rate: failed / tries,
  low: 0,
  high: 1,
  smoothed,
})

test('mistake ranker: seen orders by failure count descending', () => {
  const input = [
    rate('a', 10, 2, 0.2),
    rate('b', 100, 10, 0.1),
    rate('c', 5, 5, 0.8),
  ]
  expect(MistakeRanker.rank(input, 10, 'seen').map((r) => r.signature)).toEqual(['b', 'c', 'a'])
})

test('mistake ranker: rate orders by smoothed rate descending', () => {
  const input = [
    rate('rare', 1, 1, 0.43),
    rate('frequent', 80, 40, 0.49),
    rate('common', 1000, 10, 0.01),
  ]
  expect(MistakeRanker.rank(input, 10, 'rate').map((r) => r.signature)).toEqual(['frequent', 'rare', 'common'])
})

test('mistake ranker: expected orders by smoothed rate times tries per task', () => {
  // expected over 10 tasks:
  //   a: 0.4 * (5 / 10) = 0.2
  //   b: 0.2 * (50 / 10) = 1.0
  //   c: 0.5 * (10 / 10) = 0.5
  const input = [
    rate('a', 5, 2, 0.4),
    rate('b', 50, 10, 0.2),
    rate('c', 10, 5, 0.5),
  ]
  expect(MistakeRanker.rank(input, 10, 'expected').map((r) => r.signature)).toEqual(['b', 'c', 'a'])
})

test('mistake ranker: breaks ties by signature order and does not mutate input', () => {
  const input = [
    rate('z', 10, 3, 0.3),
    rate('a', 10, 3, 0.3),
    rate('m', 10, 3, 0.3),
  ]
  expect(MistakeRanker.rank(input, 5, 'seen').map((r) => r.signature)).toEqual(['a', 'm', 'z'])
  expect(MistakeRanker.rank(input, 5, 'rate').map((r) => r.signature)).toEqual(['a', 'm', 'z'])
  expect(MistakeRanker.rank(input, 5, 'expected').map((r) => r.signature)).toEqual(['a', 'm', 'z'])
  expect(input.map((r) => r.signature)).toEqual(['z', 'a', 'm'])
})

test('mistake ranker: expected handles zero tasks without NaN', () => {
  const input = [rate('b', 10, 5, 0.5), rate('a', 10, 5, 0.5)]
  expect(MistakeRanker.rank(input, 0, 'expected').map((r) => r.signature)).toEqual(['a', 'b'])
})
