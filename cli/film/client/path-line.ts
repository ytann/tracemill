import type { PathRow } from '../film-story'
import { Ease } from './ease'
import { Mix } from './mix'
import { DotScale } from './dot-scale'

export interface RowPlace { y: number; depth: number; base: number; swing: number }
interface Point { x: number; y: number }

/** One row: a line of work, the detour that leaves it, and the measured context below. */
export class PathLine {
  static readonly LEFT = 72
  static readonly RIGHT = 1008
  readonly from: number
  readonly to: number
  readonly x0: number
  readonly x1: number
  readonly y: number
  readonly left: number[] = []
  readonly right: number[] = []
  readonly length: number
  readonly t0: number
  readonly t1: number
  readonly t2: number
  readonly t3: number
  readonly tickX: number
  loop: Point[] = []
  private readonly table: [number, Point][] = []

  constructor(readonly row: PathRow, readonly place: RowPlace, times: readonly [number, number, number, number], private readonly top: number) {
    ;[this.t0, this.t1, this.t2, this.t3] = times
    this.y = place.y
    this.from = Ease.clamp(Number.isFinite(row.from) ? row.from : 0)
    this.to = Math.max(this.from, Ease.clamp(Number.isFinite(row.to) ? row.to : 1))
    // the line always shows some work before and after, and room for the note beside an instruction
    const width = PathLine.RIGHT - PathLine.LEFT
    const last = row.marker?.when === 'after' ? 0.72 : 0.94
    const a = Math.max(0.1, Math.min(last - 0.12, this.from))
    const b = Math.max(a + 0.12, Math.min(last, this.to))
    this.x0 = PathLine.LEFT + width * a
    this.x1 = PathLine.LEFT + width * b
    this.tickX = row.marker?.when === 'after' ? this.x1 + 50 : this.x0 - 36
    for (let x = PathLine.LEFT; x < this.x0 - 10; x += 24) this.left.push(x)
    for (let x = this.x1 + 24; x <= PathLine.RIGHT; x += 24) this.right.push(x)
    let long = 0
    let before = this.curve(0)
    for (let i = 0; i <= 600; i++) {
      const p = this.curve(i / 600)
      long += Math.hypot(p.x - before.x, p.y - before.y)
      this.table.push([long, p])
      before = p
    }
    this.length = long
  }

  /** the most dots the detour holds without them running into each other */
  get room(): number {
    return Math.max(1, Math.floor(this.length / 12.2) + 1)
  }

  fill(step: number): void {
    const n = DotScale.dots(this.row.minutes, step)
    this.loop = Array.from({ length: n }, (_, i) => this.along(n > 1 ? i / (n - 1) : 0))
  }

  /** its dots are too far apart to read as one line, as in a detour of a minute or two */
  get sparse(): boolean {
    return this.length / Math.max(1, this.loop.length - 1) > 40
  }

  /** the way from leaving the line up to where the head is at scene second t */
  trail(t: number): Point[] {
    const k = Ease.span(t, this.t1, this.t2)
    return Array.from({ length: 41 }, (_, i) => this.along(k * i / 40))
  }

  /** a share of the line as a place on it */
  x(share: number): number {
    if (share <= this.from) return Mix.num(PathLine.LEFT, this.x0, this.from ? share / this.from : 1)
    if (share <= this.to) return Mix.num(this.x0, this.x1, (share - this.from) / (this.to - this.from))
    return Mix.num(this.x1, PathLine.RIGHT, (share - this.to) / (1 - this.to))
  }

  share(x: number): number {
    if (x <= this.x0) return Ease.span(x, PathLine.LEFT, this.x0) * this.from
    if (x <= this.x1) return Mix.num(this.from, this.to, Ease.span(x, this.x0, this.x1))
    return Mix.num(this.to, 1, Ease.span(x, this.x1, PathLine.RIGHT))
  }

  head(t: number): Point & { off: boolean } {
    if (t <= this.t1) return { x: Mix.num(PathLine.LEFT, this.x0, Ease.span(t, this.t0, this.t1)), y: this.y, off: false }
    if (t <= this.t2) return { ...this.along(Ease.span(t, this.t1, this.t2)), off: true }
    return { x: Mix.num(this.x1, PathLine.RIGHT, Ease.span(t, this.t2, this.t3)), y: this.y, off: false }
  }

  leftAt(x: number): number {
    return Mix.num(this.t0, this.t1, (x - PathLine.LEFT) / (this.x0 - PathLine.LEFT))
  }

  loopAt(i: number): number {
    return Mix.num(this.t1, this.t2, this.loop.length > 1 ? i / (this.loop.length - 1) : 0)
  }

  rightAt(x: number): number {
    return Mix.num(this.t2, this.t3, (x - this.x1) / (PathLine.RIGHT - this.x1))
  }

  get measured(): boolean {
    return this.row.context.length > 1
  }

  /** height of the context line at a share of the row */
  contextY(share: number): number {
    const c = this.row.context
    const at = Ease.clamp(share) * (c.length - 1)
    const i = Math.min(c.length - 2, Math.floor(at))
    return this.place.base - Mix.num(c[i]!, c[i + 1]!, at - i) / this.top * this.place.swing
  }

  /** where the context falls most while off the line; null when it never falls by a tenth of the highest value */
  drop(): { x: number; y: number; at: number } | null {
    if (!this.measured) return null
    const c = this.row.context
    const n = c.length - 1
    let worst = -1
    for (let i = Math.ceil(this.from * n - 1e-6); i < Math.floor(this.to * n + 1e-6); i++) {
      if (worst < 0 || c[i + 1]! - c[i]! < c[worst + 1]! - c[worst]!) worst = i
    }
    if (worst < 0 || c[worst]! - c[worst + 1]! < this.top * 0.1) return null
    const x = this.x((worst + 1) / n)
    let t = this.t1
    while (t < this.t2 && this.head(t).x < x) t += 0.01
    return { x, y: this.contextY(worst / n), at: t }
  }

  private curve(u: number): Point {
    const angle = Math.PI * (1 - u)
    return { x: (this.x0 + this.x1) / 2 + (this.x1 - this.x0) / 2 * Math.cos(angle), y: this.y + this.place.depth * Math.sin(angle) }
  }

  private along(k: number): Point {
    const far = k * this.length
    return (this.table.find((p) => p[0] >= far) ?? this.table[600]!)[1]
  }
}
