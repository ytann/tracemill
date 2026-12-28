import type { AxisId } from './axis-id'
import type { Grade } from './grade-rule'
import type { Scope } from './scope'
import type { SettledTasks } from './settled-tasks'
import type { TaskMode } from './task-mode'
import type { Trust } from './trust'
import type { Confirmation } from './work-confirmation'

export interface AxisScore {
  axis: AxisId
  raw: number | null
  /** 0-100, one decimal; null when dropped */
  score: number | null
  /** effective weight after renormalising; 0 when dropped */
  weight: number
  trust: Trust
  n: number
  floorApplied: boolean
  dropped: null | 'no-data' | 'not-in-mode'
  evidenceRefs: string[]
  judgeId: string | null
  /** set when dropped is 'no-data' and the measure gave a reason */
  missingReason?: string
  /** true on efficiency when it has a score: it compares you with your own usual */
  againstUsual?: true
  /** on success: who decided its tasks; absent when nothing but the logs was asked */
  settled?: SettledTasks
  /** on success: how many settled tasks were confirmed versus commit-only; set only when measured */
  confirmation?: Confirmation
}

export interface ScoreResult {
  scope: Scope
  mode: TaskMode
  /** null when no axis could be scored */
  composite: number | null
  grade: Grade | null
  /** set when the composite exists but no grade letter is given */
  gradeHeld?: 'unconfirmed' | 'success-not-measured'
  /** always the six, in AXIS_IDS order */
  axes: AxisScore[]
  weakest: AxisId | null
  earlyEstimate: boolean
  smallSample: boolean
  counts: { finishedTotal: number; neededTotal: number; inScope: number; neededScope: number }
  /** hover and composite notes, plain words */
  notes: string[]
  curveVersion: string
  /** '' when no axis is AI-judged */
  judgeId: string
  confidence: 'normal' | 'low'
  computedAt: number
  /** the user's own usual, for "vs your usual" only; null under 20 finished tasks; never part of the grade */
  vsUsual?: { composite: number | null; finishedTasks: number } | null
}
