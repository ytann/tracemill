import type { TaskMode } from './task-mode'

/** the facts the measures need about one task; taskId is task.id (`<session_id>/<task_id>`) */
export interface TaskFacts {
  taskId: string
  sessionId: string
  project: string
  mode: TaskMode
  typeTag: string
  started: number
  ended: number
  /** the task counts toward the score: it reached a verified end, or it was real work (3+ steps) */
  finished: boolean
  /** reached a verified end (commit, or tests passing after the last failure); absent means yes */
  verified?: boolean
  outcome: 'corrected' | 'failing' | 'committed' | 'passed' | 'none'
  /** task.step_count */
  steps: number
  /** task.failed_steps */
  failedSteps: number
  /** identical to the counted step before it, and not failed */
  repeatedSteps: number
  /** the log holds no hash for some of the calls, so a repeat among them cannot be seen; absent means no */
  repeatsUnseen?: boolean
  /** distinct steps with failure_mode_id loop or rework */
  unfocusedSteps: number
  /** tokens_in + tokens_out, cache excluded */
  tokens: number
  /** task.active_ms (agent time) */
  durationMs: number
  /** task.corrections */
  corrections: number
  permissionPrompts: number
  questions: number
  /** git revert or git restore steps */
  reverts: number
  finalTests: 'pass' | 'fail' | 'none'
  /** the last test run ended ok but the log holds no count, so nobody can say whether the tests passed; absent means no */
  testsUnclear?: boolean
  /** the task's session has at least one user_prompt step */
  signalsRecorded: boolean
  /** the task's project has at least one commit step or counted test result, whole project */
  resultsRecorded?: boolean
  /** the task's project has at least one commit step, whole project */
  commitsRecorded?: boolean
  lastStepId: string
  /** step ids, each at most 20 */
  evidence: { failed: string[]; repeated: string[]; unfocused: string[]; prompts: string[]; permission: string[]; reverts: string[] }
}
