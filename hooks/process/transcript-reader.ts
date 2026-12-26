import { CallHash } from './call-hash'
import { CommitExtractor } from './commit-extractor'
import { DecisionExtractor } from './decision-extractor'
import { ErrorKinds } from './error-kind'
import { EventLine } from './event'
import type { Actor, EventType, Outcome, ReadEvent, Tokens } from './event'
import { FrictionClassifier } from './friction-classifier'
import type { PromptTagger } from './prompt-tagger'
import { RequestWord } from './request-word'
import { TestCounter } from './test-counter'
import type { SignalNotes } from './signals/signal-notes'
import type { SignalSetting } from './signals/signal-setting'
import { TestReportReader } from './signals/test-report-reader'
import type { ThinkingProbe } from './signals/thinking-probe'

export interface ReaderOptions {
  sessionId: string
  tagger: PromptTagger
  actor: Actor
  intentMax: number
  sidechain?: boolean
  emitStart?: boolean
  /** what the hooks saw of each call; with these three absent the output is what it always was */
  notes?: SignalNotes
  signals?: SignalSetting
  probe?: ThinkingProbe
}

type Json = Record<string, unknown>

interface Message { id: string; ts: number; model?: string; tokens: Tokens; lastText?: string; calls: number; taken: boolean; thinkingChars: number; thinking?: string }
interface Pending { id: string; name: string; input: Json; ts: number; textIntent?: string; msg: Message }
interface Result { text: string; isError: boolean; ts: number }
interface LastCall { failed: boolean; raw_tool: string; head: string; paths: string }

const KNOWN = new Set(['assistant', 'user', 'system', 'derived-from'])
const AGENTS = new Set(['Agent', 'Task'])
const HANDOFF = /^HANDOFF(-AUTO)?\.md$/
const AGENT_ID = /agentId:\s*([a-z0-9]+)/
const SKIPPED_PROMPT = /^(<system-reminder|<local-command|<command-|\[Request interrupted)/
const COMMAND_PROMPT = /^<command-[\s\S]*?<command-name>\/?([^<\s]+)<\/command-name>/
const PATH_KEYS = ['file_path', 'path', 'notebook_path']
// path-like words in a shell command (a heredoc or redirect writes files without a file tool); the words only, never what is written
const COMMAND_PATH = /(?:^|[\s=<>'"])((?:~|\.{0,2})?\/?[\w.@+-]+(?:\/[\w.@+-]+)*\.(?:tsx?|jsx?|mjs|cjs|py|md|json|ya?ml|toml|sh|css|html|sql|rs|go|java|kt))(?=$|[\s'"<>;|&)])/g
const PATHS_MAX = 10
const INTERRUPTED = /^\[Request interrupted by user/

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const zeros = (): Tokens => ({ input: 0, output: 0, cache_read: 0, cache_write: 0 })
const num = (v: unknown): number => (typeof v === 'number' ? v : 0)
const tokensOf = (u: unknown): Tokens =>
  isObject(u)
    ? { input: num(u.input_tokens), output: num(u.output_tokens), cache_read: num(u.cache_read_input_tokens), cache_write: num(u.cache_creation_input_tokens) }
    : zeros()
const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.flatMap((b) => (isObject(b) && typeof b.text === 'string' ? [b.text] : [])).join('\n')
      : ''

export class TranscriptReader {
  readonly warnings: string[] = []
  /** lines that are no JSON */
  badLines = 0
  private buffer = ''
  private open: Message | null = null
  private readonly finalized = new Set<string>()
  private readonly pending = new Map<string, Pending>()
  private started = false
  private restartPending = false
  private restartSeen = false
  private last: LastCall | undefined
  private lastModelTs: number | undefined
  private interruptPending = false

  constructor(private readonly opts: ReaderOptions) {}

  feed(chunk: string): ReadEvent[] {
    const parts = (this.buffer + chunk).split('\n')
    this.buffer = parts.pop() ?? ''
    const out: ReadEvent[] = []
    for (const part of parts) this.handle(part, out)
    return out
  }

  flush(): ReadEvent[] {
    const out: ReadEvent[] = []
    const rest = this.buffer
    this.buffer = ''
    this.handle(rest, out)
    this.finalize(out)
    for (const p of this.pending.values()) this.call(p, null, out)
    this.pending.clear()
    return out
  }

  private handle(raw: string, out: ReadEvent[]): void {
    const line = raw.replace(/\r$/, '')
    if (line.trim() === '') return
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      this.badLines += 1
      this.warn('bad line')
      return
    }
    if (!isObject(parsed) || typeof parsed.type !== 'string' || !KNOWN.has(parsed.type)) return
    const type = parsed.type
    // real derived-from lines carry no timestamp: the restart is stamped by the next timed line
    if (type === 'derived-from' && parsed.timestamp === undefined) {
      if (!this.restartSeen && TranscriptReader.isClear(parsed)) this.restartPending = true
      return
    }
    const ts = typeof parsed.timestamp === 'string' ? Date.parse(parsed.timestamp) : NaN
    if (Number.isNaN(ts) || !TranscriptReader.valid(type, parsed)) {
      this.warn(`bad shape: ${type}`)
      return
    }
    if (!this.started) {
      this.started = true
      if (this.opts.emitStart !== false) out.push({ ...this.event('session_start', 'start', ts, this.opts.actor, ''), ...this.opts.notes?.forSessionStart() })
    }
    if (this.restartPending) {
      this.restartPending = false
      this.restartSeen = true
      out.push({ ...this.event('context_loss', `restart-${ts}`, ts, this.opts.actor, ''), context_loss_kind: 'restart' })
    }
    if (type === 'assistant') this.assistant(parsed, ts, out)
    else if (type === 'user') this.user(parsed, ts, out)
    else if (type === 'system') this.system(parsed, ts, out)
    else this.derived(parsed, ts, out)
    if (type === 'assistant' || (type === 'user' && TranscriptReader.hasResult(parsed))) this.lastModelTs = ts
  }

  private static hasResult(o: Json): boolean {
    const content = (o.message as Json).content
    return Array.isArray(content) && content.some((b) => isObject(b) && b.type === 'tool_result')
  }

  private static commandPaths(command: string): string[] {
    return [...command.matchAll(COMMAND_PATH)].map((m) => m[1]!).filter((p) => p.length <= 200)
  }

  private static isClear(o: Json): boolean {
    return Array.isArray(o.sessions) && o.sessions.some((s) => isObject(s) && s.via === 'clear')
  }

  private static valid(type: string, o: Json): boolean {
    if (type === 'assistant') return isObject(o.message) && typeof o.message.id === 'string'
    if (type === 'user') return isObject(o.message) && typeof o.uuid === 'string'
    if (type === 'system') return typeof o.uuid === 'string'
    return true
  }

  private assistant(o: Json, ts: number, out: ReadEvent[]): void {
    const msg = o.message as Json
    const id = msg.id as string
    if (this.finalized.has(id)) return
    let m = this.open
    if (!m || m.id !== id) {
      this.finalize(out)
      m = { id, ts, tokens: zeros(), calls: 0, taken: false, thinkingChars: 0 }
      this.open = m
    }
    if (typeof msg.model === 'string') m.model = msg.model
    if (isObject(msg.usage)) m.tokens = tokensOf(msg.usage)
    const content = Array.isArray(msg.content) ? msg.content : []
    for (const block of content) {
      if (!isObject(block)) continue
      if (block.type === 'text' && typeof block.text === 'string') m.lastText = block.text
      if (block.type === 'thinking') this.thought(m, block)
      if (block.type === 'tool_use' && typeof block.id === 'string' && typeof block.name === 'string') {
        m.calls += 1
        const input = isObject(block.input) ? block.input : {}
        this.pending.set(block.id, { id: block.id, name: block.name, input, ts, textIntent: m.lastText, msg: m })
      }
    }
  }

  private thought(m: Message, block: Json): void {
    const { probe, signals } = this.opts
    probe?.seen()
    const text = typeof block.thinking === 'string' ? block.thinking : ''
    m.thinkingChars += text.length
    if (signals?.thinking && text !== '') m.thinking = m.thinking === undefined ? text : `${m.thinking}\n${text}`
    probe?.text(text.trim() !== '', signals?.thinking === true)
  }

  private user(o: Json, ts: number, out: ReadEvent[]): void {
    const content = (o.message as Json).content
    this.finalize(out)
    if (Array.isArray(content) && content.some((b) => isObject(b) && b.type === 'tool_result')) {
      for (const b of content) {
        if (!isObject(b) || b.type !== 'tool_result' || typeof b.tool_use_id !== 'string') continue
        const p = this.pending.get(b.tool_use_id)
        if (!p) continue
        this.pending.delete(b.tool_use_id)
        this.call(p, { text: textOf(b.content), isError: b.is_error === true, ts }, out)
      }
      return
    }
    if (o.isMeta === true || this.opts.sidechain) return
    const text = textOf(content)
    const slash = COMMAND_PROMPT.exec(text.trimStart())?.[1]
    if (slash) {
      out.push({ ...this.event('user_prompt', o.uuid as string, ts, this.opts.actor, `/${slash}`), raw_tool: 'Command', command_head: slash, ...this.promptSignals(ts) })
      return
    }
    if (SKIPPED_PROMPT.test(text.trimStart())) {
      const head = text.trimStart()
      if (this.opts.signals?.timing && INTERRUPTED.test(head) && !head.includes('for tool use')) this.interruptPending = true
      return
    }
    const word = RequestWord.beyond(text, this.opts.intentMax)
    out.push({
      ...this.event('user_prompt', o.uuid as string, ts, this.opts.actor, EventLine.cut(text, this.opts.intentMax)),
      prompt_tag: this.opts.tagger.tag(text),
      ...(word === '' ? {} : { request_word: word }),
      ...this.promptSignals(ts),
    })
  }

  /** the delay since the model's last line, and whether the user interrupted before this prompt */
  private promptSignals(ts: number): Partial<ReadEvent> {
    if (!this.opts.signals?.timing) return {}
    const delay = this.lastModelTs === undefined ? -1 : ts - this.lastModelTs
    const interrupted = this.interruptPending
    this.interruptPending = false
    return { ...(delay >= 0 ? { response_delay_ms: delay } : {}), ...(interrupted ? { interrupted: true as const } : {}) }
  }

  private system(o: Json, ts: number, out: ReadEvent[]): void {
    this.finalize(out)
    if (o.subtype !== 'compact_boundary') return
    const trigger = isObject(o.compactMetadata) && typeof o.compactMetadata.trigger === 'string' ? o.compactMetadata.trigger : ''
    out.push({
      ...this.event('context_loss', o.uuid as string, ts, this.opts.actor, `compaction (${trigger})`),
      context_loss_kind: 'compaction',
    })
  }

  private derived(o: Json, ts: number, out: ReadEvent[]): void {
    this.finalize(out)
    if (this.restartSeen || !TranscriptReader.isClear(o)) return
    this.restartSeen = true
    out.push({ ...this.event('context_loss', `restart-${ts}`, ts, this.opts.actor, ''), context_loss_kind: 'restart' })
  }

  private finalize(out: ReadEvent[]): void {
    const m = this.open
    if (!m) return
    this.open = null
    this.finalized.add(m.id)
    if (m.calls > 0) return
    const intent = EventLine.cut(m.lastText ?? '', this.opts.intentMax)
    out.push({ ...this.event('model_turn', m.id, m.ts, this.actorFor(m.model), intent), ...this.take(m) })
  }

  private call(p: Pending, result: Result | null, out: ReadEvent[]): void {
    const { input, ts, msg } = p
    const isAgent = AGENTS.has(p.name)
    const text = result?.text ?? ''
    const counts = p.name === 'Bash' && result ? TestCounter.count(text) : null
    const failed = result !== null && (result.isError || (counts?.failed ?? 0) > 0)
    const status: Outcome['status'] = result === null ? 'unknown' : failed ? 'fail' : 'ok'
    const outcome: Outcome = counts ? { status, tests_passed: counts.passed, tests_failed: counts.failed } : { status }
    const command = p.name === 'Bash' && typeof input.command === 'string' ? input.command : ''
    const skill = p.name === 'Skill' && typeof input.skill === 'string' ? input.skill : ''
    const head = command ? EventLine.commandHead(command) : skill
    const sub = command ? EventLine.commandSub(command) : ''
    const description = typeof input.description === 'string' ? input.description : ''
    const intent = EventLine.cut(p.textIntent ?? (p.name === 'Bash' || isAgent ? description : ''), this.opts.intentMax)
    const actor = this.actorFor(msg.model)
    const fromTools = PATH_KEYS.flatMap((k) => (typeof input[k] === 'string' ? [input[k] as string] : []))
    const fromCommand = p.name === 'Bash' && typeof input.command === 'string' ? TranscriptReader.commandPaths(input.command) : []
    const paths = [...new Set([...fromTools, ...fromCommand])].slice(0, PATHS_MAX)
    const main = {
      ...this.event(isAgent ? 'agent_spawn' : 'tool_call', p.id, ts, actor, intent),
      raw_tool: p.name,
      command_head: head,
      command_sub: sub,
      file_paths: paths,
      outcome,
      ...this.take(msg),
      duration_ms: result ? result.ts - ts : 0,
      ...(failed && !isAgent ? { error_kind: ErrorKinds.of(text, (counts?.failed ?? 0) > 0) } : {}),
      ...this.callSignals(p, result, text),
    }
    if (isAgent) {
      const agentType = typeof input.subagent_type === 'string' ? input.subagent_type : 'general-purpose'
      out.push({
        ...main,
        actor: { ...actor, agent_type: agentType },
        agent_task: EventLine.cut(description, this.opts.intentMax),
        agent_id: AGENT_ID.exec(text)?.[1] ?? '',
      })
    } else {
      out.push({ ...main, call_hash: CallHash.of(p.name, input) })
    }
    if (result?.isError) {
      const kind = FrictionClassifier.classify(true, text)
      if (kind) out.push({ ...this.event('friction', `${p.id}:err`, result.ts, actor, ''), outcome: { status: 'fail' }, friction_kind: kind })
    }
    if (isAgent) return
    if (p.name === 'AskUserQuestion' && result) {
      DecisionExtractor.questions(input).forEach((q, i) => {
        out.push({
          ...this.event('decision', `${p.id}:q${i}`, ts, actor, EventLine.cut(q.question, this.opts.intentMax)),
          decision: { question: q.question, options: q.options, choice: DecisionExtractor.choice(q, text, this.opts.intentMax) },
        })
      })
    }
    // a commit is often one step of a chain: `git add -A && git commit -qm ...`
    if (p.name === 'Bash' && result && command) {
      CommitExtractor.commits(command, text, result.isError).forEach((sha, i) => {
        const id = i === 0 ? `${p.id}:commit` : `${p.id}:commit${i + 1}`
        out.push({ ...this.event('commit', id, ts, actor, intent), raw_tool: 'Bash', command_head: 'git', command_sub: 'commit', commit_sha: sha })
      })
    }
    const filePath = typeof input.file_path === 'string' ? input.file_path : ''
    if ((p.name === 'Write' || p.name === 'Edit') && HANDOFF.test(filePath.split('/').pop() ?? '')) {
      out.push({ ...this.event('context_loss', `${p.id}:handoff`, ts, actor, ''), context_loss_kind: 'handoff' })
    }
    const key = paths.join('\n')
    const prev = this.last
    if (prev?.failed && prev.raw_tool === p.name && prev.head === head && prev.paths === key) {
      out.push({ ...this.event('friction', `${p.id}:retry`, ts, actor, ''), friction_kind: 'retry' })
    }
    this.last = { failed, raw_tool: p.name, head, paths: key }
  }

  /** hands a message's tokens, and the signals that belong with them, to the one event that carries them */
  private take(m: Message): Pick<ReadEvent, 'tokens'> & Partial<ReadEvent> {
    if (m.taken) return { tokens: zeros() }
    m.taken = true
    const s = this.opts.signals
    if (!s) return { tokens: m.tokens }
    const t = m.tokens
    const counted = t.input > 0 || t.output > 0 || t.cache_read > 0 || t.cache_write > 0
    return {
      tokens: t,
      ...(s.cache && counted ? { cache_hit: t.cache_read > 0 } : {}),
      ...(m.thinkingChars > 0 ? { thinking_chars: m.thinkingChars } : {}),
      ...(s.thinking && m.thinking ? { thinking: EventLine.cut(m.thinking, this.opts.intentMax) } : {}),
    }
  }

  private callSignals(p: Pending, result: Result | null, text: string): Partial<ReadEvent> {
    const { signals, notes } = this.opts
    if (!signals && !notes) return {}
    const out: Partial<ReadEvent> = {}
    if (signals?.mcp && p.name.startsWith('mcp__')) {
      const server = p.name.split('__')[1]
      if (server) out.mcp_server = server
    }
    if (signals?.tests && p.name === 'Bash' && result) {
      const report = TestReportReader.parse(text)
      if (report) out.test_report = report
    }
    return { ...out, ...notes?.forCall(p.id, result && { isError: result.isError, text: result.text, ts: result.ts }) }
  }

  private actorFor(model: string | undefined): Actor {
    return model === undefined ? this.opts.actor : { ...this.opts.actor, model }
  }

  private event(type: EventType, src: string, ts: number, actor: Actor, intent: string): ReadEvent {
    return {
      id: `${this.opts.sessionId}:${src}`,
      ts,
      session_id: this.opts.sessionId,
      event_type: type,
      raw_tool: '',
      command_head: '',
      command_sub: '',
      file_paths: [],
      actor,
      intent,
      outcome: { status: 'ok' },
      tokens: zeros(),
      duration_ms: 0,
      commit_sha: '',
    }
  }

  private warn(message: string): void {
    if (!this.warnings.includes(message)) this.warnings.push(message)
  }
}
