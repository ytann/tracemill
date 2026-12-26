import { PromptReader } from './prompt-reader'
import { StepKind } from './step-kind'
import type { TokenLog } from './token-log'

/**
 * The steps a correction turned down: everything between the person's prompt before it and the correction.
 * When nothing was made in between, the "no" is an answer in a discussion, and discussion on topic is part of the work.
 */
export class RejectedWork {
  static find(log: TokenLog): Set<number> {
    const out = new Set<number>()
    const spans: { session: string; from: number; to: number }[] = []
    for (const [session, prompts] of log.prompts) {
      prompts.forEach((to, k) => {
        if (PromptReader.rejects(log.events[to]!)) spans.push({ session, from: prompts[k - 1] ?? -1, to })
      })
    }
    for (const { session, from, to } of spans) {
      const span: number[] = []
      let made = false
      for (let i = from + 1; i < to; i++) {
        const e = log.events[i]!
        if (e.session_id !== session) continue
        // an agent started before the prompt was working on something else
        const start = e.parent_event_id === undefined ? undefined : log.place.get(e.parent_event_id)
        if (start === undefined || start > from) {
          span.push(i)
          made ||= StepKind.makes(e)
        }
      }
      if (made) for (const i of span) out.add(i)
    }
    return out
  }
}
