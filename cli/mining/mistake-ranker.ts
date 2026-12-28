import type { StepRate } from './step-failure-rate'

export type MistakeOrder = 'seen' | 'rate' | 'expected'

/** sorts step rates by failure count, smoothed rate, or expected failures per task */
export class MistakeRanker {
  /** 'seen': occurrences (as now). 'rate': smoothed rate. 'expected': smoothed rate x tries per task. Ties: signature order */
  static rank(rates: StepRate[], tasks: number, order: MistakeOrder): StepRate[] {
    return [...rates].sort((a, b) => {
      const diff = MistakeRanker.score(b, tasks, order) - MistakeRanker.score(a, tasks, order)
      if (diff !== 0) return diff
      return a.signature < b.signature ? -1 : a.signature > b.signature ? 1 : 0
    })
  }

  private static score(r: StepRate, tasks: number, order: MistakeOrder): number {
    if (order === 'seen') return r.failed
    if (order === 'rate') return r.smoothed
    return tasks > 0 ? r.smoothed * (r.tries / tasks) : 0
  }
}
