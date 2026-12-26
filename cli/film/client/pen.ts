import { Ease } from './ease'
import { Mix } from './mix'
import type { Palette } from './palette'
import { TextFit } from './text-fit'

export interface TextStyle { weight?: number; align?: 'left' | 'center' | 'right'; room?: number; smallest?: number }

/** Draws the film's few shapes: dots, rings, bars and lines of text. */
export class Pen {
  static readonly WIDTH = 1080
  static readonly HEIGHT = 1350
  static readonly FONT = '"IBM Plex Sans", "Helvetica Neue", Arial, sans-serif'
  readonly fit: TextFit

  constructor(readonly g: CanvasRenderingContext2D, readonly colors: Palette) {
    this.fit = new TextFit((text, size, weight) => {
      this.g.font = Pen.font(size, weight)
      return this.g.measureText(text).width
    })
  }

  static font(size: number, weight: number): string {
    return `${weight} ${size}px ${Pen.FONT}`
  }

  clear(): void {
    const g = this.g
    this.flat()
    g.globalAlpha = 1
    g.fillStyle = this.colors.page
    g.fillRect(0, 0, Pen.WIDTH, Pen.HEIGHT)
  }

  /** look at (x, y) from close by; flat() goes back */
  look(x: number, y: number, zoom: number): void {
    this.g.setTransform(zoom, 0, 0, zoom, Pen.WIDTH / 2 - x * zoom, Pen.HEIGHT / 2 - y * zoom)
  }

  flat(): void {
    this.g.setTransform(1, 0, 0, 1, 0, 0)
  }

  dot(x: number, y: number, r: number, color: string, alpha = 1): void {
    if (r <= 0.05 || alpha <= 0) return
    const g = this.g
    g.globalAlpha = alpha
    g.fillStyle = color
    g.beginPath()
    g.arc(x, y, r, 0, 7)
    g.fill()
    g.globalAlpha = 1
  }

  circle(x: number, y: number, r: number, color: string, alpha: number, width = 4): void {
    if (alpha <= 0 || r <= 0) return
    const g = this.g
    g.globalAlpha = alpha
    g.strokeStyle = color
    g.lineWidth = width
    g.beginPath()
    g.arc(x, y, r, 0, 7)
    g.stroke()
    g.globalAlpha = 1
  }

  /** a ring that opens from r to R while k goes 0 to 1 */
  ring(x: number, y: number, r: number, R: number, color: string, k: number, width = 4): void {
    if (k <= 0 || k >= 1) return
    this.circle(x, y, Mix.num(r, R, Ease.out(k)), color, (1 - k) * 0.75, width * (1 - k * 0.6))
  }

  text(s: string, x: number, y: number, size: number, color: string, alpha: number, style: TextStyle = {}): void {
    if (alpha <= 0 || !s) return
    const { weight = 600, align = 'center', room = 1000, smallest = 20 } = style
    const fitted = this.fit.fit(s, size, weight, room, smallest)
    const g = this.g
    g.globalAlpha = alpha
    g.fillStyle = color
    g.font = Pen.font(fitted.size, weight)
    g.textAlign = align
    g.fillText(fitted.text, x, y)
    g.globalAlpha = 1
  }

  /** a text over several lines, each `leading` below the one before */
  lines(s: string, x: number, y: number, size: number, color: string, alpha: number, lines: number, leading: number, style: TextStyle = {}): void {
    if (alpha <= 0 || !s) return
    this.fit.wrap(s, size, style.weight ?? 600, style.room ?? 1000, lines).forEach((line, i) => this.text(line, x, y + i * leading, size, color, alpha, style))
  }

  /** the one heading line: what is happening, and what one mark stands for */
  heading(t: number, a: number, b: number, s: string, unit = '', color = this.colors.ink): void {
    const k = Ease.show(t, a, b, 0.4)
    if (k <= 0) return
    const y = 10 * (1 - Ease.out(Ease.span(t, a, a + 0.5)))
    this.text(s, 540, 118 + y, 54, color, k, { smallest: 32 })
    this.text(unit, 540, 168 + y, 32, this.colors.muted, k, { weight: 500, smallest: 22 })
  }

  /** the one big figure; `final` is its text when done counting, so it does not shift sideways */
  figure(t: number, a: number, b: number, s: string, sub: string, final = s): void {
    const k = Ease.show(t, a, b)
    if (k <= 0) return
    const y = 14 * (1 - Ease.out(Ease.span(t, a, a + 0.5)))
    const { text, size } = this.fit.fit(final, 92, 400, 960, 44)
    const shown = text === final ? s : text
    this.text(shown, 540 - this.fit.width(text, size, 400) / 2, 1222 + y, size, this.colors.ink, k, { weight: 400, align: 'left', room: 1080, smallest: size })
    this.text(sub, 540, 1282 + y, 34, this.colors.muted, k, { weight: 500, smallest: 24 })
  }
}
