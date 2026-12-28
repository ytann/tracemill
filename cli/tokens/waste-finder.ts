import type { TaskVerdict } from '../judge/task-judge-input'
import type { ProcessEvent } from '../../hooks/process/event'
import { TaskTags } from '../../hooks/process/analysis/task-tags'
import { RepeatedSteps } from '../score/repeated-steps'
import { PromptReader } from './prompt-reader'
import { StepKind } from './step-kind'
import type { WasteReason } from './token-efficiency'
import { TokenLog } from './token-log'

/** calls of one message are logged within seconds; a later call without tokens is one the log did not count */
const ONE_MESSAGE_MS = 60_000

/** Finds the steps of one goal that did not help it, and why; the first reason that fits is the one. */
export class WasteFinder {
  constructor(private readonly log: TokenLog, private readonly kinds: StepKind, private readonly rejected: Set<number>, private readonly marks: Record<string, TaskVerdict>) {}

  /** `at`: places of the goal's steps, in time order */
  find(at: number[]): Map<number, WasteReason> {
    const repeated = this.repeated(at)
    const redone = this.redone(at)
    const used = this.used(at)
    const why = (i: number): WasteReason | null => {
      const e = this.log.events[i]!
      if (this.kinds.failed(e)) return 'failed'
      if (repeated.has(i)) return 'repeated'
      if (this.rejected.has(i) && !(StepKind.isRead(e) && e.file_paths.some((p) => (used.get(p) ?? -1) > i))) return 'corrected'
      if (redone.has(i)) return 'redone'
      return this.marks[TaskTags.key(e)] === 'not_done' ? 'dropped' : null
    }
    const out = new Map<number, WasteReason>()
    for (const message of this.messages(at)) {
      // one message can hold several calls, and its tokens are logged on the first of them, or on the text before them:
      // they are wasted only when every call was
      const calls = message.filter((i) => StepKind.isCall(this.log.events[i]!))
      const reasons = (calls.length > 0 ? calls : message).map(why)
      if (reasons.every((r) => r !== null)) out.set(message[0]!, reasons[0]!)
    }
    return out
  }

  /** the model's messages, each as the places of its steps; the first carries the tokens */
  private messages(at: number[]): number[][] {
    const open = new Map<string, number[]>()
    const out: number[][] = []
    for (const i of at) {
      const e = this.log.events[i]!
      if (!StepKind.isWork(e) && TokenLog.output(e) === 0) continue
      const lane = WasteFinder.lane(e)
      const have = open.get(lane)
      if (have && TokenLog.output(e) === 0 && StepKind.isCall(e) && e.ts - this.log.events[have[0]!]!.ts <= ONE_MESSAGE_MS) have.push(i)
      else {
        const message = [i]
        open.set(lane, message)
        out.push(message)
      }
    }
    return out
  }

  /**
   * A log with a hash of each call's arguments can tell. An older one has only the tool, the command name and the files, and most such pairs are
   * different calls: there the model must also have described both the same way, and a click or a step that may have changed a file is never called a repeat.
   */
  private repeated(at: number[]): Set<number> {
    const out = new Set<number>()
    const lanes = new Map<string, { steps: RepeatedSteps; intent: string; changes: number }>()
    let changes = 0
    for (const i of at) {
      const e = this.log.events[i]!
      if (e.event_type !== 'tool_call') continue
      const lane = WasteFinder.lane(e)
      const have = lanes.get(lane) ?? { steps: new RepeatedSteps(), intent: '', changes: -1 }
      const hashed = e.call_hash !== undefined
      const key = hashed ? RepeatedSteps.key(e.raw_tool, e.call_hash) : RepeatedSteps.signature(e.raw_tool, e.command_head, e.command_sub, [...e.file_paths].sort().join('\u001f'))
      const same = have.steps.next(lane, key, this.kinds.failed(e))
      if (same && have.changes === changes && (hashed || (have.intent === e.intent && WasteFinder.told(e)))) out.add(i)
      if (StepKind.isEdit(e)) changes++
      lanes.set(lane, { steps: have.steps, intent: e.intent, changes })
    }
    return out
  }

  /** the log says enough about the call to compare it with another */
  private static told(e: ProcessEvent): boolean {
    if (e.raw_tool === 'Bash') return e.intent !== '' && (e.command_sub !== '' || (StepKind.isRead(e) && e.file_paths.length > 0))
    return StepKind.isRead(e) && e.file_paths.length > 0
  }

  /** edits of a file that was written anew later; a version that was committed first, or that the user then wanted different, had its use */
  private redone(at: number[]): Set<number> {
    const out = new Set<number>()
    const open = new Map<string, number[]>()
    for (const i of at) {
      const e = this.log.events[i]!
      if (e.event_type === 'commit' || PromptReader.newWish(e)) open.clear()
      if (this.rejected.has(i) || !StepKind.isEdit(e)) continue
      for (const path of e.file_paths) {
        if (StepKind.isWholeWrite(e)) {
          for (const old of open.get(path) ?? []) out.add(old)
          open.set(path, [i])
        } else (open.get(path) ?? open.set(path, []).get(path)!).push(i)
      }
    }
    return out
  }

  /** each file, and the last step that was not turned down and used it */
  private used(at: number[]): Map<string, number> {
    const out = new Map<string, number>()
    for (const i of at) if (!this.rejected.has(i)) for (const p of this.log.events[i]!.file_paths) out.set(p, i)
    return out
  }

  private static lane(e: ProcessEvent): string {
    return `${TaskTags.key(e)}/${e.actor.agent_id ?? ''}`
  }
}
