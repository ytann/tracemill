import { WASTE_REASONS, type BandUse } from './band-use'
import type { GoalTokens, TokenTally } from '../../../tokens/token-efficiency'
import { TokenWords } from '../../../tokens/token-words'

export interface TokenShare {
  use: BandUse
  tokens: number
  /** of the counted output, 0 to 1 */
  share: number
  /** the share in words, as the `tokens` command writes it */
  text: string
}

/** One goal's output as shares of what was counted (work left out is in neither part). Each is rounded on its own, so the percents may add up to 99 or 101. */
export class TokenShares {
  readonly counted: number
  readonly reached: TokenShare
  readonly unproven: TokenShare
  /** the reasons that have tokens, largest first */
  readonly wasted: TokenShare[]
  /** the least and the most that reached a result, 0 to 1 */
  readonly least: number
  readonly most: number
  /** the same in words */
  readonly low: string
  readonly high: string

  private constructor(tally: TokenTally) {
    const n = (v: number): number => (v > 0 ? v : 0)
    this.counted = [tally.reached, tally.unproven, ...WASTE_REASONS.map((r) => tally.wasted[r])].reduce((a, b) => a + n(b), 0)
    const of = (use: BandUse, v: number): TokenShare => {
      const share = this.counted > 0 ? n(v) / this.counted : 0
      return { use, tokens: n(v), share, text: TokenWords.percent(share) }
    }
    this.reached = of('reached', tally.reached)
    this.unproven = of('unproven', tally.unproven)
    this.wasted = WASTE_REASONS.map((r) => of(r, tally.wasted[r])).filter((s) => s.tokens > 0).sort((a, b) => b.tokens - a.tokens)
    this.least = this.reached.share
    this.most = this.counted > 0 ? (this.reached.tokens + this.unproven.tokens) / this.counted : 0
    this.low = TokenWords.percent(this.least)
    this.high = TokenWords.percent(this.most)
  }

  static of(goal: Pick<GoalTokens, 'tally'>): TokenShares {
    return new TokenShares(goal.tally)
  }

  /** the shares that have tokens, in the order of the stream from the top */
  get shown(): TokenShare[] {
    return [this.reached, this.unproven, ...this.wasted].filter((s) => s.tokens > 0)
  }
}
