import type { PathScene, SceneText } from '../film-story'
import { DotScale } from './dot-scale'
import { Ease } from './ease'
import { Hold } from './hold'
import type { Mark } from './mark'
import { Mix } from './mix'
import { OpeningBeats } from './opening-beats'
import { PathLayout } from './path-layout'
import { PathLine } from './path-line'
import type { Palette } from './palette'
import { Pen } from './pen'
import type { ScenePart } from './scene-part'
import { UnitLine } from './unit-line'

/** The path scene: row one told slowly from close by, then the camera draws back and the other rows follow. */
export class PathPart implements ScenePart {
  private static readonly EXIT = 1.4
  private static readonly HOLD = 1.7
  /** scene second at which the camera is back; words beside the rows wait for it, or they would slide in over the edge */
  private static readonly WIDE = 10.05
  readonly length: number
  readonly full: number
  readonly hold: Hold
  readonly marks: Mark[]
  readonly bend = 0.2
  readonly seed: Mark
  /** minutes per dot */
  readonly step: number
  readonly lines: PathLine[]
  readonly hidden: number
  private readonly beats: OpeningBeats
  private readonly fall: ReturnType<PathLine['drop']>
  /** scene second at which the last row is done */
  private readonly end: number

  constructor(private readonly scene: PathScene, private readonly colors: Palette, own = false) {
    const layout = new PathLayout(scene.rows, !!scene.figure)
    this.hidden = layout.hidden
    const top = Math.max(1, ...layout.rows.flatMap((r) => r.context)) / 0.954
    this.lines = layout.rows.map((row, i) => {
      const start = 9.2 + 1.5 * (i - 1)
      return new PathLine(row, layout.places[i]!, i ? [start, start + 0.6, start + 2.2, start + 3] : OpeningBeats.ROW, top)
    })
    const declared = UnitLine.declared(this.unitGiven())
    this.step = Math.max(1, ...this.lines.map((l) => DotScale.step(l.row.minutes, l.room, { minutes: true, declared })))
    this.lines.forEach((l) => l.fill(this.step))
    this.fall = this.lines[0]?.drop() ?? null
    this.beats = new OpeningBeats(scene, this.fall?.at ?? null, own)
    const last = this.lines[this.lines.length - 1]
    // its words arrive row by row and are read on the way, so it keeps the pacing of the film it was made after
    this.hold = new Hold(scene.hold ?? PathPart.HOLD, [])
    this.end = Math.max(12.2, last ? last.t3 + this.hold.seconds : 0)
    this.length = this.lines.length ? this.beats.warp.filmAt(this.end) : 3
    this.full = this.length - 0.4
    this.seed = { x: Pen.WIDTH / 2, y: Pen.HEIGHT / 2 - 150, r: 30, c: colors.good }
    // with no rows the one dot at the start is the whole picture
    this.marks = !this.lines.length ? [this.seed] : this.lines.flatMap((l) => l.loop.map((p, i) => ({ x: p.x, y: p.y, r: i ? 6.6 : 12, c: colors.main })))
  }

  draw(pen: Pen, T: number): void {
    if (T > this.length + PathPart.EXIT) return
    if (!this.lines.length) {
      if (T <= this.length) pen.dot(this.seed.x, this.seed.y, this.seed.r, this.seed.c)
      pen.heading(T, 0.2, this.length, this.scene.heading)
      if (this.scene.figure) pen.figure(T, 0.6, this.length, this.scene.figure.value, this.scene.figure.sub)
      return
    }
    const t = this.beats.warp.at(T)
    const out = Ease.span(T, this.length, this.length + PathPart.EXIT)
    const cam = this.camera(T, t)
    pen.look(cam.x, cam.y, cam.zoom)
    this.lines.forEach((line, k) => {
      if (k === 0 || t >= line.t0) this.row(pen, line, k, t, out)
    })
    this.emphasis(pen, T, out)
    pen.flat()
    this.words(pen, T, t, out)
  }

  /** the unit line of this scene, or of the beat in which the first red dots appear */
  private unitGiven(): string | undefined {
    return this.scene.unit ?? this.scene.opening?.leave?.unit
  }

  private camera(T: number, t: number): { x: number; y: number; zoom: number } {
    const line = this.lines[0]!
    let x = 0
    let y = 0
    const spot = (i: number): ReturnType<PathLine['head']> => line.head(Math.max(line.t0, Math.min(line.t3 - 0.1, t + i * 0.07)))
    for (let i = -8; i <= 8; i++) {
      x += spot(i).x / 17
      y += spot(i).y / 17
    }
    // the highest the head and the lowest the context line stand just before and after, evened out: a steep detour or a
    // sudden fall must not outrun the camera
    const around = Array.from({ length: 33 }, (_, i) => spot(i - 16))
    const even = (values: number[], pick: (...v: number[]) => number): number => Array.from({ length: 17 }, (_, i) => pick(...values.slice(i, i + 17)) / 17).reduce((a, b) => a + b)
    const high = even(around.map((h) => h.y), Math.min)
    const low = even(around.map((h) => (line.measured ? line.contextY(line.share(h.x)) : h.y)), Math.max)
    const { marker, leave, drop } = this.beats
    const push = Math.max(
      marker ? Ease.bump(T, marker.from, marker.from + 3.3, 0.9) : 0,
      Ease.bump(T, leave.from - 0.1, leave.from + 2.5, 0.9),
      drop ? Ease.bump(T, drop.from - 0.4, drop.from + 2.2, 0.9) : 0,
    )
    const k = Ease.inOut(Ease.span(t, 7.9, 10.1))
    // both the head and the end of the context line stay in view: first the camera sinks, then it backs off
    const usual = 2.5 + 0.55 * push
    const near = Math.min(usual, 960 / Math.max(1, low + 12 - high))
    const sink = Math.max(60, low + 12 - y - 645 / near)
    const care = Ease.inOut(Ease.span(T, 1.2, 2.4))
    return { x: Mix.num(x, Pen.WIDTH / 2, k), y: Mix.num(y + Mix.num(60, sink, care), Pen.HEIGHT / 2, k), zoom: Mix.num(Mix.num(usual, near, care), 1, k) }
  }

  /** the picture clears from left to right */
  private static left(x: number, out: number): number {
    const late = (x - PathLine.LEFT) / 936 * 0.55
    return 1 - Ease.out(Ease.span(out, late, late + 0.45))
  }

  private row(pen: Pen, line: PathLine, k: number, t: number, out: number): void {
    const c = this.colors
    const left = (x: number): number => PathPart.left(x, out)
    const pop = (at: number): number => Ease.out(Ease.span(t, at, at + 0.28))
    line.left.forEach((x, i) => {
      const e = pop(line.leftAt(x))
      pen.dot(x, line.y, 8.5 * Mix.num(0.6, 1, e) * left(x), c.good, i || k ? e : 1)
    })
    for (let x = line.x0 + 14; x < line.x1; x += 24) {
      pen.dot(x, line.y, 6 * left(x), c.track, pop(Mix.num(line.t1, line.t2, (x - line.x0) / (line.x1 - line.x0))))
    }
    for (const x of line.right) {
      const e = pop(line.rightAt(x))
      pen.dot(x, line.y, 8.5 * Mix.num(0.6, 1, e) * left(x), c.good, e)
    }
    this.thread(pen, line, t, out)
    this.marker(pen, line, k, t, out)
    this.context(pen, line, k, t, out)
    if (out <= 0) {
      line.loop.forEach((p, i) => {
        const e = pop(line.loopAt(i))
        pen.dot(p.x, p.y, (i ? 6.6 : 12) * Mix.num(0.6, 1, e), c.main, e)
      })
    }
    this.names(pen, line, k, t, out)
    const live = 1 - Ease.span(t, line.t3, line.t3 + 0.35)
    if (live > 0 && t >= line.t0) {
      const h = line.head(t)
      const color = h.off ? c.main : c.good
      pen.dot(h.x, h.y, 20, color, 0.18 * live)
      pen.dot(h.x, h.y, 12, color, live)
    } else if (k === 0 && t < line.t0) pen.dot(PathLine.LEFT, line.y, 12, c.good)
  }

  /** few dots far apart: a thin curve joins them into one detour */
  private thread(pen: Pen, line: PathLine, t: number, out: number): void {
    const seen = 1 - Ease.span(out, 0, 0.25)
    if (!line.sparse || seen <= 0 || t <= line.t1) return
    const g = pen.g
    const [first, ...rest] = line.trail(t)
    g.globalAlpha = seen
    g.strokeStyle = this.colors.mainLight
    g.lineWidth = 4
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.beginPath()
    g.moveTo(first!.x, first!.y)
    for (const p of rest) g.lineTo(p.x, p.y)
    g.stroke()
    g.globalAlpha = 1
  }

  /** an instruction: a blue bar across the line. Row one's is drawn slowly by emphasis() when it comes first */
  private marker(pen: Pen, line: PathLine, k: number, t: number, out: number): void {
    const marker = line.row.marker
    if (!marker || (k === 0 && this.beats.marker)) return
    const after = marker.when === 'after'
    const at = after ? line.t2 + 0.35 : line.t1 - 0.2
    const q = Ease.out(Ease.span(t, at, at + 0.45)) * PathPart.left(line.tickX, out)
    if (q <= 0) return
    this.bar(pen, line.tickX, line.y - 24 - 30 * (1 - q), line.y + 26 - 30 * (1 - q), 5, q, 'butt')
    const said = q * Ease.out(Ease.span(t, PathPart.WIDE, PathPart.WIDE + 0.45))
    const two = line.place.depth > 110 ? 2 : 1
    if (after) pen.lines(marker.text, line.tickX - 2, line.y + 62, 30, this.colors.marker, said, two, 34, { weight: 500, align: 'left', room: PathLine.RIGHT - line.tickX + 2, smallest: 26 })
    else if (k) pen.text(marker.text, line.tickX + 2, line.y + 62, 30, this.colors.marker, said, { weight: 500, align: 'right', room: line.tickX - PathLine.LEFT, smallest: 26 })
  }

  private bar(pen: Pen, x: number, a: number, b: number, width: number, alpha: number, cap: CanvasLineCap): void {
    const g = pen.g
    g.globalAlpha = alpha
    g.strokeStyle = this.colors.marker
    g.lineWidth = width
    g.lineCap = cap
    g.beginPath()
    g.moveTo(x, a)
    g.lineTo(x, b)
    g.stroke()
    g.globalAlpha = 1
  }

  /** measured context size, red while off the line */
  private context(pen: Pen, line: PathLine, k: number, t: number, out: number): void {
    const gone = 1 - Ease.out(Ease.span(out, 0, 0.6))
    const wide = Ease.out(Ease.span(t, PathPart.WIDE, PathPart.WIDE + 0.45)) * (1 - Ease.out(Ease.span(out, 0, 0.4)))
    if (!line.measured) {
      const shown = k ? Ease.out(Ease.span(t, line.t2, line.t2 + 0.5)) * gone : wide
      // no row has it: the story is not about context, so it is not brought up
      if (this.lines.some((l) => l.measured)) {
        pen.text('Context not measured', PathLine.RIGHT, k ? line.place.base : line.y + line.place.depth + 36, k ? 26 : 30, this.colors.muted, shown, { weight: 500, align: 'right' })
      }
      return
    }
    const h = line.head(t)
    const now = line.share(h.x)
    const n = line.row.context.length - 1
    const g = pen.g
    g.lineWidth = 5
    g.lineJoin = 'round'
    g.lineCap = 'round'
    const piece = (a: number, b: number, color: string): void => {
      const to = Math.min(b, now)
      if (to <= a || gone <= 0) return
      g.globalAlpha = gone
      g.strokeStyle = color
      g.beginPath()
      g.moveTo(line.x(a), line.contextY(a))
      for (let i = Math.floor(a * n + 1e-6) + 1; i < to * n - 1e-6; i++) g.lineTo(line.x(i / n), line.contextY(i / n))
      g.lineTo(line.x(to), line.contextY(to))
      g.stroke()
      g.globalAlpha = 1
    }
    piece(0, line.from, this.colors.quiet)
    piece(line.from, line.to, this.colors.main)
    piece(line.to, 1, this.colors.quiet)
    if (k) return
    const near = Ease.out(Ease.span(t, 0.9, 1.3)) * (1 - Ease.span(t, 7.6, 8))
    pen.text('Context', h.x + 8, line.contextY(now) + 4, 14, this.colors.muted, near, { weight: 500, align: 'left', smallest: 14 })
    pen.text('Context', PathLine.RIGHT, line.place.base + 36, 30, this.colors.muted, wide, { weight: 500, align: 'right' })
  }

  private names(pen: Pen, line: PathLine, k: number, t: number, out: number): void {
    const gone = 1 - Ease.out(Ease.span(out, 0, 0.4))
    const from = Math.max(PathPart.WIDE, line.t0)
    const { label, caption } = line.row
    const y = line.y - 34
    const room = caption ? 260 : 936
    const style = { weight: 500, align: 'left', room, smallest: 26 } as const
    pen.text(label, PathLine.LEFT, y, 32, this.colors.muted, Ease.out(Ease.span(t, from, from + 0.5)) * gone, style)
    if (!caption) return
    const name = pen.fit.fit(label, 32, 500, room, 26)
    const start = PathLine.LEFT + (label ? pen.fit.width(name.text, name.size, 500) + 28 : 0)
    const words = pen.fit.fit(caption, 32, 500, PathLine.RIGHT - start, 26)
    const half = pen.fit.width(words.text, words.size, 500) / 2
    const x = Math.max(start + half, Math.min(PathLine.RIGHT - half, (line.x0 + line.x1) / 2))
    const at = Math.max(PathPart.WIDE + 0.15, line.t2 - 0.5)
    const e = Ease.out(Ease.span(t, at, at + 0.5))
    pen.text(words.text, x, y + 8 * (1 - e), words.size, this.colors.main, e * gone, { weight: 500, room: 940, smallest: words.size })
  }

  /** rings, and the slowly drawn bar, that mark each first event */
  private emphasis(pen: Pen, T: number, out: number): void {
    const line = this.lines[0]!
    const c = this.colors
    const { marker, leave, drop } = this.beats
    for (const a of [0.35, 1.35]) pen.ring(PathLine.LEFT, line.y, 12, 46, c.good, Ease.span(T, a, a + 1.3))
    if (marker) {
      const at = marker.from
      const q = Ease.inOut(Ease.span(T, at + 0.2, at + 1.4))
      const small = Ease.inOut(Ease.span(T, at + 3, at + 4))
      const top = Mix.num(line.y - 72, line.y - 24, small)
      const bottom = Mix.num(line.y + 72, line.y + 26, small)
      const glow = Ease.bump(T, at + 0.3, at + 3.7)
      const stay = PathPart.left(line.tickX, out)
      for (const [w, a] of [[22, 0.1 * glow], [12, 0.16 * glow], [Mix.num(6.5, 5, small), 1]] as const) {
        if (q > 0 && a * stay > 0) this.bar(pen, line.tickX, top, Mix.num(top, bottom, q), w, a * stay, 'round')
      }
      pen.ring(line.tickX, line.y, 10, 64, c.marker, Ease.span(T, at + 1.3, at + 2.6))
    }
    for (const a of [0.05, 0.65]) pen.ring(line.x0, line.y, 14, 80, c.main, Ease.span(T, leave.from + a, leave.from + a + 1.4), 5)
    if (drop && this.fall) {
      for (const a of [0.3, 0.9]) pen.ring(this.fall.x, this.fall.y + 18, 8, 66, c.main, Ease.span(T, drop.from + a, drop.from + a + 1.3), 5)
    }
  }

  private words(pen: Pen, T: number, t: number, out: number): void {
    const c = this.colors
    const veil = 1 - Ease.inOut(Ease.span(t, 7.9, 9.4))
    if (veil > 0) {
      const f = pen.g.createLinearGradient(0, 0, 0, 270)
      f.addColorStop(0, c.page)
      f.addColorStop(0.74, c.page)
      f.addColorStop(1, `${c.page}00`)
      pen.g.globalAlpha = veil
      pen.g.fillStyle = f
      pen.g.fillRect(0, 0, Pen.WIDTH, 270)
      pen.g.globalAlpha = 1
    }
    const { start, marker, leave, away, drop, back } = this.beats
    const say = (clock: number, a: number, b: number, text: SceneText | undefined, color: string): void => {
      if (text) pen.heading(clock, a, b, text.heading, this.unit(text.unit), color)
    }
    if (start) say(T, start.from, start.to, start.text, c.good)
    if (marker) say(T, marker.from, marker.to, marker.text, c.marker)
    say(T, leave.from, leave.to, leave.text, c.main)
    if (away) say(T, away.from, away.to, away.text, c.main)
    if (drop) say(T, drop.from, drop.to, drop.text, c.main)
    say(t, 8.55, 10, back, c.good)
    pen.heading(T, this.beats.warp.filmAt(10.1), this.length + 0.1, this.scene.heading, UnitLine.write(this.scene.unit, this.step, 'minutes'))
    if (this.hidden) {
      const e = Ease.out(Ease.span(t, 10.3, 10.8)) * (1 - Ease.out(Ease.span(out, 0, 0.4)))
      pen.text(`${this.hidden} more not drawn`, PathLine.LEFT, this.scene.figure ? 1140 : 1300, 30, c.muted, e, { weight: 500, align: 'left' })
    }
    const figure = this.scene.figure
    if (figure) {
      pen.figure(T, this.beats.warp.filmAt(10.4), this.length + 0.1, figure.value, figure.sub)
    }
  }

  /** a beat may name the dot's worth too; it must agree with the scale in use */
  private unit(given: string | undefined): string {
    return given && this.step > 1 && UnitLine.declared(given) !== undefined ? UnitLine.write(given, this.step, 'minutes') : given ?? ''
  }
}
