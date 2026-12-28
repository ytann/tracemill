import type { Trace } from '../../hooks/process/analysis/trace-builder'
import { GuardCalls } from '../guards/guard-calls'
import { Mulberry32 } from '../hotspots/mulberry32'
import { MistakeRanker, type MistakeOrder } from './mistake-ranker'
import { StepFailureRates } from './step-failure-rate'
import { StepSignature } from './step-signature'

export interface OrderScore { order: MistakeOrder; hit: number | null }   // share of the later failures that fall in this order's first 10 signatures
export interface RankingCheckResult { earlierTasks: number; laterTasks: number; laterFailures: number; scores: OrderScore[]; best: MistakeOrder | null; tieWithin: number | null }

const ORDERS: readonly MistakeOrder[] = ['seen', 'rate', 'expected']
const SPLIT = 0.6
const TOP = 10
const RESAMPLES = 2000
const SEED = 1
const EPSILON = 1e-12

interface SessionFailures { total: number; bySig: Map<string, number> }

/** checks which order best foretells later failures on this project's own log */
export class RankingCheck {
  /** tasks in time order; first 60% to rank, last 40% to test. Best = the simplest order ('seen', then 'rate', then 'expected') within one standard error of the highest hit; the error comes from resampling later sessions 2,000 times with Mulberry32 (`cli/hotspots/mulberry32.ts`), seed 1. null when fewer than 2 later sessions hold a failure, or the earlier tasks hold none */
  static run(traces: Trace[]): RankingCheckResult {
    const ordered = traces
      .filter((t) => t.events.length > 0)
      .map((t) => ({ trace: t, start: t.events.reduce((a, e) => Math.min(a, e.ts), Infinity) }))
      .sort((a, b) => a.start - b.start || RankingCheck.text(a.trace.id, b.trace.id))
      .map((x) => x.trace)
    const splitAt = Math.floor(ordered.length * SPLIT)
    const later = ordered.slice(splitAt)
    // an earlier task can run on past the start of the later ones: only what came before may make the order
    const from = later.length === 0 ? Infinity : Math.min(...later.map((t) => t.events.reduce((a, e) => Math.min(a, e.ts), Infinity)))
    const earlier = ordered.slice(0, splitAt).map((t) => ({ ...t, events: t.events.filter((e) => e.ts < from) })).filter((t) => t.events.length > 0)
    const { sessions, laterFailures } = RankingCheck.laterBySession(later)
    const earlierRates = [...StepFailureRates.of(earlier).values()]
    if (sessions.length < 2 || !earlierRates.some((r) => r.failed > 0)) {
      return {
        earlierTasks: earlier.length,
        laterTasks: later.length,
        laterFailures,
        scores: ORDERS.map((order) => ({ order, hit: null })),
        best: null,
        tieWithin: null,
      }
    }
    const tops = ORDERS.map((order) => new Set(MistakeRanker.rank(earlierRates, earlier.length, order).slice(0, TOP).map((r) => r.signature)))
    const hitsPerSession = tops.map((top) => sessions.map((s) => RankingCheck.hitsIn(s, top)))
    const totals = sessions.map((s) => s.total)
    const scores: OrderScore[] = ORDERS.map((order, i) => ({
      order,
      hit: hitsPerSession[i]!.reduce((a, b) => a + b, 0) / laterFailures,
    }))
    const bestIndex = RankingCheck.highestIndex(scores)
    const tieWithin = RankingCheck.resampleError(hitsPerSession[bestIndex]!, totals)
    const maxHit = scores[bestIndex]!.hit!
    const best = scores.find((s) => s.hit! >= maxHit - tieWithin - EPSILON)?.order ?? ORDERS[bestIndex]!
    return { earlierTasks: earlier.length, laterTasks: later.length, laterFailures, scores, best, tieWithin }
  }

  private static laterBySession(later: Trace[]): { sessions: SessionFailures[]; laterFailures: number } {
    const bySession = new Map<string, SessionFailures>()
    let laterFailures = 0
    for (const t of later) {
      for (const e of t.events) {
        if (!bySession.has(e.session_id)) bySession.set(e.session_id, { total: 0, bySig: new Map() })
      }
      for (const { event, call } of GuardCalls.of(t.events)) {
        const sig = StepSignature.of(event)
        if (sig === '' || call.ok !== false) continue
        const s = bySession.get(event.session_id)!
        s.total += 1
        s.bySig.set(sig, (s.bySig.get(sig) ?? 0) + 1)
        laterFailures += 1
      }
    }
    // a session without a failure says nothing about which failures were foretold, and with one session left there is no range
    return { sessions: [...bySession.values()].filter((x) => x.total > 0), laterFailures }
  }

  private static hitsIn(s: SessionFailures, top: Set<string>): number {
    let n = 0
    for (const [sig, count] of s.bySig) {
      if (top.has(sig)) n += count
    }
    return n
  }

  private static highestIndex(scores: OrderScore[]): number {
    let best = 0
    for (let i = 1; i < scores.length; i++) {
      if (scores[i]!.hit! > scores[best]!.hit!) best = i
    }
    return best
  }

  /** standard error of the hit share when resampling the later sessions 2,000 times */
  private static resampleError(hits: number[], totals: number[]): number {
    const n = totals.length
    const random = new Mulberry32(SEED)
    const values: number[] = []
    for (let r = 0; r < RESAMPLES; r++) {
      let num = 0
      let denom = 0
      for (let i = 0; i < n; i++) {
        const idx = Math.floor(random.next() * n)
        num += hits[idx]!
        denom += totals[idx]!
      }
      if (denom > 0) values.push(num / denom)
    }
    if (values.length < 2) return 0
    const mean = values.reduce((a, b) => a + b, 0) / values.length
    const variance = values.reduce((a, v) => a + (v - mean) * (v - mean), 0) / (values.length - 1)
    return Math.sqrt(variance)
  }

  private static text(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0
  }
}
