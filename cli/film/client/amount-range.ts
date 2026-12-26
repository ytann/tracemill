import type { Amount } from '../film-story'
import { UnitLine } from './unit-line'

/** An amount read safely: low never above high, never below zero. */
export class AmountRange {
  readonly low: number
  readonly high: number

  constructor(amount: Amount) {
    const low = Number.isFinite(amount.low) ? Math.max(0, amount.low) : 0
    const high = amount.high !== undefined && Number.isFinite(amount.high) ? Math.max(0, amount.high) : low
    this.low = Math.min(low, high)
    this.high = Math.max(low, high)
  }

  get text(): string {
    const say = (n: number): string => UnitLine.number(Number(n.toFixed(n < 10 ? 2 : 0)))
    return this.low === this.high ? say(this.high) : `${say(this.low)}–${say(this.high)}`
  }
}
