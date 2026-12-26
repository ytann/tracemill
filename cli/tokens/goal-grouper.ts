import { GoalNamer } from './goal-namer'
import type { Proof } from './proof-finder'
import type { TokenGoals } from './token-goals'
import type { TokenLog, TokenTask } from './token-log'

export interface TaskGroup {
  id: string
  /** '' until GoalNamer gives one */
  name: string
  /** null: tasks that reached no outcome and carry no name; they count for the project only */
  from: 'user' | 'branch' | 'outcome' | null
  tasks: TokenTask[]
}

const SHARED = new Set(['main', 'master', 'dev', 'develop', 'head', ''])

/**
 * Sorts tasks into goals: the ones the user named, then branches, then outcomes: the work from a request to its proof.
 * The recorder also starts a task at a new stage, a numbered agent or a resumed session. Nobody asked for something new there,
 * nor with "go" or "A", so such a task goes on with the goal before it.
 */
export class GoalGrouper {
  constructor(private readonly log: TokenLog, private readonly branches: Record<string, string>, private readonly saved: TokenGoals) {}

  /** the branch a session was on: what its own log says, else what was handed in */
  static branchesOf(log: TokenLog, given: Record<string, string> = {}): Record<string, string> {
    const out = { ...given }
    for (const e of log.events) if (e.git_branch !== undefined) out[e.session_id] = e.git_branch
    return out
  }

  /** `tasks`: the tasks on topic, in time order */
  group(tasks: TokenTask[], proofs: Map<string, Proof[]>): TaskGroup[] {
    const named = new Map(this.saved.goals.flatMap((g) => g.taskIds.map((id) => [id, g.name] as const)))
    const groups = new Map<string, TaskGroup>()
    const open = new Map<string, TokenTask[]>()
    const closed = new Map<string, TaskGroup>()
    const put = (id: string, name: string, from: TaskGroup['from'], list: TokenTask[]): void => {
      const have = groups.get(id)
      if (have) have.tasks.push(...list)
      else groups.set(id, { id, name, from, tasks: [...list] })
    }
    for (const task of tasks) {
      const goal = named.get(task.id)
      const branch = this.branches[task.sessionId] ?? ''
      if (goal !== undefined) put(`user:${goal}`, goal, 'user', [task])
      else if (!SHARED.has(branch.toLowerCase())) put(`branch:${branch}`, branch, 'branch', [task])
      else {
        const before = closed.get(task.sessionId)
        if (before !== undefined && !open.has(task.sessionId) && GoalNamer.request([task], this.log) === null) {
          before.tasks.push(task)
          continue
        }
        const run = open.get(task.sessionId) ?? []
        run.push(task)
        open.set(task.sessionId, run)
        if (!proofs.has(task.id)) continue
        put(`outcome:${run[0]!.id}`, '', 'outcome', run)
        closed.set(task.sessionId, groups.get(`outcome:${run[0]!.id}`)!)
        open.delete(task.sessionId)
      }
    }
    for (const [session, run] of open) put(`open:${session}`, '', null, run)
    return [...groups.values()]
  }
}
