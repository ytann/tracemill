import type { SplitScene, Tone } from '../film-story'

export interface NamedAmount { label: string; amount: number; tone: Tone }

/** Splits 100 dots by amount. Every number drawn is a true rounded share: what is too small for a dot goes into "Other", or is named as left out. */
export class PercentParts {
  static of(amounts: NamedAmount[]): { parts: SplitScene['parts']; left: string[] } {
    const sum = amounts.reduce((s, a) => s + a.amount, 0)
    const small = amounts.filter((a) => a.amount > 0 && a.amount < sum / 100)
    const shown = amounts.filter((a) => a.amount > 0 && !small.includes(a))
    const rest = small.reduce((s, a) => s + a.amount, 0)
    const drawn = rest >= sum / 200
    if (drawn) shown.push(small.length === 1 ? small[0]! : { label: 'Other', amount: rest, tone: 'neutral' })
    const total = shown.reduce((s, a) => s + a.amount, 0)
    const exact = shown.map((a) => (100 * a.amount) / total)
    const percent = exact.map((x) => Math.max(1, Math.floor(x)))
    let left = 100 - percent.reduce((s, x) => s + x, 0)
    for (const i of exact.map((_, i) => i).sort((a, b) => exact[b]! - percent[b]! - (exact[a]! - percent[a]!))) if (left-- > 0) percent[i]!++
    return { parts: shown.map((a, i) => ({ label: a.label, percent: percent[i]!, tone: a.tone })), left: drawn ? [] : small.map((a) => a.label) }
  }

  /** the sentence for `covers` about what was too small to draw */
  static note(left: string[]): string[] {
    return left.length === 0 ? [] : [`Under 1% and not drawn: ${left.map((l) => l.toLowerCase()).join(', ')}.`]
  }
}
