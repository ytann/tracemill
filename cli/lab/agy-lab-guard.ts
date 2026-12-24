import { appendFileSync, readFileSync } from 'node:fs'

import { GuardFile } from '../../hooks/process/guard/guard-file'
import { LiveGuards } from '../../hooks/process/guard/live-guards'
import { AgyCall } from '../agy/agy-call'

type Obj = Record<string, unknown>
/** what one hook process leaves for the next: a call that ran, a hint to say, or that the hints were said */
type Note = { kind: 'ran'; tool: string; input: Obj; ok: boolean } | { kind: 'hint'; text: string } | { kind: 'said' }

/** the rule file `lab run` writes; `none` and any other value mean no rule */
const RULES = /\/rules-[\w-]+\.json$/

/** the guard under test inside an agy lab run. agy starts a new process for every hook, so what happened is kept in a file beside the rules */
export class AgyLabGuard {
  constructor(private readonly path: string) {}

  /** what the hook prints for one payload; {} changes nothing */
  answer(stdin: string): Obj {
    if (!RULES.test(this.path)) return {}
    try {
      const payload = JSON.parse(stdin) as Obj
      const notes = `${this.path}.${String(payload.conversationId).replace(/[^A-Za-z0-9_-]/g, '-')}.jsonl`
      const past = AgyLabGuard.read(notes)
      if (payload.hookEventName === 'PreInvocation') return AgyLabGuard.say(past, notes)
      const call = AgyCall.of(payload.toolCall)
      if (call === null) return {}
      if (payload.hookEventName === 'PostToolUse') {
        const ok = call.outcome(payload.error, payload.result)
        if (ok !== null) AgyLabGuard.note(notes, { kind: 'ran', tool: call.tool, input: call.input, ok })
        return {}
      }
      const rules = new LiveGuards(GuardFile.parse(readFileSync(this.path, 'utf8')))
      for (const n of past) if (n.kind === 'ran') rules.after(n.tool, n.input, 'agy', n.ok)
      const decision = rules.before(call.tool, call.input, 'agy')
      for (const text of decision.hints) AgyLabGuard.note(notes, { kind: 'hint', text })
      return decision.deny === null ? {} : { decision: 'deny', reason: decision.deny }
    } catch {
      // a hook must not break the run
      return {}
    }
  }

  private static say(past: Note[], notes: string): Obj {
    const waiting = past.slice(past.map((n) => n.kind).lastIndexOf('said') + 1).flatMap((n) => (n.kind === 'hint' ? [n.text] : []))
    if (waiting.length === 0) return {}
    AgyLabGuard.note(notes, { kind: 'said' })
    return { injectSteps: [...new Set(waiting)].map((text) => ({ systemMessage: { systemMessage: text } })) }
  }

  private static read(path: string): Note[] {
    try {
      return readFileSync(path, 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Note)
    } catch {
      return []
    }
  }

  private static note(path: string, note: Note): void {
    appendFileSync(path, `${JSON.stringify(note)}\n`, { mode: 0o600 })
  }
}
