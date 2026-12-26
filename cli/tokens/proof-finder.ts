import type { TaskVerdict } from '../judge/task-judge-input'
import { PromptReader } from './prompt-reader'
import { StepKind } from './step-kind'
import type { ProofKind } from './token-efficiency'
import type { TokenLog } from './token-log'

/** `at`: the last step the proof speaks for */
export interface Proof { at: number; kind: ProofKind }

const ORDER: ProofKind[] = ['mark', 'commit', 'tests', 'approval']

/** Finds what shows that a result stood: the user's mark, a commit, final tests that passed after a change, or the user's approval. */
export class ProofFinder {
  constructor(private readonly log: TokenLog, private readonly kinds: StepKind, private readonly rejected: Set<number>, private readonly marks: Record<string, TaskVerdict>) {}

  /** by task id; a task without a proof is not in it */
  find(): Map<string, Proof[]> {
    const out = new Map<string, Proof[]>()
    const add = (taskId: string, proof: Proof): void => {
      if (this.rejected.has(proof.at) || this.marks[taskId] === 'not_done') return
      const list = out.get(taskId)
      if (list) list.push(proof)
      else out.set(taskId, [proof])
    }
    for (const at of this.commits()) add(this.taskAt(at), { at, kind: 'commit' })
    for (const at of this.tests()) add(this.taskAt(at), { at, kind: 'tests' })
    for (const at of this.approvals()) add(this.taskAt(at), { at, kind: 'approval' })
    for (const task of this.log.tasks.values()) {
      if (this.marks[task.id] === 'done') (out.get(task.id) ?? out.set(task.id, []).get(task.id)!).push({ at: task.at.at(-1)!, kind: 'mark' })
    }
    return out
  }

  static best(proofs: Proof[]): ProofKind | null {
    return ORDER.find((kind) => proofs.some((p) => p.kind === kind)) ?? null
  }

  private taskAt(at: number): string {
    const e = this.log.events[at]!
    return `${e.session_id}/${e.task_id}`
  }

  /** a `git revert` takes back the commit before it */
  private commits(): number[] {
    const open = new Map<string, number[]>()
    this.log.events.forEach((e, i) => {
      if (e.event_type === 'commit') (open.get(e.session_id) ?? open.set(e.session_id, []).get(e.session_id)!).push(i)
      else if (StepKind.git(e, 'revert')) open.get(e.session_id)?.pop()
    })
    return [...open.values()].flat()
  }

  /** the last test result of a task, when it passed and the session had changed something before it */
  private tests(): number[] {
    const changed = new Set<string>()
    const last = new Map<string, { at: number; passed: boolean }>()
    this.log.events.forEach((e, i) => {
      const result = this.kinds.testResult(e)
      if (result !== null) {
        if (changed.has(e.session_id)) last.set(this.taskAt(i), { at: i, passed: result === 'pass' })
      } else if (this.kinds.changes(e)) changed.add(e.session_id)
    })
    return [...last.values()].filter((t) => t.passed).map((t) => t.at)
  }

  /** an approval speaks for the work between it and the prompt before; a bare yes only when files were edited, as it mostly answers a question */
  private approvals(): number[] {
    const out: number[] = []
    for (const [session, prompts] of this.log.prompts) {
      prompts.forEach((to, k) => {
        const word = PromptReader.accepts(this.log.events[to]!)
        if (word === null) return
        let at = -1
        let shown = false
        for (let i = (prompts[k - 1] ?? -1) + 1; i < to; i++) {
          const e = this.log.events[i]!
          if (e.session_id !== session || !StepKind.isWork(e)) continue
          at = i
          shown ||= word === 'said' ? StepKind.isCall(e) && e.outcome.status !== 'fail' : StepKind.isEdit(e)
        }
        if (shown) out.push(at)
      })
    }
    return out
  }
}
