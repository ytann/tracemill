/** Whole minutes for each part that add up to the rounded total, so a scene of parts and a scene of the total show one number. A part under a minute still gets 1. */
export class MinuteDots {
  static of(ms: number[]): number[] {
    const exact = ms.map((x) => x / 60_000)
    const dots = exact.map((x) => Math.max(1, Math.floor(x)))
    let left = Math.round(exact.reduce((s, x) => s + x, 0)) - dots.reduce((s, x) => s + x, 0)
    const order = exact.map((x, i) => ({ i, rest: x < 1 ? 0 : x % 1 })).sort((a, b) => b.rest - a.rest)
    for (const { i } of order) {
      if (left <= 0) break
      dots[i]!++
      left--
    }
    return dots
  }
}
