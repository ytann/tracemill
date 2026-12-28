import { Database } from 'bun:sqlite'

import { TestResult } from '../../hooks/process/analysis/test-result'
import { TestStep } from '../trajectory/test-step'
import { CopiedTasks } from './copied-tasks'
import type { MeasureContext } from './measure-context'
import type { MeasureSource } from './measure-source'
import { RepeatedSteps } from './repeated-steps'
import type { Scope } from './scope'
import type { TaskFacts } from './task-facts'
import type { TaskMode } from './task-mode'
import { WeekKey } from './week-key'

const MAX_EVIDENCE = 20
const WEEK_MS = 7 * 86_400_000
const SEP = '\u001f'

/** a task with fewer tool calls than this is a question, not work, and is not scored */
const MIN_REAL_STEPS = 3

interface TaskRow {
  id: string; session_id: string; task_id: string; project: string; type_tag: string; mode: string; outcome: string
  started: number; ended: number; finished: number; step_count: number; failed_steps: number; tokens_in: number; tokens_out: number
  active_ms: number; corrections: number; signals: number
}
interface AggRow { session_id: string; task_id: string; unfocused: number; perm: number; questions: number; reverts: number; last_id: string }
interface ProjectRow { project: string; commits: number; results: number }
interface TestRow { session_id: string; task_id: string; tests_passed: number; tests_failed: number; outcome: string; is_run: number }
interface EvRow { id: string; session_id: string; task_id: string; event_type: string; outcome: string; failure_mode_id: string; perm_answer: string; tool: string; cmd_head: string; cmd_sub: string }
interface SeqRow { id: string; session_id: string; task_id: string; tool: string; outcome: string; hash: string }

const MODES: Record<string, TaskMode> = {
  'Build features': 'build', 'Fix bugs': 'fix', Research: 'research', 'Set up and ops': 'ops',
  build: 'build', fix: 'fix', research: 'research', ops: 'ops',
}

/** TaskFacts read from the trajectory database, read-only; bound parameters only */
export class SqliteMeasureSource implements MeasureSource {
  private readonly db: Database
  /** false for a file from before the steps kept a hash of their arguments */
  private readonly hashed: boolean
  private copies: Set<string> | null = null
  private pooled: TaskFacts[] | null = null
  private middle: MeasureContext | null = null
  private byProject: Map<string, ProjectRow> | null = null

  constructor(dbPath: string) {
    this.db = new Database(dbPath, { readonly: true })
    const v = (this.db.query('PRAGMA user_version').get() as { user_version: number }).user_version
    if (v < 3) {
      this.db.close()
      throw new Error('database needs migration: run migrate')
    }
    this.hashed = v >= 12
  }

  close(): void {
    this.db.close()
  }

  tasksInScope(scope: Scope): TaskFacts[] {
    const where = this.scopeWhere(scope)
    return where === null ? [] : this.load(where.sql, where.params, true, scope.kind === 'project' || scope.kind === 'week')
  }

  /** the pooled list is read once per source; a source is short-lived */
  finishedTasks(mode?: TaskMode): TaskFacts[] {
    this.pooled ??= this.load('t.finished = 1', [], false, true)
    return mode ? this.pooled.filter((t) => t.mode === mode) : this.pooled
  }

  context(): MeasureContext {
    const all = this.finishedTasks()
    this.middle ??= {
      medianTokensPerTask: SqliteMeasureSource.median(all.map((t) => t.tokens)),
      medianMsPerTask: SqliteMeasureSource.median(all.map((t) => t.durationMs)),
    }
    return this.middle
  }

  /** per project, over the whole project (not only the scope): commits and counted test results recorded. A failed run without a count is not enough:
      where the log can show a failure and never a success, a share of successes would always be 0. It reads every step, so once per source */
  private recorded(): Map<string, ProjectRow> {
    this.byProject ??= new Map((this.db.query(
      `SELECT p.case_name AS project, MAX(p.event_type = 'commit') AS commits,
        MAX(p.event_type = 'commit' OR p.tests_passed + p.tests_failed > 0) AS results
       FROM step p GROUP BY p.case_name`,
    ).all() as ProjectRow[]).map((r) => [r.project, r]))
    return this.byProject
  }

  private static median(values: number[]): number | null {
    const v = values.filter((x) => x > 0).sort((a, b) => a - b)
    return v.length === 0 ? null : v[Math.floor((v.length - 1) / 2)]!
  }

  private scopeWhere(scope: Scope): { sql: string; params: (string | number)[] } | null {
    if (scope.kind === 'session') return { sql: 't.session_id = ?', params: [scope.id] }
    if (scope.kind === 'project') return { sql: 't.case_name = ?', params: [scope.id] }
    if (scope.kind === 'task') return { sql: 't.id = ?', params: [scope.id] }
    const start = WeekKey.start(scope.id)
    if (start === null) return null
    return { sql: 'COALESCE(NULLIF(t.ended, 0), t.started) >= ? AND COALESCE(NULLIF(t.ended, 0), t.started) < ?', params: [start, start + WEEK_MS] }
  }

  /** `once`: several sessions are counted together, so tasks copied into a resumed session count once */
  private load(where: string, params: (string | number)[], withEvidence: boolean, once: boolean): TaskFacts[] {
    if (once) this.copies ??= CopiedTasks.of(this.db)
    const rows = (this.db.query(
      `SELECT t.id, t.session_id, t.task_id, t.case_name AS project, t.type_tag, t.mode, t.outcome, t.started, t.ended, t.finished, t.step_count, t.failed_steps,
        t.tokens_in, t.tokens_out, t.active_ms, t.corrections,
        t.session_id IN (SELECT p.session_id FROM step p WHERE p.event_type = 'user_prompt') AS signals
       FROM task t WHERE ${where} ORDER BY t.started, t.id`,
    ).all(...params) as TaskRow[]).filter((r) => !once || !this.copies!.has(CopiedTasks.key(r.session_id, r.task_id)))
    if (rows.length === 0) return []

    const inScope = `(step.session_id, step.task_id) IN (SELECT t.session_id, t.task_id FROM task t WHERE ${where})`
    const key = (s: string, t: string): string => `${s}${SEP}${t}`

    const agg = new Map<string, AggRow>()
    for (const r of this.db.query(
      `SELECT session_id, task_id,
        SUM(failure_mode_id IN ('loop', 'rework')) AS unfocused, SUM(perm_answer <> '') AS perm,
        SUM(event_type = 'decision') AS questions,
        SUM(tool = 'Bash' AND cmd_head = 'git' AND cmd_sub IN ('revert', 'restore')) AS reverts,
        id AS last_id, MAX(ts) AS last_ts
       FROM step WHERE ${inScope} GROUP BY session_id, task_id`,
    ).all(...params) as AggRow[]) agg.set(key(r.session_id, r.task_id), r)

    const recorded = this.recorded()

    const tests = new Map<string, TestRow>()
    for (const r of this.db.query(
      `SELECT session_id, task_id, tests_passed, tests_failed, outcome, ${TestStep.SQL} AS is_run, MAX(ts) AS last_ts
       FROM step WHERE ${inScope} AND (tests_passed + tests_failed > 0 OR ${TestStep.SQL})
       GROUP BY session_id, task_id`,
    ).all(...params) as TestRow[]) tests.set(key(r.session_id, r.task_id), r)

    const evidence = new Map<string, TaskFacts['evidence']>()
    const repeated = new Map<string, number>()
    const empty = (): TaskFacts['evidence'] => ({ failed: [], repeated: [], unfocused: [], prompts: [], permission: [], reverts: [] })
    const push = (list: string[], id: string): void => { if (withEvidence && list.length < MAX_EVIDENCE) list.push(id) }

    if (withEvidence) {
      for (const r of this.db.query(
        `SELECT id, session_id, task_id, event_type, outcome, failure_mode_id, perm_answer, tool, cmd_head, cmd_sub FROM step
         WHERE ${inScope} AND (outcome = 'fail' OR failure_mode_id IN ('loop', 'rework') OR event_type = 'user_prompt' OR perm_answer <> ''
           OR (tool = 'Bash' AND cmd_head = 'git' AND cmd_sub IN ('revert', 'restore')))
         ORDER BY ts, id`,
      ).all(...params) as EvRow[]) {
        const k = key(r.session_id, r.task_id)
        let e = evidence.get(k)
        if (!e) evidence.set(k, (e = empty()))
        if (r.outcome === 'fail') push(e.failed, r.id)
        if (r.failure_mode_id === 'loop' || r.failure_mode_id === 'rework') push(e.unfocused, r.id)
        if (r.event_type === 'user_prompt') push(e.prompts, r.id)
        if (r.perm_answer !== '') push(e.permission, r.id)
        if (r.tool === 'Bash' && r.cmd_head === 'git' && (r.cmd_sub === 'revert' || r.cmd_sub === 'restore')) push(e.reverts, r.id)
      }
    }

    // repeated: see RepeatedSteps; steps without a hash cannot be compared
    const repeats = new RepeatedSteps()
    const unseen = new Set<string>()
    const seq = this.db.query(
      `SELECT id, session_id, task_id, tool, outcome, ${this.hashed ? 'call_hash' : "''"} AS hash
       FROM step WHERE ${inScope} AND event_type = 'tool_call' ORDER BY session_id, task_id, ts, id`,
    )
    for (const r of seq.iterate(...params) as Iterable<SeqRow>) {
      const k = key(r.session_id, r.task_id)
      if (RepeatedSteps.unseen(r.tool, r.hash)) unseen.add(k)
      if (repeats.next(k, RepeatedSteps.key(r.tool, r.hash), r.outcome === 'fail')) {
        repeated.set(k, (repeated.get(k) ?? 0) + 1)
        if (withEvidence) {
          let e = evidence.get(k)
          if (!e) evidence.set(k, (e = empty()))
          push(e.repeated, r.id)
        }
      }
    }

    const result = (t: TestRow): 'pass' | 'fail' | null => TestResult.from(t.tests_passed, t.tests_failed, t.outcome, t.is_run === 1)
    return rows.map((r): TaskFacts => {
      const k = key(r.session_id, r.task_id)
      const a = agg.get(k)
      const tr = tests.get(k)
      return {
        taskId: r.id, sessionId: r.session_id, project: r.project, mode: MODES[r.mode] ?? 'build', typeTag: r.type_tag,
        started: r.started, ended: r.ended, finished: r.finished === 1 || r.step_count >= MIN_REAL_STEPS, verified: r.finished === 1, outcome: r.outcome as TaskFacts['outcome'],
        steps: r.step_count, failedSteps: r.failed_steps, repeatedSteps: repeated.get(k) ?? 0, repeatsUnseen: unseen.has(k), unfocusedSteps: a?.unfocused ?? 0,
        tokens: r.tokens_in + r.tokens_out, durationMs: r.active_ms, corrections: r.corrections,
        permissionPrompts: a?.perm ?? 0, questions: a?.questions ?? 0, reverts: a?.reverts ?? 0,
        finalTests: !tr ? 'none' : result(tr) ?? 'none',
        testsUnclear: tr !== undefined && tr.outcome === 'ok' && result(tr) === null,
        signalsRecorded: r.signals === 1, lastStepId: a?.last_id ?? '',
        resultsRecorded: recorded.get(r.project)?.results === 1, commitsRecorded: recorded.get(r.project)?.commits === 1,
        evidence: evidence.get(k) ?? empty(),
      }
    })
  }
}
