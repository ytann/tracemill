import type { AxisId } from './axis-id'
import type { SettledTasks } from './settled-tasks'
import type { Trust } from './trust'
import type { Confirmation } from './work-confirmation'

export interface AxisMeasureResult {
  axis: AxisId
  /** null when n is 0 */
  raw: number | null
  /** finished tasks that had a value */
  n: number
  trust: Trust
  /** 'step:<id>', at most 20 */
  evidenceRefs: string[]
  /** false means: leave this axis out */
  enough: boolean
  /** set when a judge's answers count: trust 'ai-judged', or 'counted' when the judge decided only some of the tasks */
  judgeId: string | null
  /** plain words why the axis has no value; set by a measure that knows the cause */
  missingReason?: string
  /** success only: who decided its tasks; absent when nothing but the logs was asked */
  settled?: SettledTasks
  /** success only: how many settled tasks were confirmed versus commit-only; set only when measured */
  confirmation?: Confirmation
  /** reliability only: finished tasks where the log cannot show repeated steps; absent when there are none */
  repeatsUnseen?: number
}
