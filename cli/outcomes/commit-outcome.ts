export type CiResult = 'passed' | 'failed' | 'other'
export type CommitState = 'in-branch' | 'taken-back' | 'not-in-branch' | 'unknown'

/** What happened to one recorded commit after it was made. */
export interface CommitOutcome {
  sha: string
  taskId: string
  ts: number
  state: CommitState
  revertedBy: string | null
  linesAdded: number | null
  linesLeft: number | null
  ci: CiResult | null
}
