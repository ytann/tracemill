import type { GridScene } from '../film-story'
import { AmountRange } from './amount-range'
import { Counting } from './counting'
import { DotScale } from './dot-scale'
import { Ease } from './ease'
import { Hold } from './hold'
import type { Mark } from './mark'
import type { Palette } from './palette'
import type { Pen } from './pen'
import type { ScenePart } from './scene-part'
import { UnitLine } from './unit-line'

/** An amount as a square of dots: solid up to the low figure, light up to the high one. */
export class GridPart implements ScenePart {
  readonly length: number
  readonly full: number
  readonly hold: Hold
  readonly marks: Mark[]
  readonly bend = 0.3
  readonly step: number
  private readonly range: AmountRange
  private readonly unit: string
  private readonly said: { value: string; sub: string }

  constructor(private readonly scene: GridScene, colors: Palette) {
    this.range = new AmountRange(scene.amount)
    this.step = DotScale.step(this.range.high, 400, { minutes: /^min/.test(scene.noun), declared: UnitLine.declared(scene.unit) })
    const n = DotScale.dots(this.range.high, this.step)
    const solid = DotScale.dots(this.range.low, this.step)
    const cols = Math.max(1, Math.ceil(Math.sqrt(n)))
    const rows = Math.max(1, Math.ceil(n / cols))
    const pitch = Math.min(110, 820 / cols)
    this.marks = Array.from({ length: n }, (_, i) => ({
      x: 540 + (i % cols - (cols - 1) / 2) * pitch,
      y: 599 + (Math.floor(i / cols) - (rows - 1) / 2) * pitch,
      r: pitch * 25 / 82,
      c: i < solid ? colors.main : colors.mainLight,
    }))
    this.unit = UnitLine.write(scene.unit, this.step, scene.noun)
    this.said = scene.figure ?? { value: this.range.text, sub: scene.noun }
    // the figure has counted up at 2 s
    this.hold = new Hold(scene.hold, [this.said.value, this.said.sub], 0.3)
    this.length = 1.7 + this.hold.seconds
    this.full = this.length - 0.4
  }

  draw(pen: Pen, t: number): void {
    pen.heading(t, 0.4, this.length + 0.1, this.scene.heading, this.unit)
    const { value, sub } = this.said
    pen.figure(t, 0.7, this.length + 0.1, Counting.at(value, Ease.out(Ease.span(t, 0.7, 2))), sub, value)
  }
}
