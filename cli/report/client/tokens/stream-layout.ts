import type { TokenShares } from './token-shares'
import type { BandUse } from './band-use'

export interface StreamBand {
  use: BandUse
  /** the band's place in the stream, from the top */
  y: number
  h: number
  /** where it leaves the stream; the full width for a band that runs to the end */
  turn: number
  /** where it comes out below: its left edge and width; 0 for a band that runs to the end */
  out: number
  outW: number
}

export interface StreamPlan {
  /** reached, unproven, then the reasons, largest first */
  bands: StreamBand[]
  /** the width of each reason's label column, in units, from the left edge of the first one */
  columns: number[]
  columnsAt: number
}

/** Places the bands of the stream. x runs over 1000 units, stretched to the page; y runs over HEIGHT for all output, px on a tall window and fewer on a low one. */
export class StreamLayout {
  static readonly WIDTH = 1000
  static readonly HEIGHT = 250
  /** how far below the stream a wasted band comes out */
  static readonly DROP = 40
  /** still 2 px where a low window halves the stream */
  static readonly MIN_BAND = 4
  private static readonly FIRST_OUT = 150
  private static readonly TURN = 40
  private static readonly COLUMN = 210
  private static readonly GAP = 16

  static of(shares: TokenShares): StreamPlan {
    const S = StreamLayout
    const wasted = shares.wasted
    // top to bottom: what runs on, then the reasons with the largest at the bottom, so that it leaves first
    const order = [shares.reached, shares.unproven].filter((s) => s.tokens > 0).concat([...wasted].reverse())
    const heights = S.heights(order.map((s) => s.share))
    const top = new Map<BandUse, { y: number; h: number }>()
    let y = 0
    order.forEach((s, i) => {
      top.set(s.use, { y, h: heights[i]! })
      y += heights[i]!
    })
    const columns = S.columns(wasted.map((s) => top.get(s.use)!.h))
    let out = S.FIRST_OUT
    const peeled = wasted.map((s, i): StreamBand => {
      const at = top.get(s.use)!
      const band = { use: s.use, ...at, turn: out - S.TURN, out, outW: Math.min(at.h, columns[i]! - S.GAP) }
      out += columns[i]!
      return band
    })
    const straight = order.slice(0, order.length - wasted.length)
      .map((s): StreamBand => ({ use: s.use, ...top.get(s.use)!, turn: S.WIDTH, out: 0, outW: 0 }))
    return { bands: [...straight, ...peeled], columns, columnsAt: S.FIRST_OUT }
  }

  /** heights that add up to HEIGHT; a tiny band keeps MIN_BAND, taken from the largest */
  private static heights(shares: number[]): number[] {
    const out = shares.map((s) => Math.max(StreamLayout.MIN_BAND, s * StreamLayout.HEIGHT))
    if (out.length === 0) return out
    out[out.indexOf(Math.max(...out))]! += StreamLayout.HEIGHT - out.reduce((a, b) => a + b, 0)
    return out
  }

  /** one label column for each reason; only the first can be too thick for an even share */
  private static columns(heights: number[]): number[] {
    const S = StreamLayout
    const n = heights.length
    if (n === 0) return []
    const room = S.WIDTH - S.FIRST_OUT
    const even = Math.min(S.COLUMN, room / n)
    const first = Math.max(even, Math.min(room, heights[0]! + S.GAP))
    const rest = n > 1 ? Math.min(S.COLUMN, (room - first) / (n - 1)) : 0
    return heights.map((_, i) => (i === 0 ? first : rest))
  }

  static path(b: StreamBand): string {
    const S = StreamLayout
    const f = (v: number): string => v.toFixed(2)
    // a hair of page colour between two bands that are thick enough to spare it
    const inset = b.h > 6 ? 0.75 : 0
    const y0 = b.y + inset
    const y1 = b.y + b.h - inset
    if (b.turn >= S.WIDTH) return `M0,${f(y0)} L${S.WIDTH},${f(y0)} L${S.WIDTH},${f(y1)} L0,${f(y1)} Z`
    const end = S.HEIGHT + S.DROP
    const right = b.out + b.outW
    const k = 0.6
    const outer = `C${f(b.turn + (right - b.turn) * k)},${f(y0)} ${f(right)},${f(y0 + (end - y0) * (1 - k))} ${f(right)},${f(end)}`
    const inner = `C${f(b.out)},${f(y1 + (end - y1) * (1 - k))} ${f(b.turn + (b.out - b.turn) * k)},${f(y1)} ${f(b.turn)},${f(y1)}`
    return `M0,${f(y0)} L${f(b.turn)},${f(y0)} ${outer} L${f(b.out)},${f(end)} ${inner} L0,${f(y1)} Z`
  }
}
