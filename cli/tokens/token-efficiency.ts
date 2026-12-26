/** where one output token went; every counted token has exactly one */
export type TokenUse =
  | 'reached'      // a trace in the log links it to an outcome that was proven and stood
  | 'wasted'       // did not reach it; the reason says why
  | 'unproven'     // nothing in the log links it to a proven outcome, or says that it was in vain
  | 'aside'        // off the project's topic: left out of the figure, in both parts of the fraction

export type WasteReason = 'failed' | 'repeated' | 'redone' | 'corrected' | 'dropped'
export type ProofKind = 'mark' | 'commit' | 'tests' | 'approval'

export interface TokenTally {
  reached: number
  wasted: Record<WasteReason, number>
  unproven: number
  aside: number
}

export interface GoalTokens {
  id: string
  /** a branch name, the user's own goal name, or the first words of the request that started it */
  name: string
  from: 'user' | 'branch' | 'outcome'
  proof: ProofKind | null
  tally: TokenTally
  /** reached / counted, 0 to 1, where counted = reached + wasted + unproven: the least it can be. null when nothing was counted */
  low: number | null
  /** (reached + unproven) / counted: the most it can be */
  high: number | null
  taskIds: string[]
  /** short id a person can type for `--goal`, unique in the project, e.g. "g3" */
  key?: string
  /** first and last time of its steps, epoch ms */
  since?: number
  until?: number
  /** the units of work with the most unproven tokens, largest first, at most 5 */
  unproven?: { stepId: string; taskId: string; name: string; tokens: number }[]
  /** the calls that wasted most, largest first, at most 5 */
  worst: { stepId: string; taskId: string; reason: WasteReason; tokens: number }[]
}

/** output tokens only: what the model wrote. Re-read context is not output and is not in here. */
export interface TokenEfficiency {
  method: 1
  project: GoalTokens
  /** largest first; the tasks that belong to no goal are in `project` only */
  goals: GoalTokens[]
  /** the tasks that belong to no goal, as one row, so that goals + rest = project; null when there are none */
  rest?: GoalTokens | null
  /** how much proof the log holds: says why a range is wide */
  proofs?: { commits: number; countedTestPasses: number; approvals: number; marks: number }
  /** tasks left out as off topic, so the user can put one back */
  aside: { taskId: string; name: string; tokens: number; by: 'user' | 'rule' }[]
  /** tasks looked at, and how many of them had output tokens recorded; without them the figure is "not measured" */
  tasks: { total: number; measured: number }
}
