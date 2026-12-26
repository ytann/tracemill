import type { ActivityMapper } from '../../hooks/process/activity-map'
import type { ProcessEvent } from '../../hooks/process/event'
import type { TaskVerdict } from '../judge/task-judge-input'
import type { TokenGoals } from './token-goals'

/** what the measure needs; a task id is `<session>/<task>` everywhere */
export interface TokenEfficiencyInput {
  events: ProcessEvent[]
  /** session id to its git branch, for sessions whose own log does not say */
  sessionBranches?: Record<string, string>
  /** the user's own marks on whole tasks, by task id */
  marks?: Record<string, TaskVerdict>
  /** what the user named, left out or put back */
  saved?: TokenGoals
  /** the user's step mapping, to know a test run; the standard one when absent */
  mapper?: ActivityMapper
}
