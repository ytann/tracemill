import type { ProcessEvent } from '../../hooks/process/event'
import { TaskTags } from '../../hooks/process/analysis/task-tags'

/** One stretch of work that hangs together: the main line of a task, or one run of a subagent. */
export class WorkUnit {
  /** places of its steps in TokenLog.events, in time order */
  readonly at: number[] = []
  /** the places where it used a file, and those where it may have changed it */
  readonly files = new Map<string, { used: number[]; changed: number[] }>()
  /** only talk: answers, questions, looking things up; nothing made, run or read in the project */
  talk = true
  /** a file is named somewhere, whether or not it can link */
  namesFiles = false

  constructor(readonly id: string, readonly taskId: string, readonly agentId: string | null) {}

  static idOf(e: ProcessEvent): string {
    return e.actor.agent_id === undefined ? TaskTags.key(e) : `${e.session_id}/agent:${e.actor.agent_id}`
  }

  touch(file: string, at: number, changed: boolean): void {
    let have = this.files.get(file)
    if (!have) this.files.set(file, (have = { used: [], changed: [] }))
    have.used.push(at)
    if (changed) have.changed.push(at)
  }
}
