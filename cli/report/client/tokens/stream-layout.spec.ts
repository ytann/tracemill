import { describe, expect, test } from 'bun:test'
import { StreamLayout } from './stream-layout'
import { TokenPageFixture as F } from './token-page-fixture'
import { TokenShares } from './token-shares'

const plan = (spec: Parameters<typeof F.goal>[1]) => StreamLayout.of(TokenShares.of(F.goal('p', spec)))
const TINY = { corrected: 1, redone: 2, repeated: 3, failed: 4 }

describe('StreamLayout', () => {
  test('the bands fill the whole height from the top, without a gap', () => {
    for (const spec of [{ reached: 58, unproven: 13, wasted: { corrected: 12, redone: 9, failed: 8 } }, { reached: 1 }, { wasted: { dropped: 1_000_000, ...TINY } }]) {
      const bands = [...plan(spec).bands].sort((a, b) => a.y - b.y)
      let y = 0
      for (const b of bands) {
        expect(b.y).toBeCloseTo(y, 6)
        y += b.h
      }
      expect(y).toBeCloseTo(StreamLayout.HEIGHT, 6)
    }
  })

  test('reached and unproven run to the end; the largest waste is lowest and leaves first', () => {
    const { bands } = plan({ reached: 50, unproven: 10, wasted: { failed: 5, corrected: 20, redone: 15 } })
    expect(bands.map((b) => b.use)).toEqual(['reached', 'unproven', 'corrected', 'redone', 'failed'])
    expect(bands.slice(0, 2).every((b) => b.turn === StreamLayout.WIDTH)).toBe(true)
    const [first, second, third] = bands.slice(2)
    expect(first!.turn).toBeLessThan(second!.turn)
    expect(second!.turn).toBeLessThan(third!.turn)
    expect(first!.y).toBeGreaterThan(second!.y)
  })

  test('one huge band and several tiny ones: tiny ones stay visible and no two come out over each other', () => {
    for (const spec of [{ reached: 10, wasted: { dropped: 1_000_000, ...TINY } }, { reached: 1_000_000, wasted: { ...TINY, dropped: 5 } }, { wasted: { dropped: 50, corrected: 50 } }]) {
      const { bands, columns, columnsAt } = plan(spec)
      expect(Math.min(...bands.map((b) => b.h))).toBeGreaterThanOrEqual(StreamLayout.MIN_BAND)
      const out = bands.filter((b) => b.turn < StreamLayout.WIDTH)
      out.forEach((b, i) => {
        const next = out[i + 1]
        if (next) expect(b.out + b.outW).toBeLessThanOrEqual(next.turn + 40)
        expect(b.out + b.outW).toBeLessThanOrEqual(StreamLayout.WIDTH)
        expect(b.outW).toBeGreaterThan(0)
      })
      expect(columnsAt + columns.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(StreamLayout.WIDTH + 1e-6)
    }
  })

  test('every path is made of plain numbers', () => {
    for (const b of plan({ reached: 1, wasted: { ...TINY, dropped: 1e8 } }).bands) expect(StreamLayout.path(b)).toMatch(/^[MLCZ\d., ]+$/)
  })
})
