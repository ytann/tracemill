import type { CountScene } from '../film-story'
import { DotScale } from './dot-scale'
import { Ease } from './ease'
import { Hold } from './hold'
import type { Mark } from './mark'
import { Mix } from './mix'
import type { Palette } from './palette'
import type { Pen } from './pen'
import type { ScenePart } from './scene-part'
import { UnitLine } from './unit-line'

/** One circle per case: those with a known size are filled with their dots, the others stay hollow. */
export class CountPart implements ScenePart {
  private static readonly MOST = 144
  readonly length: number
  readonly full: number
  readonly hold: Hold
  readonly marks: Mark[]
  readonly bend = 0.22
  readonly step: number
  /** one for each case shown, in the order of the list, then the empty ones */
  readonly circles: { x: number; y: number; r: number; size: number }[]
  /** cases that did not fit */
  readonly hidden: number
  readonly unit: string
  private readonly said: { value: string; sub: string }

  /** minutes: the sizes are minutes, as in a film that also has a path */
  constructor(private readonly scene: CountScene, private readonly colors: Palette, minutes: boolean) {
    const total = Math.max(scene.total, scene.sizes.length)
    const shown = Math.min(total, CountPart.MOST)
    const all = scene.sizes.map((n) => (Number.isFinite(n) && n > 0 ? n : 0))
    // too many to draw: the largest stay, in their order
    const kept = new Set(all.map((_, i) => i).sort((a, b) => all[b]! - all[a]!).slice(0, shown))
    const sizes = all.filter((_, i) => kept.has(i))
    while (sizes.length < shown) sizes.push(0)
    this.hidden = total - shown
    const cols = Math.max(1, Math.ceil(Math.sqrt(shown)))
    const rows = Math.max(1, Math.ceil(shown / cols))
    const px = Math.min(300, 864 / cols)
    const py = Math.min(300, 900 / rows)
    const place = (i: number): { x: number; y: number } => ({
      x: 540 + (i % cols - (cols - 1) / 2) * px,
      y: 627 + (Math.floor(i / cols) - (rows - 1) / 2) * py,
    })
    const largest = Math.max(0, ...sizes)
    this.step = DotScale.step(largest, Math.max(1, Math.min(80, 1600 / Math.max(1, sizes.filter(Boolean).length))), { minutes })
    const room = Math.min(px, py) / 2 - 8
    const wide = 10.6 * Math.sqrt(DotScale.dots(largest, this.step)) + 5.6 + 8
    // a handful of cases may be drawn larger than life
    const small = Math.min(cols < 4 ? 2 : 1, room / wide)
    const least = Math.min(26, room * 0.6)
    this.circles = sizes.map((size, k) => {
      const dots = DotScale.dots(size, this.step)
      return { ...place(k), size: dots, r: dots ? Math.max(least, small * (10.6 * Math.sqrt(dots - 1) + 5.6 + 8)) : least }
    })
    this.marks = this.circles.flatMap((c) => Array.from({ length: c.size }, (_, n) => {
      const angle = n * 2.39996
      const r = 10.6 * small * Math.sqrt(n)
      return { x: c.x + r * Math.cos(angle), y: c.y + r * Math.sin(angle), r: 5.6 * small, c: colors.main }
    }))
    this.unit = CountPart.says(scene.unit ?? '1 circle = 1 case', this.step, largest > 0, minutes)
    const figure = scene.figure ?? { value: UnitLine.number(scene.total), sub: '' }
    this.said = { value: figure.value, sub: [figure.sub, this.hidden ? `${UnitLine.number(this.hidden)} not drawn` : ''].filter(Boolean).join(', ') }
    this.hold = new Hold(scene.hold, [this.said.value, this.said.sub])
    this.length = 1.7 + this.hold.seconds
    this.full = this.length - 0.4
  }

  draw(pen: Pen, t: number): void {
    const gone = 1 - Ease.span(t, this.length, this.length + 0.4)
    const each = Math.min(0.05, 0.6 / Math.max(1, this.circles.length))
    this.circles.forEach((c, i) => {
      const e = Ease.out(Ease.span(t, 1.1 + i * each, 1.6 + i * each))
      pen.circle(c.x, c.y, c.r * Mix.num(0.77, 1, e), this.colors.neutral, e * gone, Math.max(2, Math.min(4, c.r * 0.15)))
    })
    pen.heading(t, 0.5, this.length + 0.2, this.scene.heading, this.unit)
    pen.figure(t, 1.2, this.length + 0.2, this.said.value, this.said.sub)
  }

  /** the unit line, with what one dot is added when it only speaks of circles */
  private static says(unit: string, step: number, filled: boolean, minutes: boolean): string {
    if (!filled) return unit
    const at = unit.search(/1 (?:\p{L}+ )?dot = /u)
    if (at >= 0) return unit.slice(0, at) + UnitLine.write(unit.slice(at), step, minutes ? 'minutes' : '')
    if (/\bdots?\b/i.test(unit) && step === 1) return unit
    if (minutes) return `${unit}, 1 dot = ${UnitLine.amount(step, 'minutes')}`
    return step === 1 ? `${unit}, dots = its size` : `${unit}, 1 dot = ${UnitLine.number(step)} of its size`
  }
}
