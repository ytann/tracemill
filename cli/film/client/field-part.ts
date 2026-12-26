import type { FieldScene } from '../film-story'
import { AmountRange } from './amount-range'
import { DotScale } from './dot-scale'
import { Hold } from './hold'
import type { Mark } from './mark'
import type { Palette } from './palette'
import type { Pen } from './pen'
import type { ScenePart } from './scene-part'
import { UnitLine } from './unit-line'

/** The part inside the whole: its dots at the heart of a sea of dots. */
export class FieldPart implements ScenePart {
  private static readonly MOST = 2500
  readonly length: number
  readonly full: number
  readonly hold: Hold
  readonly marks: Mark[]
  readonly bend = -0.2
  readonly step: number
  private readonly part: AmountRange
  private readonly whole: number
  private readonly said: { value: string; sub: string }

  constructor(private readonly scene: FieldScene, colors: Palette, before: number) {
    this.part = new AmountRange(scene.part)
    this.whole = Number.isFinite(scene.whole) ? Math.max(scene.whole, this.part.high) : this.part.high
    this.step = DotScale.step(this.whole, FieldPart.MOST, { minutes: /^min/.test(scene.noun), declared: UnitLine.declared(scene.unit) })
    const n = DotScale.dots(this.whole, this.step)
    const cols = Math.max(1, Math.ceil(Math.sqrt(n * 936 / 774)))
    const pitch = Math.min(60, 936 / Math.max(1, cols - 1))
    const rows = Math.ceil(n / cols)
    const top = pitch < 60 ? 235 : 622 - (rows - 1) / 2 * pitch
    const heart = { x: 540, y: pitch < 60 ? 620 : 622 }
    const places = Array.from({ length: n }, (_, i) => ({ x: 540 + (i % cols - (cols - 1) / 2) * pitch, y: top + Math.floor(i / cols) * pitch }))
    const far = (p: { x: number; y: number }): number => Math.hypot(p.x - heart.x, p.y - heart.y)
    places.sort((a, b) => far(a) - far(b))
    const high = DotScale.dots(this.part.high, this.step)
    const low = DotScale.dots(this.part.low, this.step)
    const inside = places.slice(0, high).map((p, i): Mark => ({ ...p, r: pitch * 0.4, c: i < low ? colors.main : colors.possible }))
    const sea = places.slice(high).map((p, i): Mark => ({ ...p, r: pitch * 0.378, c: colors.sea, wave: i / Math.max(1, n - high) }))
    // dots the scene before has to spare swim out into the sea, spread evenly over it
    const spare = Math.max(0, Math.min(sea.length, before - high))
    const swims = new Set(Array.from({ length: spare }, (_, i) => Math.floor(i * sea.length / spare)))
    const swim = sea.filter((_, i) => swims.has(i)).map(({ wave: _, ...m }) => m)
    this.marks = [...inside, ...swim, ...sea.filter((_, i) => !swims.has(i))]
    const { value, sub } = scene.figure ?? { value: this.part.text, sub: `of ${UnitLine.number(Math.round(this.whole))} ${scene.noun}` }
    const tiny = this.part.high > 0 && this.part.high < this.step / 2 ? ', less than one dot' : ''
    this.said = { value, sub: sub + tiny }
    this.hold = new Hold(scene.hold, [value, this.said.sub])
    this.length = 2 + this.hold.seconds
    this.full = this.length - 0.4
  }

  private unit(): string {
    const said = UnitLine.write(this.scene.unit, this.step, this.scene.noun)
    return this.part.low === this.part.high || /known/i.test(said) ? said : `${said}, pale = not known`
  }

  draw(pen: Pen, t: number): void {
    pen.heading(t, 0.6, this.length + 0.1, this.scene.heading, this.unit())
    pen.figure(t, 1.4, this.length + 0.1, this.said.value, this.said.sub)
  }
}
