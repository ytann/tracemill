import { ActivityMapper } from '../../hooks/process/activity-map'
import { CostReport, type CostRow } from '../../hooks/process/analysis/cost'
import type { ProcessEvent } from '../../hooks/process/event'
import { SessionCopies } from './session-copies'

export interface BillRow { who: string; input: number; output: number; cacheRead: number; cacheWrite: number }
export interface PriceWeights { input: number; output: number; cacheRead: number; cacheWrite: number }
export interface TokenBillResult {
  total: BillRow | null
  rows: BillRow[]
  weighted: { shares: { input: number; output: number; cacheRead: number; cacheWrite: number }; weights: PriceWeights } | null
}

const KEYS = {
  input: 'input',
  output: 'output',
  'cache-read': 'cacheRead',
  'cache-write': 'cacheWrite',
} as const
const WEIGHT_COUNT = 4
const NUMBER = /^(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i

/** All four token counts for a project and each agent type, counting copied resumed steps once. */
export class TokenBill {
  private static readonly mapper = new ActivityMapper([])

  /** null total when no event has tokens. Rows by agent type ('main' first, then by total size) */
  static of(events: ProcessEvent[], weights: PriceWeights | null): TokenBillResult {
    const unique = SessionCopies.drop(events).map((e) => TokenBill.clean(e))
    const total = TokenBill.row(CostReport.total(unique))
    if (TokenBill.size(total) === 0) return { total: null, rows: [], weighted: null }
    const rows = CostReport.by(unique, 'agent_type', TokenBill.mapper)
      .map((r) => TokenBill.row(r))
      .filter((r) => TokenBill.size(r) > 0)
      .sort((a, b) => {
        if (a.who === 'main') return -1
        if (b.who === 'main') return 1
        return TokenBill.size(b) - TokenBill.size(a) || (a.who < b.who ? -1 : a.who > b.who ? 1 : 0)
      })
    return { total, rows, weighted: weights === null ? null : TokenBill.weighted(total, weights) }
  }

  /** 'input=1,output=5,cache-read=0.1,cache-write=1.25'; null when a part is missing, repeated, negative or not a number, or all are 0 */
  static weights(text: string): PriceWeights | null {
    if (typeof text !== 'string' || text.trim() === '') return null
    const seen = new Set<keyof PriceWeights>()
    const out: PriceWeights = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
    for (const part of text.split(',')) {
      const pair = part.split('=')
      if (pair.length !== 2) return null
      const name = pair[0]!.trim()
      const raw = pair[1]!.trim()
      if (!Object.prototype.hasOwnProperty.call(KEYS, name)) return null
      const key = KEYS[name as keyof typeof KEYS]
      if (seen.has(key) || !NUMBER.test(raw)) return null
      const value = Number(raw)
      if (!Number.isFinite(value) || value < 0) return null
      seen.add(key)
      out[key] = value
    }
    if (seen.size !== WEIGHT_COUNT) return null
    return out.input + out.output + out.cacheRead + out.cacheWrite > 0 ? out : null
  }

  private static row(r: CostRow): BillRow {
    return { who: r.key, input: r.input, output: r.output, cacheRead: r.cache_read, cacheWrite: r.cache_write }
  }

  private static size(r: BillRow): number {
    return r.input + r.output + r.cacheRead + r.cacheWrite
  }

  private static weighted(total: BillRow, weights: PriceWeights): TokenBillResult['weighted'] {
    // only the relation between the weights counts; taken relative to the largest, no weight is too large to work with
    const top = Math.max(weights.input, weights.output, weights.cacheRead, weights.cacheWrite)
    const input = total.input * (weights.input / top)
    const output = total.output * (weights.output / top)
    const cacheRead = total.cacheRead * (weights.cacheRead / top)
    const cacheWrite = total.cacheWrite * (weights.cacheWrite / top)
    const sum = input + output + cacheRead + cacheWrite
    if (!(sum > 0)) return null
    return {
      shares: { input: input / sum, output: output / sum, cacheRead: cacheRead / sum, cacheWrite: cacheWrite / sum },
      weights: { ...weights },
    }
  }

  private static clean(e: ProcessEvent): ProcessEvent {
    const t = e.tokens
    const ok = (n: number): boolean => Number.isFinite(n) && n >= 0
    if (ok(t.input) && ok(t.output) && ok(t.cache_read) && ok(t.cache_write)) return e
    return {
      ...e,
      tokens: {
        input: ok(t.input) ? t.input : 0,
        output: ok(t.output) ? t.output : 0,
        cache_read: ok(t.cache_read) ? t.cache_read : 0,
        cache_write: ok(t.cache_write) ? t.cache_write : 0,
      },
    }
  }
}
