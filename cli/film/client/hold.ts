/** How long a finished picture stays: the story's own seconds, or long enough to read the words that arrive last. */
export class Hold {
  private static readonly LOOK = 1.5
  private static readonly WORD = 0.12
  private static readonly MOST = 4
  readonly seconds: number
  /** how far it may be shortened when the film as a whole runs too long */
  readonly least: number

  /**
   * given: never so short that dots are still travelling. shown: the texts that arrive with the picture; the heading
   * stands there earlier and is being read already. late: how long the last of them comes after the dots have settled
   */
  constructor(given: number | undefined, shown: (string | undefined)[], late = 0) {
    if (given !== undefined && Number.isFinite(given)) {
      this.seconds = this.least = Math.max(0.9, Math.min(60, given))
      return
    }
    this.least = Hold.LOOK + late
    this.seconds = Math.min(Hold.MOST, Hold.LOOK + Hold.WORD * Hold.words(shown)) + late
  }

  /** the longest first: each hold is cut to one common length, but not below its least, until `over` seconds are gone */
  static shorten(holds: Hold[], over: number): number[] {
    let low = 0
    let high = Math.max(0, ...holds.map((h) => h.seconds))
    const cut = (level: number): number[] => holds.map((h) => Math.max(h.least, Math.min(h.seconds, level)))
    const total = (all: number[]): number => all.reduce((a, b) => a + b, 0)
    const goal = total(cut(high)) - over
    for (let i = 0; i < 40; i++) {
      const level = (low + high) / 2
      if (total(cut(level)) > goal) high = level
      else low = level
    }
    return cut(low)
  }

  /** a word holds a letter or a digit; "=" and "·" take no reading */
  private static words(shown: (string | undefined)[]): number {
    return shown.join(' ').split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length
  }
}
