/** How much one dot stands for, chosen so the dots fit the picture. */
export class DotScale {
  private static readonly MINUTES = [1, 5, 10, 15, 20, 30, 60, 120, 300, 600, 1440]

  /**
   * The smallest round step that needs at most `room` dots for `most`. `declared` is the step the story's own unit line
   * names: it is kept when it is large enough, and read as a plain unit when it is larger than the amount itself.
   */
  static step(most: number, room: number, kind: { minutes?: boolean; declared?: number } = {}): number {
    const need = most / Math.max(1, room)
    const said = kind.declared && kind.declared > 0 && kind.declared <= most ? kind.declared : 1
    if (said >= need && !(said === 1 && DotScale.tiny(most, kind))) return said
    if (kind.minutes) {
      const found = DotScale.MINUTES.find((s) => s >= need)
      if (found) return found
    }
    const least = DotScale.tiny(most, kind) ? most / Math.min(100, room) : need
    let ten = 10 ** Math.floor(Math.log10(least))
    for (;;) {
      for (const f of [1, 2, 5]) if (f * ten >= least * 0.999999) return Number((f * ten).toPrecision(1))
      ten *= 10
    }
  }

  /** dots for an amount; something measured above zero always shows at least one */
  static dots(amount: number, step: number): number {
    return amount > 0 ? Math.max(1, Math.round(amount / step)) : 0
  }

  /** an amount like 0.42 needs steps below one to be drawn at all */
  private static tiny(most: number, kind: { minutes?: boolean; declared?: number }): boolean {
    return !kind.minutes && most > 0 && most < 3 && !Number.isInteger(most)
  }
}
