import { describe, expect, test } from 'bun:test'
import { TOKEN_WORDS } from '../words/token-efficiency-words'
import { TokenPageFixture as F } from './token-page-fixture'
import { TokenShares } from './token-shares'

const of = (spec: Parameters<typeof F.goal>[1]): TokenShares => TokenShares.of(F.goal('p', spec))

describe('TokenShares', () => {
  test('off-topic tokens are in neither part', () => {
    const s = of({ reached: 50, unproven: 50, aside: 900 })
    expect([s.counted, s.low, s.high]).toEqual([100, '50%', '100%'])
  })

  test('each percent is the plain rounded share, never moved to make the parts add up', () => {
    const s = of({ reached: 1, unproven: 1, wasted: { failed: 1 } })
    expect(s.shown.map((x) => x.text)).toEqual(['33%', '33%', '33%'])
    expect([s.low, s.high]).toEqual(['33%', '67%'])
    expect(of({ reached: 6_439, unproven: 3_376, wasted: { failed: 185 } }).shown.map((x) => x.text)).toEqual(['64%', '34%', '2%'])
    expect(of({ reached: 9_815, wasted: { failed: 100, redone: 85 } }).low).toBe('98%')
  })

  test('low equals high without unproven work', () => {
    const s = of({ reached: 3, wasted: { failed: 1 } })
    expect([s.low, s.high]).toEqual(['75%', '75%'])
  })

  test('a share is never said to be nothing or all when it is not', () => {
    const s = of({ reached: 1_000_000, wasted: { failed: 3 } })
    expect([s.low, s.wasted[0]!.text]).toEqual(['over 99%', 'under 1%'])
    expect(of({ reached: 3, wasted: { failed: 1_000_000 } }).low).toBe('under 1%')
    expect(of({ reached: 10 }).low).toBe('100%')
  })

  test('nothing counted is no share, not a division by zero', () => {
    const s = of({ aside: 10 })
    expect([s.counted, s.shown.length]).toEqual([0, 0])
  })

  test('amounts read well at every size', () => {
    expect([950, 9_949, 14_000, 999_600, 1_200_000, 300_000_000, 2_340_000_000].map(TOKEN_WORDS.amount)).toEqual(['950', '9,949', '14k', '1M', '1.2M', '300M', '2.3B'])
  })
})
