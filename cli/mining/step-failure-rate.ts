import type { Trace } from '../../hooks/process/analysis/trace-builder'
import { GuardCalls } from '../guards/guard-calls'
import { WilsonRange } from '../judge/wilson-range'
import { StepSignature } from './step-signature'

export interface StepRate { signature: string; tries: number; failed: number; rate: number; low: number; high: number; smoothed: number }

interface Counts { tries: number; failed: number }
interface Prior { a: number; b: number }

/** failure rate per step signature, smoothed toward the project's own beta-binomial fit */
export class StepFailureRates {
  /** calls with ok === null are left out. smoothed = (failed + a) / (tries + a + b), with a and b fitted to this project's own signatures by the method of moments (beta-binomial). When the fit is not possible (fewer than 2 signatures, or no spread beyond chance) smoothed is the project's pooled rate */
  static of(traces: Trace[]): Map<string, StepRate> {
    const counts = new Map<string, Counts>()
    let totalTries = 0
    let totalFailed = 0
    for (const t of traces) {
      for (const { event, call } of GuardCalls.of(t.events)) {
        const sig = StepSignature.of(event)
        if (sig === '' || call.ok === null) continue
        const c = counts.get(sig) ?? { tries: 0, failed: 0 }
        c.tries += 1
        totalTries += 1
        if (!call.ok) {
          c.failed += 1
          totalFailed += 1
        }
        counts.set(sig, c)
      }
    }
    const out = new Map<string, StepRate>()
    if (totalTries === 0) return out
    const pooled = totalFailed / totalTries
    const prior = StepFailureRates.fitPrior([...counts.values()], totalTries, pooled)
    for (const [signature, c] of counts) {
      const { low, high } = WilsonRange.of(c.failed, c.tries)
      const smoothed = prior === null ? pooled : (c.failed + prior.a) / (c.tries + prior.a + prior.b)
      out.set(signature, { signature, tries: c.tries, failed: c.failed, rate: c.failed / c.tries, low, high, smoothed })
    }
    return out
  }

  /** weighted method of moments (Kleinman 1973); null when the signatures cannot give a valid prior */
  private static fitPrior(list: Counts[], totalTries: number, pooled: number): Prior | null {
    const df = list.length - 1
    if (df < 1 || pooled <= 0 || pooled >= 1) return null
    let sumSq = 0
    let sumN2 = 0
    for (const c of list) {
      const diff = c.failed / c.tries - pooled
      sumSq += c.tries * diff * diff
      sumN2 += c.tries * c.tries
    }
    const spread = totalTries - sumN2 / totalTries - df
    if (spread <= 0) return null
    const rho = (sumSq / (pooled * (1 - pooled)) - df) / spread
    if (!Number.isFinite(rho) || rho <= 0 || rho >= 1) return null
    const strength = (1 - rho) / rho
    return { a: pooled * strength, b: (1 - pooled) * strength }
  }
}
