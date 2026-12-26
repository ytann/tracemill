import type { SplitScene } from '../film-story'
import { Ease } from './ease'
import { Hold } from './hold'
import type { Mark } from './mark'
import type { Palette } from './palette'
import type { Pen } from './pen'
import type { ScenePart } from './scene-part'
import { UnitLine } from './unit-line'

interface Group { x: number; textY: number; room: number; label: string; percent: number; count: number; hollowY?: number }

/** 100 dots in named groups: the largest share as one cluster, the others beside it. */
export class SplitPart implements ScenePart {
  private static readonly TEXT = 76
  readonly length: number
  readonly full: number
  readonly hold: Hold
  readonly marks: Mark[]
  readonly bend = -0.28
  readonly groups: Group[]
  readonly hidden: number

  constructor(private readonly scene: SplitScene, private readonly colors: Palette) {
    const all = scene.parts.map((p) => ({ ...p, percent: Number.isFinite(p.percent) ? Math.max(0, p.percent) : 0 }))
    const counts = SplitPart.share(all.map((p) => p.percent))
    const main = counts.indexOf(Math.max(...counts))
    // beside the main cluster there is room for five groups; the largest stay
    const beside = all.map((_, i) => i).filter((i) => i !== main).sort((a, b) => counts[b]! - counts[a]!).slice(0, 5).sort((a, b) => a - b)
    this.hidden = Math.max(0, all.length - 1 - beside.length)
    let pitch = 33
    let shape = SplitPart.shape(counts, main, beside, pitch)
    while (!shape.fits && pitch > 8) shape = SplitPart.shape(counts, main, beside, --pitch)
    // several shares of like size read better as a table of clusters than as one cluster and a crowded column
    const crowded = beside.some((i) => SplitPart.wide(all[i]!.label) > 2 * Math.max(90, shape.sideR)) && (shape.mainR > 345 || shape.sideR > 80)
    const table = (pitch < 22 && beside.length > 1) || (crowded && beside.length < 6) ? SplitPart.table(counts, [main, ...beside].sort((a, b) => a - b)) : null
    if (table) pitch = table.pitch
    const r = pitch * 15 / 33
    this.marks = []
    this.groups = []
    const { mainR, sideR, high } = shape
    const gap = Math.max(60, (1080 - 2 * mainR - 2 * sideR) / 3)
    const roomy = mainR <= 345 && sideR <= 80
    // long names beside a large cluster need the cluster further left
    const tight = beside.some((i) => SplitPart.wide(all[i]!.label) > 170)
    const mainX = !beside.length ? 540 : roomy ? (tight ? 400 : 440) : gap + mainR
    const sideX = roomy ? (tight ? 902 : 880) : 1080 - gap - sideR
    const put = (i: number, x: number, y: number, column: boolean, room: number): void => {
      const n = counts[i]!
      const c = colors.tone(all[i]!.tone)
      const R = SplitPart.radius(n, pitch)
      for (let k = 0; k < n; k++) {
        const angle = k * 2.39996
        const far = pitch * Math.sqrt(k + 0.5)
        this.marks.push(column
          ? { x, y: y - R + r + k * (pitch + 3), r, c }
          : { x: x + far * Math.cos(angle), y: y + far * Math.sin(angle), r, c })
      }
      this.groups.push({ x, textY: y + R + (column ? 49 : 65), room, label: all[i]!.label, percent: all[i]!.percent, count: n, ...(n ? {} : { hollowY: y }) })
    }
    table?.cells.forEach((c) => put(c.i, c.x, c.y, false, c.room))
    if (!table && main >= 0) put(main, mainX, 600, counts[main]! <= 3, Math.max(300, 2 * mainR))
    let y = Math.max(230, (roomy ? 733 : 640) - high / 2)
    const spread = beside.length > 1 ? Math.min(69, (860 - high) / (beside.length - 1)) : 0
    y = Math.max(230, y - spread * (beside.length - 1) / 2)
    for (const i of table ? [] : beside) {
      const R = SplitPart.radius(counts[i]!, pitch)
      put(i, sideX, y + R, counts[i]! <= 3, Math.min(2 * (1060 - sideX), 2 * (sideX - mainX - mainR) - 20))
      y += 2 * R + SplitPart.TEXT + 49 + spread
    }
    const more = this.hidden ? `${this.hidden} smaller shares not drawn` : ''
    // the last group's words are there at 1.7 s and a little for each group before it
    const late = Math.max(0, this.groups.length - 1) * 0.12
    this.hold = new Hold(scene.hold, [...this.groups.flatMap((g) => ['1%', g.label]), scene.figure?.value, scene.figure?.sub, more], late)
    this.length = 1.7 + this.hold.seconds
    this.full = this.length - 0.4
  }

  draw(pen: Pen, t: number): void {
    pen.heading(t, 0.4, this.length + 0.1, this.scene.heading, this.scene.unit ?? '1 dot = 1%')
    const k = Ease.show(t, 1.2, this.length + 0.1)
    this.groups.forEach((g, i) => {
      const e = Math.min(k, Ease.out(Ease.span(t, 1.2 + i * 0.12, 1.7 + i * 0.12)))
      if (g.hollowY !== undefined) pen.circle(g.x, g.hollowY, 9, this.colors.neutral, e, 3)
      pen.text(`${UnitLine.number(Number(g.percent.toFixed(1)))}%`, g.x, g.textY, 44, this.colors.ink, e, { weight: 500 })
      pen.lines(g.label, g.x, g.textY + 38, 30, this.colors.muted, e, 2, 34, { weight: 500, room: g.room, smallest: 30 })
    })
    if (!this.groups.length) pen.text('Nothing measured here', 540, 620, 34, this.colors.muted, k, { weight: 500 })
    const figure = this.scene.figure
    const more = this.hidden ? `${this.hidden} smaller shares not drawn` : ''
    if (figure) pen.figure(t, 0.9, this.length + 0.1, figure.value, [figure.sub, more].filter(Boolean).join(', '))
    else pen.text(more, 540, 1282, 28, this.colors.muted, k, { weight: 500 })
  }

  /** whole dots that add up to the rounded total, never more than 100 */
  static share(percents: number[]): number[] {
    const sum = percents.reduce((a, b) => a + b, 0)
    const scale = sum > 100 ? 100 / sum : 1
    const exact = percents.map((p) => p * scale)
    const counts = exact.map(Math.floor)
    let left = Math.round(exact.reduce((a, b) => a + b, 0)) - counts.reduce((a, b) => a + b, 0)
    const order = exact.map((_, i) => i).sort((a, b) => exact[b]! - counts[b]! - (exact[a]! - counts[a]!))
    for (const i of order) if (left-- > 0) counts[i]!++
    return counts
  }

  /** equal cells, two or three across; every cluster keeps the same dot size */
  private static table(counts: number[], shown: number[]): { pitch: number; cells: { i: number; x: number; y: number; room: number }[] } {
    const cols = shown.length === 4 ? 2 : 3
    const rows = Math.ceil(shown.length / cols)
    const wide = 1000 / cols
    const high = Math.min(480, 880 / rows)
    const most = Math.max(...shown.map((i) => counts[i]!))
    const pitch = Math.min(33, Math.min(wide / 2 - 16, (high - 135) / 2) / (Math.sqrt(most) + 15 / 33))
    const cells = shown.map((i, k) => {
      const row = Math.floor(k / cols)
      const inRow = Math.min(cols, shown.length - row * cols)
      return { i, x: 540 + (k % cols - (inRow - 1) / 2) * wide, y: 660 + (row - (rows - 1) / 2) * high - 55, room: wide - 24 }
    })
    return { pitch, cells }
  }

  /** about how wide a label is at 30 px, known before anything can be measured */
  private static wide(label: string): number {
    return [...label].length * 16
  }

  private static radius(n: number, pitch: number): number {
    if (n === 0) return 9
    if (n <= 3) return ((n - 1) * (pitch + 3)) / 2 + pitch * 15 / 33
    return pitch * Math.sqrt(n) + pitch * 15 / 33
  }

  private static shape(counts: number[], main: number, beside: number[], pitch: number): { mainR: number; sideR: number; high: number; fits: boolean } {
    const wide = (i: number): number => (counts[i]! <= 3 ? pitch * 15 / 33 : SplitPart.radius(counts[i]!, pitch))
    const mainR = main < 0 ? 0 : wide(main)
    const sideR = Math.max(0, ...beside.map(wide))
    const high = beside.reduce((sum, i) => sum + 2 * SplitPart.radius(counts[i]!, pitch) + SplitPart.TEXT + 49, -49)
    // the labels beside need about 180 px even when their dots are few
    const fits = 2 * mainR + 2 * Math.max(sideR, beside.length ? 80 : 0) + 180 <= 1080 && high <= 860
    return { mainR, sideR, high, fits }
  }
}
