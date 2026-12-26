export type Knot = [film: number, scene: number]

/** Slow motion without jerks. Knots are [film seconds, scene seconds]; after the last knot both run at the same speed. */
export class Warp {
  private readonly slopes: number[]

  constructor(private readonly knots: Knot[]) {
    const n = knots.length
    const s: number[] = []
    for (let i = 0; i < n - 1; i++) s.push((knots[i + 1]![1] - knots[i]![1]) / (knots[i + 1]![0] - knots[i]![0]))
    this.slopes = knots.map((_, i) => {
      if (i === 0) return s[0] ?? 1
      if (i === n - 1) return 1
      const a = s[i - 1]!
      const b = s[i]!
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
    })
  }

  at(film: number): number {
    const k = this.knots
    const last = k[k.length - 1]!
    if (film >= last[0]) return last[1] + film - last[0]
    if (film <= k[0]![0]) return k[0]![1]
    let i = 0
    while (film > k[i + 1]![0]) i++
    const h = k[i + 1]![0] - k[i]![0]
    const u = (film - k[i]![0]) / h
    const v = u * u
    const w = v * u
    return (2 * w - 3 * v + 1) * k[i]![1] + (w - 2 * v + u) * h * this.slopes[i]!
      + (3 * v - 2 * w) * k[i + 1]![1] + (w - v) * h * this.slopes[i + 1]!
  }

  /** the film second at which the scene clock reads `scene` */
  filmAt(scene: number): number {
    const last = this.knots[this.knots.length - 1]!
    if (scene >= last[1]) return last[0] + scene - last[1]
    let lo = this.knots[0]![0]
    let hi = last[0]
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2
      if (this.at(m) < scene) lo = m
      else hi = m
    }
    return hi
  }
}
