import type { TokenUse, WasteReason } from './token-efficiency'

/** what a token can be shown as: a use, or the reason it was wasted */
export type NamedUse = Exclude<TokenUse, 'wasted'> | WasteReason

const NAMES: Record<NamedUse, string> = {
  reached: 'reached a result that stood',
  unproven: 'no trace to a result',
  corrected: 'you corrected it',
  redone: 'written, then replaced',
  repeated: 'same step again',
  failed: 'failed calls',
  dropped: 'task not done',
  aside: 'off topic',
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The words the report page and the `tokens` command share, so that one figure never reads two ways. */
export class TokenWords {
  /** a share from 0 to 1, rounded on its own and never moved to make a list add up; what is not nothing or all never reads as 0% or 100% */
  static percent(share: number): string {
    if (!(share > 0)) return '0%'
    if (share >= 1) return '100%'
    if (share < 0.01) return 'under 1%'
    if (share > 0.99) return 'over 99%'
    return `${Math.round(share * 100)}%`
  }

  /** "14 Dec 2026", in UTC like every other date in the report */
  static day(ms: number): string {
    const d = new Date(ms)
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
  }

  static use(use: NamedUse): string {
    return NAMES[use]
  }
}
