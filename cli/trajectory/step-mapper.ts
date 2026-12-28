import { EventLine, type ProcessEvent } from '../../hooks/process/event'
import { SignalColumns } from './signal-columns'
import type { StepRow } from './step-row'
import type { StepContent, StepSignals } from './step-signals'

/** files kept per step; the step table keeps at most this many (see SqliteTrajectoryStore) */
const FILES_MAX = 10
const NAME_MAX = 100
/** text fields are redacted and cut to this many code points (EventLine.cut) */
const TEXT_MAX = 200

/** redacts and cuts a text field from a log; a secret never reaches the row */
const text = (s: string | undefined): string => EventLine.cut(s ?? '', TEXT_MAX)

/** maps one parsed event to the step row it is stored as */
export class StepMapper {
  static fromEvent(e: ProcessEvent, srcFile: string, srcOffset: number): StepRow {
    const signals = StepMapper.signalsOf(e)
    return {
      id: e.id,
      case_name: e.case ?? '',
      session_id: e.session_id ?? '',
      task_id: e.task_id ?? '',
      ts: e.ts ?? 0,
      stage: e.stage ?? '',
      event_type: e.event_type ?? '',
      tool: text(e.raw_tool),
      cmd_head: text(e.command_head),
      cmd_sub: e.command_sub ?? '',
      outcome: e.outcome?.status ?? 'unknown',
      tokens_in: e.tokens?.input ?? 0,
      tokens_out: e.tokens?.output ?? 0,
      cache_read: e.tokens?.cache_read ?? 0,
      cache_write: e.tokens?.cache_write ?? 0,
      duration_ms: e.duration_ms ?? 0,
      actor_kind: e.actor?.kind ?? '',
      agent_type: text(e.actor?.agent_type),
      model: text(e.actor?.model),
      friction_kind: e.friction_kind ?? '',
      failure_mode_id: '',
      commit_sha: e.commit_sha ?? '',
      src_file: srcFile,
      src_offset: srcOffset,
      ...(e.call_hash ? { call_hash: e.call_hash } : {}),
      files: (e.file_paths ?? []).slice(0, FILES_MAX).map(text),
      ...(signals ? { signals } : {}),
    }
  }

  /** the signal values of an event; undefined when every value would be its default */
  static signalsOf(e: ProcessEvent): StepSignals | undefined {
    const s = SignalColumns.defaults()
    const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)
    const name = (v: unknown): string => (typeof v === 'string' ? EventLine.cut(v, NAME_MAX) : '')
    const content: StepContent[] = []
    const text = (kind: StepContent['kind'], v: unknown): void => {
      if (typeof v === 'string') content.push({ kind, text: EventLine.cut(v, TEXT_MAX) })
    }
    if (e.permission) {
      s.perm_by = e.permission.by
      s.perm_answer = e.permission.answer
      s.perm_delay_ms = num(e.permission.delay_ms)
      text('rule', e.permission.rule)
    }
    if (e.hook_decision) {
      s.hook_name = name(e.hook_decision.hook)
      s.hook_decision = e.hook_decision.decision
      text('hook_reason', e.hook_decision.reason)
    }
    s.mcp_server = name(e.mcp_server)
    s.cache_hit = e.cache_hit === true ? 1 : e.cache_hit === false ? 2 : 0
    s.response_delay_ms = num(e.response_delay_ms)
    s.interrupted = e.interrupted === true ? 1 : 0
    if (e.test_report) {
      s.test_framework = name(e.test_report.framework)
      s.tests_passed = num(e.test_report.passed)
      s.tests_failed = num(e.test_report.failed)
      s.tests_skipped = num(e.test_report.skipped)
    } else if (e.outcome?.tests_passed !== undefined || e.outcome?.tests_failed !== undefined) {
      s.tests_passed = num(e.outcome.tests_passed)
      s.tests_failed = num(e.outcome.tests_failed)
    }
    s.thinking_chars = num(e.thinking_chars)
    text('thinking', e.thinking)
    s.content = content
    const { content: _c, ...values } = s
    const base = SignalColumns.defaults() as unknown as Record<string, unknown>
    const changed = Object.entries(values).some(([k, v]) => v !== base[k])
    return changed || content.length > 0 ? s : undefined
  }
}
