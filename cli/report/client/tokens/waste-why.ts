import { FailureEcho } from '../../../../hooks/process/failure-echo'
import type { ProcessEvent } from '../../../../hooks/process/event'
import type { WasteReason } from '../../../tokens/token-efficiency'
import { PromptReader } from '../../../tokens/prompt-reader'
import { TOKEN_WORDS } from '../words/token-efficiency-words'

export interface WasteCause {
  text: string
  /** the step that decided it, and the words of its link */
  by: { stepId: string; label: string } | null
}

/** calls of one message are logged within a minute, its tokens on the first */
const ONE_MESSAGE_MS = 60_000

/** Finds in the log what made a step waste. What the log does not show is not claimed: then only the reason is said. */
export class WasteWhy {
  private readonly sessions = new Map<string, ProcessEvent[]>()

  constructor(events: ProcessEvent[], sessions: Set<string>) {
    for (const e of events) {
      if (!sessions.has(e.session_id)) continue
      const list = this.sessions.get(e.session_id)
      if (list) list.push(e)
      else this.sessions.set(e.session_id, [e])
    }
    for (const list of this.sessions.values()) list.sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  }

  of(step: ProcessEvent | undefined, reason: WasteReason): WasteCause {
    const W = TOKEN_WORDS.why
    const list = (step && this.sessions.get(step.session_id)) ?? []
    const at = step ? list.indexOf(step) : -1
    if (reason === 'dropped') return { text: W.dropped, by: null }
    if (reason === 'corrected') {
      const prompt = list.slice(at + 1).find((e) => PromptReader.isPerson(e))
      return { text: W.corrected, by: at >= 0 && prompt && PromptReader.rejects(prompt) ? { stepId: prompt.id, label: W.correctedBy(prompt.intent.replace(/\s+/g, ' ').trim()) } : null }
    }
    const calls = at < 0 ? [] : WasteWhy.message(list, at)
    if (reason === 'failed') {
      const kind = calls.find((e) => e.outcome.status === 'fail')?.error_kind
      return { text: W.failed(FailureEcho.reason(kind)), by: null }
    }
    if (reason === 'repeated') {
      for (const call of calls) {
        const before = list.slice(0, list.indexOf(call)).filter((e) => e.event_type === 'tool_call' && WasteWhy.lane(e) === WasteWhy.lane(call)).at(-1)
        if (before && WasteWhy.same(before, call)) return { text: W.repeated, by: { stepId: before.id, label: W.repeatedBy } }
      }
      return { text: W.repeated, by: null }
    }
    for (const call of calls) {
      const later = list.slice(list.indexOf(call) + 1).find((e) => e.raw_tool === 'Write' && e.outcome.status !== 'fail' && e.file_paths.some((p) => call.file_paths.includes(p)))
      if (later) {
        const file = later.file_paths.find((p) => call.file_paths.includes(p))!
        return { text: W.redone(file.split('/').pop() ?? file), by: { stepId: later.id, label: W.redoneBy } }
      }
    }
    return { text: W.redone(null), by: null }
  }

  /** the calls whose tokens are logged on the step: itself, then those of its message without a count of their own */
  private static message(list: ProcessEvent[], at: number): ProcessEvent[] {
    const first = list[at]!
    const out = [first]
    for (const e of list.slice(at + 1)) {
      if (e.ts - first.ts > ONE_MESSAGE_MS) break
      if (WasteWhy.lane(e) !== WasteWhy.lane(first)) continue
      if (e.tokens.output > 0 || e.event_type === 'user_prompt') break
      if (e.event_type === 'tool_call') out.push(e)
    }
    return out.filter((e) => e.event_type === 'tool_call' || e.event_type === 'agent_spawn')
  }

  private static same(a: ProcessEvent, b: ProcessEvent): boolean {
    const sign = (e: ProcessEvent): string => JSON.stringify([e.raw_tool, e.command_head, e.command_sub, [...e.file_paths].sort(), e.intent])
    return sign(a) === sign(b)
  }

  private static lane(e: ProcessEvent): string {
    return `${e.task_id}/${e.actor.agent_id ?? ''}`
  }
}
