import { EventLine } from '../../hooks/process/event'
import type { Actor, ContextLossKind, Outcome, ReadEvent, Tokens } from '../../hooks/process/event'
import type { PromptTagger } from '../../hooks/process/prompt-tagger'
import { Redactor } from '../../hooks/process/redactor'
import { TestCounter } from '../../hooks/process/test-counter'
import type { Adapted, HarnessAdapter } from './harness-adapter'

const LINE_MAX_BYTES = 2 * 1024 * 1024
const INTENT_MAX = 200
const PATH_MAX = 10
const PATH_CHARS = 300
const WORD_MAX = 60
const AMOUNT_MAX = 1e12
const MAX_STEP_DURATION_MS = 120_000
const TS_MAX = 4102444800000
const MODEL = /^[A-Za-z0-9._:/-]{1,80}$/
const SESSION = /^[A-Za-z0-9_-]{1,80}$/
const TOOL = /^[A-Za-z0-9_.:-]{1,60}$/
const USER_REQUEST_RE = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i
const ADDITIONAL_META_RE = /<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi

const TOOL_MAP = new Map<string, string>([
  ['read_file', 'Read'],
  ['write_file', 'Write'],
  ['edit_file', 'Edit'],
  ['run_command', 'Bash'],
  ['search_web', 'WebSearch'],
  ['invoke_subagent', 'Agent'],
])

interface RawToolCall {
  name: string
  args: Record<string, unknown>
}

interface PendingCall {
  event: ReadEvent
  isGitCommit: boolean
  isTestRun: boolean
  ts: number
  model?: string
}

/** Reads an Antigravity (`agy`) CLI `transcript.jsonl` into normalized ReadEvent records. */
export class AgyAdapter implements HarnessAdapter {
  private readonly sessionId: string

  constructor(private readonly tagger: PromptTagger, rawSessionId = 'session') {
    const clean = AgyAdapter.safeSession(rawSessionId)
    this.sessionId = `agy-${clean}`
  }

  read(text: string): Adapted {
    const events: ReadEvent[] = []
    const pending: PendingCall[] = []
    let lines = 0
    let skipped = 0
    let prevTs: number | null = null
    let lastModel: string | undefined
    let seq = 0

    const nextId = (kind: string, ts: number): string => `${this.sessionId}:${kind}-${ts}-${seq++}`

    for (const row of text.split('\n')) {
      if (row.trim() === '') continue
      lines++
      const o = AgyAdapter.parseObject(row)
      if (o === null) {
        skipped++
        continue
      }
      const ts = AgyAdapter.time(o.created_at)
      if (ts === null) {
        skipped++
        continue
      }
      const deltaMs = prevTs === null ? 0 : Math.min(MAX_STEP_DURATION_MS, Math.max(0, ts - prevTs))
      const type = typeof o.type === 'string' ? o.type : ''

      if (type === 'USER_INPUT') {
        const prompt = AgyAdapter.extractPrompt(o.content)
        events.push({
          id: nextId('prompt', ts),
          ts,
          session_id: this.sessionId,
          event_type: 'user_prompt',
          raw_tool: '',
          command_head: '',
          command_sub: '',
          file_paths: [],
          actor: { kind: 'main' },
          intent: EventLine.cut(prompt, INTENT_MAX),
          outcome: { status: 'ok' },
          tokens: AgyAdapter.zeroTokens(),
          duration_ms: 0,
          commit_sha: '',
          harness: 'agy',
          prompt_tag: this.tagger.tag(prompt),
        })
        pending.length = 0
      } else if (type === 'PLANNER_RESPONSE') {
        const model = AgyAdapter.named(o.model, MODEL) ? o.model : lastModel
        if (model !== undefined) lastModel = model
        const actor: Actor = model === undefined ? { kind: 'main' } : { kind: 'main', model }
        const tokens: Tokens = {
          input: AgyAdapter.amount(o.input_tokens),
          output: AgyAdapter.amount(o.output_tokens),
          cache_read: AgyAdapter.amount(o.cache_read_tokens),
          cache_write: 0,
        }
        events.push({
          id: nextId('model_turn', ts),
          ts,
          session_id: this.sessionId,
          event_type: 'model_turn',
          raw_tool: '',
          command_head: '',
          command_sub: '',
          file_paths: [],
          actor,
          intent: '',
          outcome: { status: 'ok' },
          tokens,
          duration_ms: deltaMs,
          commit_sha: '',
          harness: 'agy',
        })
        pending.length = 0
        const calls = AgyAdapter.toolCalls(o.tool_calls)
        for (const tc of calls) {
          const mapped = AgyAdapter.mapTool(tc.name, tc.args)
          const isSpawn = tc.name === 'invoke_subagent'
          const agentLabel = isSpawn ? AgyAdapter.agentId(tc.args) : undefined
          const ev: ReadEvent = {
            id: nextId(isSpawn ? 'agent_spawn' : 'tool_call', ts),
            ts,
            session_id: this.sessionId,
            event_type: isSpawn ? 'agent_spawn' : 'tool_call',
            raw_tool: mapped.rawTool,
            command_head: mapped.commandHead,
            command_sub: mapped.commandSub,
            file_paths: mapped.filePaths,
            actor,
            intent: mapped.intent,
            outcome: { status: 'unknown' },
            tokens: AgyAdapter.zeroTokens(),
            duration_ms: 0,
            commit_sha: '',
            harness: 'agy',
            ...(agentLabel !== undefined ? { agent_id: agentLabel } : {}),
          }
          events.push(ev)
          pending.push({ event: ev, isGitCommit: mapped.isGitCommit, isTestRun: mapped.isTestRun, ts, model })
        }
      } else if (type === 'GENERIC') {
        const result = pending.shift()
        if (result) {
          result.event.outcome = AgyAdapter.outcome(o, result.isTestRun)
          result.event.duration_ms = Math.min(MAX_STEP_DURATION_MS, Math.max(0, ts - result.ts))
          if (result.isGitCommit && result.event.outcome.status === 'ok') {
            events.push({
              id: nextId('commit', ts),
              ts,
              session_id: this.sessionId,
              event_type: 'commit',
              raw_tool: 'Bash',
              command_head: 'git',
              command_sub: 'commit',
              file_paths: [],
              actor: result.model === undefined ? { kind: 'main' } : { kind: 'main', model: result.model },
              intent: 'git commit',
              outcome: { status: 'ok' },
              tokens: AgyAdapter.zeroTokens(),
              duration_ms: 0,
              commit_sha: '',
              harness: 'agy',
            })
          }
        }
      } else if (type === 'CHECKPOINT') {
        events.push({
          id: nextId('context_loss', ts),
          ts,
          session_id: this.sessionId,
          event_type: 'context_loss',
          raw_tool: '',
          command_head: '',
          command_sub: '',
          file_paths: [],
          actor: lastModel === undefined ? { kind: 'main' } : { kind: 'main', model: lastModel },
          intent: '',
          outcome: { status: 'ok' },
          tokens: AgyAdapter.zeroTokens(),
          duration_ms: 0,
          commit_sha: '',
          harness: 'agy',
          context_loss_kind: 'compaction' as ContextLossKind,
        })
      } else if (type === '') {
        skipped++
        continue
      }

      prevTs = ts
    }

    const sessions = new Map<string, ReadEvent[]>()
    if (events.length > 0) sessions.set(this.sessionId, events)
    return { sessions, lines, skipped }
  }

  private static parseObject(row: string): Record<string, unknown> | null {
    if (EventLine.bytes(row) > LINE_MAX_BYTES) return null
    try {
      const raw: unknown = JSON.parse(row)
      return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
    } catch {
      return null
    }
  }

  private static safeSession(raw: string): string {
    const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 72)
    return SESSION.test(cleaned) && Redactor.text(cleaned) === cleaned ? cleaned : 'session'
  }

  private static extractPrompt(raw: unknown): string {
    if (typeof raw !== 'string') return ''
    const match = USER_REQUEST_RE.exec(raw)
    if (match) return match[1]!.trim()
    return raw.replace(ADDITIONAL_META_RE, '').trim()
  }

  private static toolCalls(raw: unknown): RawToolCall[] {
    if (!Array.isArray(raw)) return []
    const out: RawToolCall[] = []
    for (const item of raw) {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) continue
      const o = item as Record<string, unknown>
      if (typeof o.name !== 'string' || o.name.trim() === '') continue
      const args = typeof o.args === 'object' && o.args !== null && !Array.isArray(o.args)
        ? (o.args as Record<string, unknown>)
        : {}
      out.push({ name: o.name, args: Object.fromEntries(Object.entries(args).map(([k, v]) => [k, AgyAdapter.decoded(v)])) })
    }
    return out
  }

  /** agy stores each argument as a JSON string; a long one is cut and no longer parses, so only its opening quote is dropped */
  private static decoded(v: unknown): unknown {
    if (typeof v !== 'string' || !v.startsWith('"')) return v
    try {
      const parsed: unknown = JSON.parse(v)
      return typeof parsed === 'string' ? parsed : v
    } catch {
      return v.slice(1)
    }
  }

  private static mapTool(name: string, args: Record<string, unknown>): {
    rawTool: string
    commandHead: string
    commandSub: string
    filePaths: string[]
    intent: string
    isGitCommit: boolean
    isTestRun: boolean
  } {
    if (name === 'call_mcp_tool') {
      const server = AgyAdapter.named(args.ServerName, TOOL) ? args.ServerName : ''
      const tool = AgyAdapter.named(args.ToolName, TOOL) ? args.ToolName : ''
      const mcp = server && tool ? `mcp__${server}__${tool}` : 'mcp'
      return { rawTool: mcp, commandHead: '', commandSub: '', filePaths: [], intent: '', isGitCommit: false, isTestRun: false }
    }
    const rawTool = TOOL_MAP.get(name) ?? (AgyAdapter.named(name, TOOL) ? name : 'other')
    const filePaths = AgyAdapter.paths(args.Path)
    let commandHead = ''
    let commandSub = ''
    let intent = ''
    let isGitCommit = false
    let isTestRun = false

    if (name === 'run_command') {
      const cmd = typeof args.CommandLine === 'string' ? args.CommandLine : ''
      if (cmd !== '') {
        commandHead = AgyAdapter.clean(EventLine.commandHead(cmd))
        commandSub = AgyAdapter.clean(EventLine.commandSub(cmd))
        isGitCommit = /\bgit\s+commit\b/.test(cmd)
        isTestRun = /\b(?:bun|npm|pnpm|yarn|npx)\s+test\b|\b(?:pytest|vitest|jest)\b|\b(?:go|cargo)\s+test\b/.test(cmd)
      }
      if (typeof args.toolSummary === 'string') intent = EventLine.cut(args.toolSummary, INTENT_MAX)
    } else if (name === 'invoke_subagent' && typeof args.Role === 'string') {
      intent = EventLine.cut(args.Role, INTENT_MAX)
    }

    return { rawTool, commandHead, commandSub, filePaths, intent, isGitCommit, isTestRun }
  }

  private static agentId(args: Record<string, unknown>): string | undefined {
    const raw = typeof args.Role === 'string' ? args.Role : typeof args.TypeName === 'string' ? args.TypeName : ''
    const clean = raw.replace(/[^A-Za-z0-9_-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
    return clean && Redactor.text(clean) === clean ? clean : undefined
  }

  private static outcome(o: Record<string, unknown>, isTestRun: boolean): Outcome {
    const counts = isTestRun && typeof o.content === 'string' ? TestCounter.count(o.content) : null
    const extra = counts ? { tests_passed: counts.passed, tests_failed: counts.failed } : {}
    if (counts && counts.failed > 0) return { status: 'fail', ...extra }
    if (o.status === 'ERROR' || o.error !== undefined) return { status: 'fail', ...extra }
    if (typeof o.exit_code === 'number') return { status: o.exit_code === 0 ? 'ok' : 'fail', ...extra }
    if (o.status === 'DONE') return { status: 'ok', ...extra }
    return { status: 'unknown', ...extra }
  }

  private static time(v: unknown): number | null {
    const ms = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN
    return Number.isFinite(ms) && ms > 0 && ms <= TS_MAX ? ms : null
  }

  private static named(v: unknown, shape: RegExp): v is string {
    return typeof v === 'string' && shape.test(v) && Redactor.text(v) === v
  }

  private static clean(v: string): string {
    return v.length <= WORD_MAX && Redactor.text(v) === v ? v : ''
  }

  private static amount(v: unknown): number {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= AMOUNT_MAX ? v : 0
  }

  private static zeroTokens(): Tokens {
    return { input: 0, output: 0, cache_read: 0, cache_write: 0 }
  }

  private static paths(v: unknown): string[] {
    if (typeof v !== 'string') return []
    const cleaned = v.trim().replace(/^["']+|["']+$/g, '')
    if (cleaned === '') return []
    return [EventLine.cut(cleaned, PATH_CHARS)].slice(0, PATH_MAX)
  }
}
