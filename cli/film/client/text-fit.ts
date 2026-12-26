export interface FittedText { text: string; size: number }

/** Makes a line fit its room: first smaller letters down to a readable size, then a cut with "…". */
export class TextFit {
  private readonly seen = new Map<string, FittedText>()
  /** the full texts that had to be cut */
  readonly cuts = new Set<string>()

  /** measure(text, size, weight) gives the width in canvas pixels */
  constructor(private readonly measure: (text: string, size: number, weight: number) => number) {}

  width(text: string, size: number, weight: number): number {
    return this.measure(text, size, weight)
  }

  fit(text: string, size: number, weight: number, room: number, smallest: number): FittedText {
    const key = `${size}|${weight}|${Math.round(room)}|${smallest}|${text}`
    const known = this.seen.get(key)
    if (known) return known
    const fitted = this.work(text, size, weight, room, smallest)
    this.seen.set(key, fitted)
    if (fitted.text !== text) this.cuts.add(text)
    return fitted
  }

  /** the text over up to `lines` lines; what is left over goes on the last one, to be shrunk or cut there */
  wrap(text: string, size: number, weight: number, room: number, lines: number): string[] {
    const out: string[] = []
    let rest = text.trim().split(/\s+/)
    while (rest.length && out.length < lines - 1 && this.measure(rest.join(' '), size, weight) > room) {
      let n = 1
      while (n < rest.length && this.measure(rest.slice(0, n + 1).join(' '), size, weight) <= room) n++
      out.push(rest.slice(0, n).join(' '))
      rest = rest.slice(n)
    }
    return rest.length ? [...out, rest.join(' ')] : out
  }

  private work(text: string, size: number, weight: number, room: number, smallest: number): FittedText {
    if (room <= 0) return { text: '', size: smallest }
    const wide = this.measure(text, size, weight)
    if (wide <= room) return { text, size }
    const least = Math.min(size, smallest)
    let small = Math.max(least, Math.floor(size * room / wide))
    while (small > least && this.measure(text, small, weight) > room) small--
    if (this.measure(text, small, weight) <= room) return { text, size: small }
    const letters = [...text]
    let lo = 0
    let hi = letters.length
    while (lo < hi) {
      const m = Math.ceil((lo + hi) / 2)
      if (this.measure(`${letters.slice(0, m).join('').trimEnd()}…`, least, weight) <= room) lo = m
      else hi = m - 1
    }
    return { text: lo ? `${letters.slice(0, lo).join('').trimEnd()}…` : '', size: least }
  }
}
