/** Timing curves. Everything is a pure function of its input. */
export class Ease {
  /** things arriving */
  static readonly out = Ease.bezier(0.23, 1, 0.32, 1)
  /** things travelling */
  static readonly inOut = Ease.bezier(0.77, 0, 0.175, 1)

  static clamp(x: number): number {
    return Math.max(0, Math.min(1, x))
  }

  /** how far t is between a and b, 0 to 1 */
  static span(t: number, a: number, b: number): number {
    return b <= a ? (t >= b ? 1 : 0) : Ease.clamp((t - a) / (b - a))
  }

  /** 0 to 1 and back to 0 over a..b, for a push-in or a highlight */
  static bump(t: number, a: number, b: number, edge = 0.7): number {
    return Ease.inOut(Ease.span(t, a, a + edge)) * (1 - Ease.inOut(Ease.span(t, b - edge, b)))
  }

  /** in fast, out faster: how visible something is that lives from a to b */
  static show(t: number, a: number, b: number, fade = 0.45): number {
    return Math.min(Ease.out(Ease.span(t, a, a + fade)), 1 - Ease.span(t, b - fade * 0.6, b))
  }

  private static bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
    const f = (a: number, b: number, s: number): number => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
    return (x) => {
      if (x <= 0) return 0
      if (x >= 1) return 1
      let lo = 0
      let hi = 1
      for (let i = 0; i < 22; i++) {
        const m = (lo + hi) / 2
        if (f(x1, x2, m) < x) lo = m
        else hi = m
      }
      return f(y1, y2, (lo + hi) / 2)
    }
  }
}
