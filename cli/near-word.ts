/** Finds the word someone most likely meant. */
export class NearWord {
  /** null when nothing is close */
  static of(typed: string, known: readonly string[]): string | null {
    const near = known.map((n) => ({ n, far: NearWord.distance(typed.toLowerCase(), n.toLowerCase()) })).sort((a, b) => a.far - b.far)[0]
    return near !== undefined && near.far <= Math.max(1, Math.floor(near.n.length / 2)) && (near.far < typed.length || near.n.toLowerCase().startsWith(typed.toLowerCase())) ? near.n : null
  }

  /** letters to add, drop or change to get from one word to the other */
  private static distance(a: string, b: string): number {
    let row = Array.from({ length: b.length + 1 }, (_, j) => j)
    for (let i = 1; i <= a.length; i++) {
      const next = [i]
      for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)))
      row = next
    }
    return row[b.length]!
  }
}
