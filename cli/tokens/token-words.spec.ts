import { expect, test } from 'bun:test'

import { TokenWords } from './token-words'

test('a share is rounded on its own, and says in words when it is almost nothing or almost all', () => {
  expect([0, 0.0001, 0.0099, 0.01, 0.125, 0.4149, 0.415, 0.99, 0.9901, 0.99999, 1].map(TokenWords.percent))
    .toEqual(['0%', 'under 1%', 'under 1%', '1%', '13%', '41%', '42%', '99%', 'over 99%', 'over 99%', '100%'])
  expect([1 / 3, 1 / 3, 1 / 3].map(TokenWords.percent)).toEqual(['33%', '33%', '33%'])
  expect(TokenWords.percent(NaN)).toBe('0%')
})

test('every use has one name', () => {
  expect((['reached', 'unproven', 'corrected', 'redone', 'repeated', 'failed', 'dropped', 'aside'] as const).map(TokenWords.use)).toEqual([
    'reached a result that stood', 'no trace to a result', 'you corrected it', 'written, then replaced', 'same step again', 'failed calls', 'task not done', 'off topic'])
})
