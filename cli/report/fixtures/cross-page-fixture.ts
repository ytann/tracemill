import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { AppliedRule } from '../../../hooks/process/analysis/rule-effect'
import { DEFAULT_CONFIG } from '../../../hooks/process/config'
import type { ProcessEvent } from '../../../hooks/process/event'
import { FailureModeAssigner } from '../../failure-modes/failure-mode-assigner'
import { NodeFileStore } from '../../node-file-store'
import { JsonlIngestor } from '../../trajectory/jsonl-ingestor'
import { SessionTaskIndexer } from '../../trajectory/session-task-indexer'
import { SqliteTrajectoryStore } from '../../trajectory/sqlite-trajectory-store'
import { ReportBuilder } from '../report-builder'
import type { ReportData } from '../report-data'

const START = Date.UTC(2026, 11, 1, 9)
const DAY = 86_400_000
const TASKS_A_SESSION = 4
const SESSIONS = 6
/** from this task on, the second session works in another folder, so its steps carry two case names */
const MOVES_AT = 2

/**
 * A made-up project, built through the database as a real report is: a session that spans two cases,
 * calls that fall under two mistakes (a repeated step whose failure is also a tool error), and an applied rule with enough tasks on each side.
 */
export class CrossPageFixture {
  static readonly rule: AppliedRule = { id: 'r1', text: 'Stop after two failures.', target: 'CLAUDE.md', kinds: ['loop'], ts: START + 3 * DAY - 3_600_000 }

  static async data(): Promise<ReportData> {
    const dir = mkdtempSync(join(tmpdir(), 'tm-cross-'))
    try {
      const events = CrossPageFixture.events()
      const root = join(dir, 'events')
      const files = new NodeFileStore()
      const logs = new Map<string, ProcessEvent[]>()
      for (const e of events) {
        // one file a session in each folder it worked in, as the logs are written
        const path = join(root, e.case, `${e.session_id}.jsonl`)
        logs.set(path, [...(logs.get(path) ?? []), e])
      }
      for (const [path, list] of logs) await files.write(path, `${list.map((e) => JSON.stringify(e)).join('\n')}\n`)
      const dbPath = join(dir, 'trajectories.db')
      const store = new SqliteTrajectoryStore()
      store.open(dbPath)
      try {
        await new JsonlIngestor(files, store, root, new SessionTaskIndexer(files, store, root, DEFAULT_CONFIG)).ingestAll()
        new FailureModeAssigner(store, DEFAULT_CONFIG).assignAll([...new Set(events.map((e) => e.session_id))])
      } finally {
        store.close()
      }
      return await ReportBuilder.collect({
        caseName: 'shop', periodLabel: 'all history', dbPath, events, config: DEFAULT_CONFIG, dismissed: [], applied: [CrossPageFixture.rule],
        sessionNames: {}, sessionBranches: {}, generatedAt: START + 10 * DAY, maxEvents: DEFAULT_CONFIG.scale.maxEvents,
        cliPath: 'cli/main.ts', eventsRoot: root, pipelineDir: dir, demo: true,
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  /** one session a day, four tasks each; before the rule every task but one repeats a failing test, after it one in four does */
  static events(): ProcessEvent[] {
    const out: ProcessEvent[] = []
    for (let s = 0; s < SESSIONS; s++) {
      for (let t = 0; t < TASKS_A_SESSION; t++) {
        const failing = s < 3 ? !(s === 0 && t === 0) : t === 0
        out.push(...CrossPageFixture.task(s, t, failing))
      }
    }
    return out
  }

  private static task(s: number, t: number, failing: boolean): ProcessEvent[] {
    let ts = START + s * DAY + t * 1_200_000
    const base = {
      v: 1, run_id: `run-${s}`, session_id: `cross-${s}-session`, task_id: `t${t}`, case: s === 1 && t >= MOVES_AT ? 'shop-lib' : 'shop',
      stage: 'Test', file_paths: [], actor: { kind: 'main', model: 'model-small' }, intent: '', tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
      commit_sha: '', source: 'live', approximate: false,
    }
    const next = (id: string, over: Record<string, unknown>): ProcessEvent => {
      ts += 20_000
      return { ...base, id: `c${s}-${t}-${id}`, ts, event_type: 'tool_call', raw_tool: 'Bash', command_head: 'bun', command_sub: 'test', outcome: { status: 'ok', tests_passed: 1, tests_failed: 0 }, duration_ms: 10_000, ...over } as unknown as ProcessEvent
    }
    const list = [next('ask', { event_type: 'user_prompt', raw_tool: '', command_head: '', command_sub: '', prompt_tag: 'new_request', intent: `fix part ${s}.${t}`, duration_ms: 0 })]
    for (let i = 0; failing && i < 3; i++) {
      const call = next(`run${i}`, { outcome: { status: 'fail' } })
      list.push(call, { ...call, id: `${call.id}:err`, event_type: 'friction', friction_kind: 'tool_error', duration_ms: 0 } as ProcessEvent)
    }
    list.push(next('reply', { event_type: 'model_turn', raw_tool: '', command_head: '', command_sub: '', tokens: { input: 10, output: 500, cache_read: 0, cache_write: 0 } }))
    list.push(next('pass', {}))
    // one task passes its test and is never committed: finished, and not a success
    if (s !== 5 || t !== 2) list.push(next('commit', { event_type: 'commit', raw_tool: '', command_head: '', command_sub: '', commit_sha: `sha${s}${t}`, stage: 'Ship' }))
    return list
  }
}
