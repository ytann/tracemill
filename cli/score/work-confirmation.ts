import type { TaskFacts } from './task-facts'
import type { Settlement } from './task-settler'

export interface Confirmation {
  confirmed: number
  commitOnly: number
}

/** counts finished, settled tasks confirmed by a test, mark, judge or failure against those resting on a commit alone */
export class WorkConfirmation {
  /** finished tasks that were settled: `commitOnly` = value 1, settled by 'logs', and task.finalTests !== 'pass'; every other settled task (0, a mark, a judge, a passing last test) is `confirmed` */
  static of(tasks: TaskFacts[], settle: (t: TaskFacts) => Settlement): Confirmation {
    let confirmed = 0
    let commitOnly = 0
    for (const task of tasks) {
      if (!task.finished) continue
      const s = settle(task)
      if (s.value === null) continue
      if (s.value === 1 && s.by === 'logs' && task.finalTests !== 'pass') commitOnly++
      else confirmed++
    }
    return { confirmed, commitOnly }
  }

  /** true when commitOnly > confirmed. A majority, the same rule as SuccessMeasure.oneSided; no picked threshold */
  static missing(c: Confirmation): boolean {
    return c.commitOnly > c.confirmed
  }
}
