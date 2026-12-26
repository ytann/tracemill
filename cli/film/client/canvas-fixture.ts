export interface DrawnText { text: string; left: number; right: number; y: number; size: number; alpha: number }
export interface DrawnDot { x: number; y: number; r: number; color: string; alpha: number }

/** A stand-in canvas for specs: remembers every call, in screen coordinates. Letters are 0.56 of their size wide. */
export class CanvasFixture {
  calls: string[] = []
  texts: DrawnText[] = []
  dots: DrawnDot[] = []
  globalAlpha = 1
  fillStyle: unknown = ''
  strokeStyle: unknown = ''
  lineWidth = 1
  lineCap = ''
  lineJoin = ''
  font = ''
  textAlign = 'left'
  private m = [1, 0, 0, 1, 0, 0]
  private arcAt: { x: number; y: number; r: number } | null = null

  get context(): CanvasRenderingContext2D {
    return this as unknown as CanvasRenderingContext2D
  }

  /** draw one frame and forget the one before */
  frame(draw: () => void): this {
    this.calls = []
    this.texts = []
    this.dots = []
    draw()
    return this
  }

  setTransform(...m: number[]): void { this.m = m; this.log('T', m) }
  fillRect(...a: number[]): void { this.log('R', a) }
  beginPath(): void { this.arcAt = null }
  moveTo(...a: number[]): void { this.log('M', a) }
  lineTo(...a: number[]): void { this.log('L', a) }
  arc(x: number, y: number, r: number): void { this.arcAt = { x: x * this.m[0]! + this.m[4]!, y: y * this.m[3]! + this.m[5]!, r: r * this.m[0]! }; this.log('A', [x, y, r]) }
  stroke(): void { this.log(`S${this.strokeStyle}`, [this.lineWidth, this.globalAlpha]) }
  fill(): void {
    this.log(`F${this.fillStyle}`, [this.globalAlpha])
    if (this.arcAt) this.dots.push({ ...this.arcAt, color: String(this.fillStyle), alpha: this.globalAlpha })
  }
  measureText(text: string): { width: number } { return { width: [...text].length * this.size * 0.56 } }
  fillText(text: string, x: number, y: number): void {
    this.log(`"${text}"`, [x, y, this.globalAlpha])
    const zoom = this.m[0]!
    const width = this.measureText(text).width * zoom
    const at = x * zoom + this.m[4]!
    const left = this.textAlign === 'left' ? at : this.textAlign === 'right' ? at - width : at - width / 2
    this.texts.push({ text, left, right: left + width, y: y * this.m[3]! + this.m[5]!, size: this.size * zoom, alpha: this.globalAlpha })
  }
  createLinearGradient(): { addColorStop: () => void } { return { addColorStop: () => {} } }

  private get size(): number { return Number(/(\d+)px/.exec(this.font)?.[1] ?? 10) }
  private log(name: string, a: number[]): void {
    if (a.some((v) => !Number.isFinite(v))) throw new Error(`${name} drawn with ${a.join(', ')}`)
    this.calls.push(`${name} ${a.map((v) => v.toFixed(3)).join(' ')}`)
  }
}
