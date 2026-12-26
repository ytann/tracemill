import { Ease } from './ease'
import type { Mark } from './mark'
import { Mix } from './mix'
import type { Pen } from './pen'

/**
 * Carries the dots of one picture into the next. Dot i goes to place i; when the pictures differ in size, spare dots
 * land under others and missing ones grow out of dots that arrived, so nothing blinks in or out.
 */
export class Flow {
  static readonly LONGEST = 1.7

  constructor(private readonly a: Mark[], private readonly b: Mark[], private readonly bend: number) {}

  /** t: seconds since the move began */
  draw(pen: Pen, t: number): void {
    const { a, b } = this
    if (!a.length) return this.arrive(pen, t)
    for (let i = Math.max(a.length, b.length) - 1; i >= 0; i--) {
      const p = i < a.length ? this.travel(i, t) : this.grow(i, t)
      if (p) pen.dot(p.x, p.y, p.r, p.c, p.alpha)
    }
  }

  /** where every dot of the new picture is, for the scene that follows */
  static settled(pen: Pen, marks: Mark[]): void {
    for (let i = marks.length - 1; i >= 0; i--) pen.dot(marks[i]!.x, marks[i]!.y, marks[i]!.r, marks[i]!.c)
  }

  /** from A to B on a curved path, changing size and colour on the way */
  static move(A: Mark, B: Mark, k: number, i: number, bend: number): Mark {
    const e = Ease.inOut(k)
    const dx = B.x - A.x
    const dy = B.y - A.y
    const s = Math.sin(Math.PI * e) * bend * (Mix.rnd(i) > 0.5 ? 1 : 0.55)
    return { x: A.x + dx * e - dy * s, y: A.y + dy * e + dx * s, r: Mix.num(A.r, B.r, e), c: Mix.color(A.c, B.c, Ease.span(e, 0.25, 0.75)) }
  }

  /** everything runs together into one dot at `to`, `home` going 0 to 1 */
  static fold(pen: Pen, marks: Mark[], to: Mark, home: number): void {
    for (let i = marks.length - 1; i >= 0; i--) {
      const p = marks[i]!
      const late = (p.wave ?? 0) * 0.35
      const e = Ease.inOut(Ease.span(home, late, late + 0.65))
      const s = Math.sin(Math.PI * e) * 0.55
      const dx = to.x - p.x
      const dy = to.y - p.y
      pen.dot(p.x + dx * e - dy * s, p.y + dy * e + dx * s, Mix.num(p.r, 3.5, e), Mix.color(p.c, to.c, e))
    }
    const e = Ease.out(Ease.span(home, 0.45, 1))
    if (e > 0) pen.dot(to.x, to.y, to.r * Mix.num(0.2, 1, e), to.c, e)
  }

  private travel(i: number, t: number): (Mark & { alpha: number }) | null {
    const from = this.a[i]!
    const late = Mix.rnd(i) * 0.55
    if (!this.b.length) {
      const k = Ease.inOut(Ease.span(t, late, late + 0.6))
      return { ...from, r: from.r * (1 - k), alpha: 1 - k }
    }
    const spare = i >= this.b.length
    const target = this.b[i % this.b.length]!
    // a spare dot ends smaller than the dot that hides it
    return { ...Flow.move(from, spare ? { ...target, r: target.r * 0.7 } : target, Ease.span(t, late, late + 1.15), i, this.bend), alpha: 1 }
  }

  private grow(i: number, t: number): (Mark & { alpha: number }) | null {
    const to = this.b[i]!
    if (to.wave !== undefined) return Flow.pop(to, Ease.out(Ease.span(Ease.span(t, 0.5, 2), to.wave * 0.7, to.wave * 0.7 + 0.3)))
    const many = this.b.length - this.a.length
    const late = 0.9 + (i - this.a.length) / Math.max(1, many) * 0.6
    const k = Ease.span(t, late, late + 0.9)
    if (k <= 0) return null
    const root = this.b[to.from ?? i % this.a.length]!
    return { ...Flow.move({ ...root, r: root.r * 0.66 }, to, k, i, 0.12), alpha: Ease.span(k, 0, 0.25) }
  }

  private arrive(pen: Pen, t: number): void {
    this.b.forEach((m, i) => {
      const late = i / this.b.length * 0.8
      const p = Flow.pop(m, Ease.out(Ease.span(t, late, late + 0.4)))
      if (p) pen.dot(p.x, p.y, p.r, p.c, p.alpha)
    })
  }

  private static pop(m: Mark, e: number): (Mark & { alpha: number }) | null {
    return e <= 0 ? null : { ...m, x: Mix.num(540, m.x, Mix.num(0.93, 1, e)), y: Mix.num(620, m.y, Mix.num(0.93, 1, e)), alpha: e }
  }
}
