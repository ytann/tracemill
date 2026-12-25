/** draws like a pen: every line is two slightly wandering strokes. Seeded, so the picture is the same each time */
export class SketchPen {
  private seed = 7
  private out: string[] = []
  constructor(private readonly ink: string) {}
  private rnd(n: number): number { this.seed = (this.seed * 48271) % 2147483647; return (this.seed / 2147483647 - 0.5) * 2 * n }
  line(x1: number, y1: number, x2: number, y2: number, color = this.ink, width = 2.2): void {
    for (let pass = 0; pass < 2; pass++) {
      const mx = (x1 + x2) / 2 + this.rnd(3), my = (y1 + y2) / 2 + this.rnd(3)
      this.out.push(`<path d="M${x1 + this.rnd(1.6)} ${y1 + this.rnd(1.6)} Q${mx} ${my} ${x2 + this.rnd(1.6)} ${y2 + this.rnd(1.6)}" fill="none" stroke="${color}" stroke-width="${width - pass * 0.9}" stroke-linecap="round"/>`)
    }
  }
  path(points: [number, number][], color = this.ink, width = 2.2): void { for (let i = 1; i < points.length; i++) this.line(...points[i - 1]!, ...points[i]!, color, width) }
  rect(x: number, y: number, w: number, h: number, color = this.ink): void { this.path([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], color) }
  circle(x: number, y: number, r: number, color = this.ink, width = 2.2): void {
    const p: [number, number][] = []
    for (let i = 0; i <= 14; i++) p.push([x + Math.cos(i / 14 * 6.45) * (r + this.rnd(1)), y + Math.sin(i / 14 * 6.45) * (r + this.rnd(1))])
    this.path(p, color, width)
  }
  /** a curve with an arrow head at its end, in two smooth strokes */
  arrow(from: [number, number], via: [number, number], to: [number, number], color = this.ink): void {
    for (let pass = 0; pass < 2; pass++) this.out.push(`<path d="M${from[0] + this.rnd(2)} ${from[1] + this.rnd(2)} Q${via[0] + this.rnd(4)} ${via[1] + this.rnd(4)} ${to[0] + this.rnd(1.5)} ${to[1] + this.rnd(1.5)}" fill="none" stroke="${color}" stroke-width="${2.2 - pass * 0.9}" stroke-linecap="round"/>`)
    const a = Math.atan2(to[1] - via[1], to[0] - via[0])
    for (const s of [2.6, -2.6]) this.line(to[0], to[1], to[0] + Math.cos(a + s) * 14, to[1] + Math.sin(a + s) * 14, color)
  }
  text(x: number, y: number, s: string, o: { size?: number; color?: string; mono?: boolean; bold?: boolean } = {}): void {
    const e = s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    this.out.push(`<text x="${x}" y="${y}" text-anchor="middle" font-family="${o.mono ? 'IBM Plex Mono' : 'Comic Neue'}" font-weight="${o.bold ? 700 : 400}" font-size="${o.size ?? 19}" fill="${o.color ?? this.ink}">${e}</text>`)
  }
  svg(w: number, h: number): string { return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${this.out.join('')}</svg>` }
}
