import { ERROR_KINDS, type ErrorKind } from './error-kind'
import { Harness } from './harness'
import { Redactor } from './redactor'
import { RequestWord } from './request-word'

export const SCHEMA_VERSION = 1

export type EventType = 'tool_call' | 'stage_move' | 'decision' | 'user_prompt' | 'context_loss' | 'friction' | 'commit' | 'agent_spawn' | 'agent_return' | 'session_start' | 'session_end' | 'model_turn'
export type PromptTag = 'new_request' | 'approval' | 'correction'
export type ContextLossKind = 'compaction' | 'handoff' | 'restart'
export type FrictionKind = 'permission_denial' | 'hook_block' | 'tool_error' | 'retry'

export interface Actor { kind: 'main' | 'agent'; agent_id?: string; agent_type?: string; model?: string }
export interface Tokens { input: number; output: number; cache_read: number; cache_write: number }
export interface Outcome { status: 'ok' | 'fail' | 'unknown'; tests_passed?: number; tests_failed?: number }
export interface Permission { by: 'rule' | 'hook' | 'mode'; answer: 'allow' | 'deny' | 'unknown'; delay_ms: number; rule?: string }
export interface HookDecision { hook: string; decision: 'allow' | 'ask' | 'deny'; reason?: string }
export interface TestReport { framework: string; passed: number; failed: number; skipped: number }

export interface ProcessEvent {
  v: number                    // SCHEMA_VERSION
  id: string                   // `${session_id}:${sourceId}`; sourceId is a tool_use id, a record uuid, or `${kind}-${ts}`; deterministic
  ts: number                   // epoch ms
  run_id: string; session_id: string; task_id: string; case: string; stage: string
  event_type: EventType
  raw_tool: string             // '' when not a tool event
  command_head: string         // see EventLine.commandHead for Bash; the name for a Skill call or a slash command; else ''
  command_sub: string          // see EventLine.commandSub; '' when none
  file_paths: string[]         // paths only, at most 10
  actor: Actor
  intent: string               // at most 200 code points
  outcome: Outcome
  tokens: Tokens               // zeros when unknown
  duration_ms: number          // 0 when unknown
  commit_sha: string           // '' unless event_type is commit
  harness?: string             // absent means claude-code; read it with Harness.of
  source: 'live' | 'backfill'
  approximate: boolean
  agent_id?: string            // on agent_spawn and agent_return: the child agent. Events inside a run carry it in actor.agent_id
  agent_task?: string; parent_event_id?: string; agent_calls?: number; agent_span_ms?: number
  decision?: { question: string; options: string[]; choice: string }
  prompt_tag?: PromptTag
  context_loss_kind?: ContextLossKind
  friction_kind?: FrictionKind
  permission?: Permission          // on a tool_call whose permission was asked
  hook_decision?: HookDecision     // on a tool_call whose verdict a hook decided
  mcp_server?: string              // on a tool_call whose raw_tool is mcp__<server>__<tool>
  error_kind?: ErrorKind           // on a failed tool_call: why it failed, one word; never the error text
  call_hash?: string               // on a tool_call: CallHash of its tool and arguments; tells the same call from another, holds no text
  cache_hit?: boolean              // on the event that carries a message's tokens: cache_read > 0
  response_delay_ms?: number       // on user_prompt: ms since the model's last line
  interrupted?: true               // on user_prompt: the user interrupted the turn before this prompt
  request_word?: string            // on a user_prompt cut short: the word after the cut that says what work is asked, from the list in RequestWord
  git_branch?: string              // on session_start
  test_report?: TestReport         // on a tool_call whose output is a test summary
  thinking_chars?: number          // on the event that carries a message's tokens: length of its thinking text
  thinking?: string                // same event, only when signals.thinking is on; redacted, at most intentMax code points
}

/** What a reader produces; EventEnricher (task 06) adds the rest. */
export type ReadEvent = Omit<ProcessEvent, 'v' | 'run_id' | 'task_id' | 'case' | 'stage' | 'source' | 'approximate'>

const LINE_MAX_BYTES = 4000
const PATHS_MAX = 10
const PATHS_SHRUNK = 3
const INTENT_SHRUNK = 80
const OPTIONS_SHRUNK = 4
const SKIPPED_PREFIX = new Set(['sudo', 'env', 'time'])
const SIGNAL_KEYS = ['permission', 'hook_decision', 'mcp_server', 'error_kind', 'call_hash', 'cache_hit', 'response_delay_ms', 'interrupted', 'request_word', 'git_branch', 'test_report', 'thinking_chars', 'thinking'] as const
const NAME_MAX = 100
/** the shape of CallHash; anything else could be text */
const CALL_HASH = /^[0-9a-f]{16}$/
/** the year 2100; a later time is a damaged line */
const TS_MAX = 4102444800000

export class EventLine {
  static serialize(e: ProcessEvent, intentMax = 200): string {
    const intent = EventLine.cut(e.intent, intentMax)
    const short = EventLine.cut(e.intent, INTENT_SHRUNK)
    const asked = EventLine.redacted(e.decision)
    const decision = asked && { ...asked, options: asked.options.slice(0, OPTIONS_SHRUNK) }
    e = { ...e, decision: asked, ...(e.agent_task === undefined ? {} : { agent_task: Redactor.text(e.agent_task) }) }
    e = EventLine.withSignals(e, intentMax)
    e = {
      ...e,
      // `_` is a word character, so a key after `mcp__` has no word boundary: each part is redacted alone
      raw_tool: (e.raw_tool ?? '').split('__').map((part) => Redactor.text(part)).join('__'),
      command_head: Redactor.text(e.command_head ?? ''),
      file_paths: (e.file_paths ?? []).map((path) => Redactor.text(path)),
      actor: EventLine.named(e.actor),
    }
    const first: ProcessEvent = { ...e, intent, file_paths: e.file_paths.slice(0, PATHS_MAX) }
    const attempts: ProcessEvent[] = [
      first,
      EventLine.withoutFreeText(first),
      { ...e, intent, file_paths: e.file_paths.slice(0, PATHS_SHRUNK) },
      { ...e, intent: short, file_paths: e.file_paths.slice(0, PATHS_SHRUNK) },
      { ...e, intent: short, file_paths: e.file_paths.slice(0, PATHS_SHRUNK), decision },
    ]
    const line = attempts.map((a) => JSON.stringify(a)).find((l) => EventLine.bytes(l) <= LINE_MAX_BYTES)
    return line ?? JSON.stringify(attempts[attempts.length - 1])
  }

  /** the new signal fields, each kept only when its shape is right; text redacted and cut */
  static signalFields(o: Record<string, unknown>, intentMax: number): Partial<ProcessEvent> {
    const out: Record<string, unknown> = {}
    const str = (v: unknown): v is string => typeof v === 'string'
    const nat = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
    const parts = (v: string): string => v.split('__').map((part) => Redactor.text(part)).join('__')
    const p = o.permission
    if (EventLine.plain(p) && ['rule', 'hook', 'mode'].includes(p.by as string) && ['allow', 'deny', 'unknown'].includes(p.answer as string) && nat(p.delay_ms) && (p.rule === undefined || str(p.rule))) {
      out.permission = { by: p.by, answer: p.answer, delay_ms: p.delay_ms, ...(str(p.rule) ? { rule: EventLine.cut(p.rule, intentMax) } : {}) }
    }
    const h = o.hook_decision
    if (EventLine.plain(h) && str(h.hook) && ['allow', 'ask', 'deny'].includes(h.decision as string) && (h.reason === undefined || str(h.reason))) {
      out.hook_decision = { hook: parts(h.hook), decision: h.decision, ...(str(h.reason) ? { reason: EventLine.cut(h.reason, intentMax) } : {}) }
    }
    if (str(o.mcp_server)) out.mcp_server = parts(o.mcp_server)
    if (ERROR_KINDS.includes(o.error_kind as ErrorKind)) out.error_kind = o.error_kind as ErrorKind
    if (str(o.call_hash) && CALL_HASH.test(o.call_hash)) out.call_hash = o.call_hash
    if (typeof o.cache_hit === 'boolean') out.cache_hit = o.cache_hit
    if (nat(o.response_delay_ms)) out.response_delay_ms = o.response_delay_ms
    if (o.interrupted === true) out.interrupted = true
    if (RequestWord.kindOf(o.request_word) !== null) out.request_word = o.request_word
    if (str(o.git_branch)) out.git_branch = EventLine.cut(o.git_branch, NAME_MAX)
    const t = o.test_report
    if (EventLine.plain(t) && str(t.framework) && nat(t.passed) && nat(t.failed) && nat(t.skipped)) {
      out.test_report = { framework: EventLine.cut(t.framework, NAME_MAX), passed: t.passed, failed: t.failed, skipped: t.skipped }
    }
    if (nat(o.thinking_chars)) out.thinking_chars = o.thinking_chars
    if (str(o.thinking)) out.thinking = EventLine.cut(o.thinking, intentMax)
    return out as Partial<ProcessEvent>
  }

  private static plain(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
  }

  private static withSignals(e: ProcessEvent, intentMax: number): ProcessEvent {
    const rest = { ...e } as Record<string, unknown>
    for (const key of SIGNAL_KEYS) delete rest[key]
    return { ...rest, ...EventLine.signalFields(e as unknown as Record<string, unknown>, intentMax) } as unknown as ProcessEvent
  }

  /** the free text of the signals goes first when a line is too long */
  private static withoutFreeText(e: ProcessEvent): ProcessEvent {
    const { thinking: _t, ...rest } = e
    const out: ProcessEvent = rest
    if (out.permission) { const { rule: _r, ...p } = out.permission; out.permission = p }
    if (out.hook_decision) { const { reason: _h, ...d } = out.hook_decision; out.hook_decision = d }
    return out
  }

  /** the names in an actor come from a log, so they are redacted like any other text */
  private static named(actor: Actor | undefined): Actor {
    const { model, agent_type } = actor ?? {}
    return {
      ...(actor ?? { kind: 'main' }),
      ...(model === undefined ? {} : { model: Redactor.text(model) }),
      ...(agent_type === undefined ? {} : { agent_type: Redactor.text(agent_type) }),
    }
  }

  static parse(line: string): ProcessEvent | null {
    let raw: unknown
    try {
      raw = JSON.parse(line)
    } catch {
      return null
    }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
    const o = raw as Record<string, unknown>
    if (typeof o.id !== 'string' || typeof o.ts !== 'number' || !(o.ts >= 0 && o.ts <= TS_MAX) || typeof o.event_type !== 'string' || typeof o.session_id !== 'string') return null
    const tokens = (typeof o.tokens === 'object' && o.tokens !== null ? o.tokens : {}) as Partial<Tokens>
    const outcome = (typeof o.outcome === 'object' && o.outcome !== null ? o.outcome : { status: 'unknown' }) as Outcome
    const actor = EventLine.actorOf(o.actor)
    // spread first, then drop a harness that is not a plain name
    const { harness, ...kept } = o
    const rest: Record<string, unknown> = { ...kept }
    for (const key of SIGNAL_KEYS) delete rest[key]
    return {
      ...rest,
      ...(Harness.valid(harness) ? { harness } : {}),
      v: typeof o.v === 'number' ? o.v : 0,
      id: o.id,
      ts: o.ts,
      run_id: typeof o.run_id === 'string' ? o.run_id : '',
      session_id: o.session_id,
      task_id: typeof o.task_id === 'string' ? o.task_id : '',
      case: typeof o.case === 'string' ? o.case : '',
      stage: typeof o.stage === 'string' ? o.stage : '',
      event_type: o.event_type,
      raw_tool: typeof o.raw_tool === 'string' ? o.raw_tool : '',
      command_head: typeof o.command_head === 'string' ? o.command_head : '',
      command_sub: typeof o.command_sub === 'string' && Redactor.text(o.command_sub) === o.command_sub ? o.command_sub : '',
      file_paths: Array.isArray(o.file_paths) ? o.file_paths.filter((p): p is string => typeof p === 'string') : [],
      actor,
      intent: typeof o.intent === 'string' ? Redactor.text(o.intent) : '',
      ...(typeof o.agent_task === 'string' ? { agent_task: Redactor.text(o.agent_task) } : {}),
      ...(o.decision ? { decision: EventLine.redacted(o.decision as ProcessEvent['decision']) } : {}),
      outcome,
      tokens: { input: EventLine.amount(tokens.input), output: EventLine.amount(tokens.output), cache_read: EventLine.amount(tokens.cache_read), cache_write: EventLine.amount(tokens.cache_write) },
      duration_ms: typeof o.duration_ms === 'number' ? o.duration_ms : 0,
      commit_sha: typeof o.commit_sha === 'string' ? o.commit_sha : '',
      source: o.source === 'backfill' ? 'backfill' : 'live',
      approximate: o.approximate === true,
      ...EventLine.signalFields(o, 200),
    } as ProcessEvent
  }

  static commandHead(command: string): string {
    return EventLine.split(command).head
  }

  static commandSub(command: string): string {
    const { head, args } = EventLine.split(command)
    const sub = (head === 'python' || head === 'python3') && args.includes('-m')
      ? args[args.indexOf('-m') + 1]
      : args.find((a) => !a.startsWith('-'))
    return sub && /^[a-z][a-z0-9:_-]{0,20}$/.test(sub) && Redactor.text(sub) === sub ? sub : ''
  }

  static cut(text: string, max: number): string {
    // redacted first: a cut could leave a part of a key that no shape matches
    return Array.from(Redactor.text(text)).slice(0, max).join('')
  }

  private static split(command: string): { head: string; args: string[] } {
    let rest = command.trim()
    const cd = /^cd\s+\S+\s*(?:&&|;)\s*/
    while (cd.test(rest)) rest = rest.replace(cd, '')
    const words = rest.split(/\s+/).filter(Boolean)
    let i = 0
    while (i < words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]) || SKIPPED_PREFIX.has(words[i]))) i++
    const word = words[i]
    if (word === undefined) return { head: '', args: [] }
    return { head: word.split('/').pop() ?? '', args: words.slice(i + 1) }
  }

  private static amount(n: unknown): number {
    return typeof n === 'number' && Number.isFinite(n) ? n : 0
  }

  private static actorOf(raw: unknown): Actor {
    if (typeof raw !== 'object' || raw === null) return { kind: 'main' }
    const kept = Object.entries(raw).filter(([, v]) => typeof v === 'string')
    return { kind: 'main', ...Object.fromEntries(kept) }
  }

  private static redacted(d: ProcessEvent['decision']): ProcessEvent['decision'] {
    if (!d) return d
    const clean = (v: unknown): string => Redactor.text(typeof v === 'string' ? v : '')
    return { question: clean(d.question), options: Array.isArray(d.options) ? d.options.map(clean) : [], choice: clean(d.choice) }
  }

  static bytes(text: string): number {
    let n = 0
    for (const ch of text) {
      const cp = ch.codePointAt(0) ?? 0
      n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4
    }
    return n
  }
}
