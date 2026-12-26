import { expect, test } from 'bun:test'

import { NearWord } from './near-word'

test.each([
  ['films', 'film'], ['flim', 'film'], ['reprot', 'report'], ['headng', null], ['xyz', null], ['x', null], ['fi', 'film'],
] as const)('%s is %s', (typed, meant) => expect(NearWord.of(typed, ['report', 'film', 'tokens', 'forget'])).toBe(meant))
