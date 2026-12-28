import { ErrorKinds } from '../../hooks/process/error-kind'
import type { FileStore } from '../../hooks/process/file-store'
import { GuardFile, type LiveGuard } from '../../hooks/process/guard/guard-file'
import { GuardRecorder } from '../../hooks/process/guard/guard-recorder'
import { LiveGuards } from '../../hooks/process/guard/live-guards'
import { LogGuard } from '../../hooks/log-guard'
import { AgyCall } from './agy-call'
import { AgyCase } from './agy-case'
import { AgyGuardLog, type AgyNote } from './agy-guard-log'

type Answer = Record<string, unknown>
type Payload = Record<string, unknown>
type Pending = Extract<AgyNote, { t: 'pending' }>

export interface AgyLiveDeps { home: string; pipelineDir: string; files: FileStore; now: () => number; /** in a lab run the user's own rules stay out; the log guard stays */ lab?: boolean }

/** one conversation's rules and notes, for one hook */
interface Turn { rules: LiveGuards; log: AgyGuardLog; record: GuardRecorder; past: AgyNote[] }

const AGENT = 'agy'

/**
 * The user's live rules in agy, the same ones hooks/register.tsx runs in Claude Code. agy starts a process per hook,
 * so what the rules remember is read from the conversation's notes. It only ever tightens: {} changes nothing.
 */
export class AgyLiveGuard {
  constructor(private readonly deps: AgyLiveDeps) {}

  /** what the hook prints for one payload. A fault must never stop or allow a call: it prints {} */
  async answer(stdin: string): Promise<Answer> {
    try {
      const payload = JSON.parse(stdin) as Payload
      if (payload.hookEventName === 'PreToolUse') return await this.before(payload)
      if (payload.hookEventName === 'PostToolUse') await this.after(payload)
      if (payload.hookEventName === 'PreInvocation') return await this.say(payload)
      return {}
    } catch {
      return {}
    }
  }

  /** counts the calls that were asked about and never ran: agy sends no PostToolUse for those */
  async flush(payload: Payload): Promise<void> {
    const turn = await this.open(payload)
    if (turn !== null) await this.settle(turn)
  }

  private async before(payload: Payload): Promise<Answer> {
    const call = AgyCall.of(payload.toolCall)
    if (call === null) return {}
    const refused = LogGuard.mayTouch(call.tool, call.input) ? new LogGuard(this.deps.home).check(call.tool, call.input) : null
    if (refused !== null) return { decision: 'deny', reason: refused }
    const turn = await this.open(payload)
    if (turn === null) return {}
    const said = turn.rules.before(call.tool, call.input, AGENT)
    if (said.deny !== null) {
      // the refusal stands whether or not it can be counted
      await turn.record.add(this.deps.now(), call.tool, said.fired, null).catch(() => undefined)
      return { decision: 'deny', reason: said.deny }
    }
    try {
      for (const text of said.hints) await turn.log.add({ t: 'hint', text })
      if (said.fired.length > 0) await turn.log.add({ t: 'pending', id: call.id, tool: call.tool, fired: said.fired })
    } catch {
      // not counted and not hinted, but a question below is still asked
    }
    // plain "ask" is skipped for a command the user once always-allowed; a rule that asks must ask
    return said.ask === null ? {} : { decision: 'force_ask', reason: said.ask }
  }

  private async after(payload: Payload): Promise<void> {
    const call = AgyCall.of(payload.toolCall)
    const turn = call === null ? null : await this.open(payload)
    if (call === null || turn === null) return
    const ok = call.outcome(payload.error, payload.result)
    const text = [payload.error, payload.result].filter((v): v is string => typeof v === 'string' && v !== '').join('\n')
    const error = ok === false ? ErrorKinds.of(text, false) : undefined
    if (ok !== null) await turn.log.add({ t: 'ran', calls: turn.rules.after(call.tool, call.input, AGENT, ok, error) })
    const waiting = AgyLiveGuard.waiting(turn.past).find((p) => p.id === call.id)
    if (waiting === undefined) return
    await turn.log.add({ t: 'done', id: waiting.id })
    await turn.record.add(this.deps.now(), waiting.tool, waiting.fired, ok, error)
  }

  /** before the model is called again: the hints not said yet go to it, as a tool's context does in Claude Code */
  private async say(payload: Payload): Promise<Answer> {
    const turn = await this.open(payload)
    if (turn === null) return {}
    await this.settle(turn)
    const from = turn.past.map((n) => n.t).lastIndexOf('said') + 1
    const hints = [...new Set(turn.past.slice(from).flatMap((n) => (n.t === 'hint' ? [n.text] : [])))]
    if (hints.length === 0) return {}
    await turn.log.add({ t: 'said' })
    return { injectSteps: hints.map((text) => ({ systemMessage: { systemMessage: text } })) }
  }

  private async settle(turn: Turn): Promise<void> {
    for (const p of AgyLiveGuard.waiting(turn.past)) {
      await turn.log.add({ t: 'done', id: p.id })
      await turn.record.add(this.deps.now(), p.tool, p.fired, null)
    }
  }

  /** null when no rule is switched on for the project: then nothing is read or written */
  private async open(payload: Payload): Promise<Turn | null> {
    if (this.deps.lab === true) return null
    const { conversationId, workspacePaths, cwd } = payload
    if (typeof conversationId !== 'string' || conversationId === '') return null
    const name = AgyCase.name((Array.isArray(workspacePaths) ? workspacePaths[0] : undefined) ?? cwd)
    const guards: LiveGuard[] = GuardFile.parse(await this.deps.files.read(GuardFile.path(this.deps.pipelineDir, name)))
    if (guards.length === 0) return null
    const rules = new LiveGuards(guards)
    const log = new AgyGuardLog(this.deps.files, this.deps.pipelineDir, name, conversationId)
    const past = await log.read()
    for (const n of past) if (n.t === 'ran') rules.remember(AGENT, n.calls)
    return { rules, log, past, record: new GuardRecorder(this.deps.files, this.deps.pipelineDir, name, `agy-${conversationId}`) }
  }

  private static waiting(past: AgyNote[]): Pending[] {
    const done = new Set(past.flatMap((n) => (n.t === 'done' ? [n.id] : [])))
    return past.filter((n): n is Pending => n.t === 'pending' && !done.has(n.id))
  }
}
