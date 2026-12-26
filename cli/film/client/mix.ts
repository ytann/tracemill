/** Blending of numbers and colours, and repeatable "random" numbers. */
export class Mix {
  static num(a: number, b: number, k: number): number {
    return a + (b - a) * k
  }

  static color(a: string, b: string, k: number): string {
    if (k <= 0) return a
    if (k >= 1) return b
    const p = Mix.rgb(a)
    const q = Mix.rgb(b)
    return `#${p.map((v, i) => Math.round(Mix.num(v, q[i]!, k)).toString(16).padStart(2, '0')).join('')}`
  }

  static rgb(hex: string): number[] {
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  }

  /** the same i always gives the same number from 0 to 1 */
  static rnd(i: number): number {
    const s = Math.sin(i * 127.1 + 11.7) * 43758.5453
    return s - Math.floor(s)
  }
}
