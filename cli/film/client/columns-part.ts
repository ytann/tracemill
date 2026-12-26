import type { ColumnsScene } from '../film-story'
import { AmountRange } from './amount-range'
import { DotScale } from './dot-scale'
import { Ease } from './ease'
import { Hold } from './hold'
import type { Mark } from './mark'
import type { Palette } from './palette'
import type { Pen } from './pen'
import type { ScenePart } from './scene-part'
import { UnitLine } from './unit-line'

/** Amounts side by side as stacks of dots: solid up to the low figure, light up to the high one. */
export class ColumnsPart implements ScenePart {
  private static readonly MOST = 7
  /** up to this many dots in the highest column, dots grow to fill the space */
  private static readonly FEW = 40
  readonly length: number
  readonly full: number
  readonly hold: Hold
  readonly marks: Mark[]
  readonly bend = 0.25
  readonly step: number
  readonly hidden: number
  readonly columns: { x: number; label: string; text: string }[]
  private readonly wide: number
  private readonly base: number

  /** before: how many dots the scene before leaves; they are spread so every column has some to grow from */
  constructor(private readonly scene: ColumnsScene, private readonly colors: Palette, before: number) {
    const shown = scene.columns.slice(0, ColumnsPart.MOST)
    this.hidden = scene.columns.length - shown.length
    const n = Math.max(1, shown.length)
    this.wide = Math.min(340, 1000 / n)
    this.base = scene.figure ? 940 : 1040
    let across = Math.max(3, Math.min(8, Math.floor((this.wide - 34) / 22)))
    let pitch = Math.min(30, (this.wide - 34) / across)
    const ranges = shown.map((c) => new AmountRange(c.amount))
    const high = Math.floor((this.base - 225) / pitch) + 1
    this.step = DotScale.step(Math.max(0, ...ranges.map((r) => r.high)), across * high, {
      minutes: /min/.test(scene.unit ?? '') || /^min/.test(scene.noun ?? ''), declared: UnitLine.declared(scene.unit),
    })
    const most = Math.max(0, ...ranges.map((r) => DotScale.dots(r.high, this.step)))
    if (most && most <= ColumnsPart.FEW) ({ across, pitch } = ColumnsPart.large(most, this.wide - 34, this.base - 225))
    // large dots stand higher, clear of the amounts below them
    const foot = this.base - Math.max(0, pitch * 0.4 - 12)
    this.columns = shown.map((c, i) => ({ x: 540 + (i - (n - 1) / 2) * this.wide, label: c.label, text: c.text }))
    const stacks = ranges.map((range, c) => {
      const solid = DotScale.dots(range.low, this.step)
      const tone = shown[c]!.tone
      return Array.from({ length: DotScale.dots(range.high, this.step) }, (_, i): Mark => ({
        x: this.columns[c]!.x + (i % across - (across - 1) / 2) * pitch,
        y: foot - Math.floor(i / across) * pitch,
        r: pitch * 0.4,
        c: i < solid ? tone ? colors.tone(tone) : colors.main : tone ? colors.light(tone) : colors.mainLight,
      }))
    })
    this.marks = ColumnsPart.order(stacks, before)
    const more = this.hidden ? `${this.hidden} more not drawn` : ''
    this.hold = new Hold(scene.hold, [...this.columns.flatMap((c) => [c.text, c.label]), scene.figure?.value, scene.figure?.sub, more], Math.max(0, n - 5) * 0.15)
    this.length = 2.4 + this.hold.seconds
    this.full = this.length - 0.4
  }

  draw(pen: Pen, t: number): void {
    pen.heading(t, 0.5, this.length + 0.2, this.scene.heading, this.unit())
    const k = Ease.show(t, 1.2, this.length + 0.2)
    const room = this.wide - 16
    const figureBelow = !!this.scene.figure
    this.columns.forEach((c, i) => {
      const e = Math.min(k, Ease.out(Ease.span(t, 1.2 + i * 0.15, 1.7 + i * 0.15)))
      pen.text(c.text, c.x, this.base + 92, 58, this.colors.ink, e, { weight: 400, room, smallest: 22 })
      pen.lines(c.label, c.x, this.base + 140, this.wide < 200 ? 28 : 32, this.colors.muted, e, figureBelow ? 2 : 3, 33, { weight: 500, room, smallest: 24 })
    })
    if (!this.columns.length) pen.text('Nothing measured here', 540, 620, 34, this.colors.muted, k, { weight: 500 })
    const figure = this.scene.figure
    const more = this.hidden ? `${this.hidden} more not drawn` : ''
    if (figure) pen.figure(t, 1.2, this.length + 0.2, figure.value, [figure.sub, more].filter(Boolean).join(', '))
    else pen.text(more, 540, 1282, 30, this.colors.muted, k, { weight: 500 })
  }

  /** never a bare number: with no noun and no money it points at the amounts under the columns */
  unit(): string {
    const { unit, noun } = this.scene
    if (unit && !(/= \d[\d,.]*$/.test(unit) && !noun)) return UnitLine.write(unit, this.step, noun ?? '')
    if (noun) return UnitLine.write(undefined, this.step, noun)
    const money = this.columns.some((c) => c.text.includes('$')) ? '$' : ''
    return `1 dot = ${money}${UnitLine.number(this.step)}${money ? '' : ' of the amount below'}`
  }

  /** as large as `most` dots can be in the room of one column, in as few side by side as that allows */
  private static large(most: number, wide: number, high: number): { across: number; pitch: number } {
    let best = { across: 1, pitch: 0 }
    for (let across = 1; across <= 8; across++) {
      const pitch = Math.min(110, wide / across, high / Math.ceil(most / across))
      if (pitch > best.pitch + 0.01) best = { across, pitch }
    }
    return best
  }

  /** the dots that travel come first: columns fill from the left, and each keeps at least one */
  private static order(stacks: Mark[][], before: number): Mark[] {
    const first: Mark[] = []
    const rest: Mark[] = []
    let left = before
    stacks.forEach((stack, c) => {
      const later = stacks.slice(c + 1).filter((s) => s.length).length
      const take = Math.max(0, Math.min(stack.length, Math.max(stack.length ? 1 : 0, left - later), left))
      const root = first.length
      first.push(...stack.slice(0, take))
      if (take) rest.push(...stack.slice(take).map((m, i) => ({ ...m, from: root + Math.max(0, take - 41) + i % Math.min(take, 41) })))
      else rest.push(...stack)
      left -= take
    })
    return [...first, ...rest]
  }
}
