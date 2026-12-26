import type { GoalTokens, TokenEfficiency, TokenTally } from '../../../tokens/token-efficiency'
import { WASTE_REASONS } from './band-use'

/** What belongs to no goal, so that the features and this add up to the project. */
export class TokenRest {
  /** the engine's own row; for data without one, the project less its goals. null when nothing is left */
  static of(data: TokenEfficiency): GoalTokens | null {
    if (data.rest !== undefined) return data.rest
    const { project, goals } = data
    const less = (pick: (t: TokenTally) => number): number => Math.max(0, goals.reduce((n, g) => n - pick(g.tally), pick(project.tally)))
    const wasted = Object.fromEntries(WASTE_REASONS.map((r) => [r, less((t) => t.wasted[r])])) as TokenTally['wasted']
    const tally: TokenTally = { reached: less((t) => t.reached), unproven: less((t) => t.unproven), aside: 0, wasted }
    const counted = tally.reached + tally.unproven + Object.values(wasted).reduce((a, b) => a + b, 0)
    if (counted === 0) return null
    const inGoal = new Set(goals.flatMap((g) => g.taskIds))
    return {
      id: 'rest', name: '', from: 'outcome', proof: null, tally,
      low: tally.reached / counted, high: (tally.reached + tally.unproven) / counted,
      taskIds: project.taskIds.filter((t) => !inGoal.has(t)),
      worst: project.worst.filter((w) => !inGoal.has(w.taskId)),
      unproven: project.unproven?.filter((u) => !inGoal.has(u.taskId)),
    }
  }
}
