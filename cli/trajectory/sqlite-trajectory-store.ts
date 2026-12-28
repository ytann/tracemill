import { Database } from 'bun:sqlite'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'

import { BaselineSql } from './baselines/baseline-sql'
import type { FileStepTime } from './baselines/baseline-store'
import type {
  BaselineMeasure, BaselineSet, EvidenceLink, FileBaseline, FileEvidence, FirstStep, TaskBaseline, TypeBaseline,
} from './baselines/baseline-types'
import { ClosingDatabase } from './closing-database'
import { ForwardMigrator } from './forward-migrator'
import { SessionTaskSql } from './session-task-sql'
import { SignalColumns } from './signal-columns'
import type { McpServerCount, SignalCounts, SignalKind, SignalScope } from './signal-queries'
import { SignalSql } from './signal-sql'
import { StepReader } from './step-reader'
import type { StepContent } from './step-signals'
import type { SessionRow } from './session-row'
import type { IngestCursor, StepRow } from './step-row'
import type { FinishedTask, TaskFilter } from './task-history'
import type { TaskRow } from './task-row'
import type { TrajectoryStore } from './trajectory-store'

/** the database holds prompts and commands: for its owner only */
const DIR_MODE = 0o700
const FILE_MODE = 0o600
const MAX_FILES = 10
const NOT_OPEN = 'store is not open'

/** columns of the step table, in StepRow order (files live in step_file) */
const STEP_COLUMNS = [
  'id', 'case_name', 'session_id', 'task_id', 'ts', 'stage', 'event_type', 'tool',
  'cmd_head', 'cmd_sub', 'outcome', 'tokens_in', 'tokens_out', 'cache_read', 'cache_write',
  'duration_ms', 'actor_kind', 'agent_type', 'model', 'friction_kind', 'failure_mode_id',
  'commit_sha', 'src_file', 'src_offset', 'call_hash', ...SignalColumns.NAMES,
]
/** columns that keep their first value (outcome has its own rule) */
const KEEP_FIRST = new Set(['id', 'ts', 'src_file', 'src_offset', 'outcome'])

/** the upsert: an empty or zero value is filled by a later one, an existing value is kept */
const UPSERT_SQL =
  `INSERT INTO step (${STEP_COLUMNS.join(', ')}) VALUES (${STEP_COLUMNS.map((c) => `@${c}`).join(', ')}) ` +
  'ON CONFLICT(id) DO UPDATE SET ' +
  STEP_COLUMNS.filter((c) => !KEEP_FIRST.has(c))
    .map((c) => `${c} = CASE WHEN step.${c} IN ('', 0) THEN excluded.${c} ELSE step.${c} END`)
    .concat("outcome = CASE WHEN step.outcome = 'unknown' THEN excluded.outcome ELSE step.outcome END")
    .join(', ')

/** SQLite trajectory store: steps, their files and ingest cursors */
export class SqliteTrajectoryStore implements TrajectoryStore {
  private db: Database | null = null
  private tasks: SessionTaskSql | null = null
  private signals: SignalSql | null = null
  private baselines: BaselineSql | null = null
  private reader: StepReader | null = null

  open(path: string, options: { readonly?: boolean } = {}): void {
    try {
      if (options.readonly) {
        this.db = new Database(path, { readonly: true })
        if (this.schemaVersion() < ForwardMigrator.latest()) {
          throw new Error('database needs migration: run migrate')
        }
        this.attach(this.db)
        return
      }
      mkdirSync(dirname(path), { recursive: true, mode: DIR_MODE })
      if (!existsSync(path)) closeSync(openSync(path, 'a', FILE_MODE))
      this.db = new ClosingDatabase(path, { create: true })
      // another import may be writing
      this.db.run('PRAGMA busy_timeout = 5000')
      // migrate before switching to WAL: a newer database must stay byte-for-byte unchanged
      new ForwardMigrator().migrate(this.db)
      this.attach(this.db)
      this.db.run('PRAGMA journal_mode = WAL')
      this.db.run('PRAGMA synchronous = NORMAL')
      for (const file of [path, `${path}-wal`, `${path}-shm`]) {
        if (existsSync(file)) chmodSync(file, FILE_MODE)
      }
    } catch (e) {
      this.close()
      throw new Error(`trajectory store: ${(e as Error).message}`)
    }
  }

  close(): void {
    this.db?.close()
    this.db = null
    this.tasks = null
    this.signals = null
    this.baselines = null
    this.reader = null
  }

  schemaVersion(): number {
    return (this.conn().query('PRAGMA user_version').get() as { user_version: number }).user_version
  }

  transaction<T>(work: () => T): T {
    return this.conn().transaction(work)()
  }

  setFailureModes(updates: { id: string; mode: string }[]): void {
    if (updates.length === 0) return
    const set = this.conn().prepare('UPDATE step SET failure_mode_id = ? WHERE id = ?')
    this.conn().transaction(() => { for (const u of updates) set.run(u.mode, u.id) })()
  }

  upsertSteps(rows: StepRow[]): void {
    if (rows.length === 0) return
    const db = this.conn()
    const insert = db.prepare(UPSERT_SQL)
    const insertFile = db.prepare('INSERT OR IGNORE INTO step_file (step_id, path) VALUES (?, ?)')
    const insertContent = db.prepare('INSERT OR IGNORE INTO step_content (step_id, kind, text) VALUES (?, ?, ?)')
    const stale = db.prepare('DELETE FROM task_rules WHERE session_id = ?')
    db.transaction(() => {
      // new steps: the stored tasks of these sessions are out of date until they are written again
      for (const id of new Set(rows.map((r) => r.session_id))) stale.run(id)
      for (const row of rows) {
        const values = { ...row, call_hash: row.call_hash ?? '', ...SignalColumns.valuesOf(row) } as Record<string, unknown>
        insert.run(Object.fromEntries(STEP_COLUMNS.map((c) => [`@${c}`, values[c]])) as Record<string, string | number>)
        for (const c of row.signals?.content ?? []) insertContent.run(row.id, c.kind, c.text)
        for (const path of row.files.slice(0, MAX_FILES)) insertFile.run(row.id, path)
      }
    })()
  }

  countSteps(): number {
    return (this.conn().query('SELECT COUNT(*) AS n FROM step').get() as { n: number }).n
  }

  countSessions(): number {
    return (this.conn().query('SELECT COUNT(DISTINCT session_id) AS n FROM step').get() as { n: number }).n
  }

  sessionIds(): string[] {
    return (this.conn().query("SELECT DISTINCT session_id FROM step WHERE session_id <> '' ORDER BY session_id").all() as { session_id: string }[]).map((r) => r.session_id)
  }

  stepIds(): string[] {
    return (this.conn().query('SELECT id FROM step ORDER BY id').all() as { id: string }[]).map((r) => r.id)
  }

  stepsBySession(sessionId: string): StepRow[] {
    return this.withFiles(
      this.conn().query('SELECT * FROM step WHERE session_id = ? ORDER BY ts ASC').all(sessionId) as Record<string, unknown>[],
    )
  }

  stepsByFile(path: string, limit: number): StepRow[] {
    return this.withFiles(
      this.conn()
        .query('SELECT step.* FROM step JOIN step_file ON step_file.step_id = step.id WHERE step_file.path = ? ORDER BY step.ts DESC LIMIT ?')
        .all(path, limit) as Record<string, unknown>[],
    )
  }

  stepsByMode(failureModeId: string, limit: number): StepRow[] {
    return this.withFiles(
      this.conn()
        .query('SELECT * FROM step WHERE failure_mode_id = ? ORDER BY ts DESC LIMIT ?')
        .all(failureModeId, limit) as Record<string, unknown>[],
    )
  }

  cursor(file: string): IngestCursor | null {
    return (this.conn().query('SELECT file, size, offset, prefix_hash FROM ingest_cursor WHERE file = ?').get(file) as IngestCursor | null) ?? null
  }

  setCursor(cursor: IngestCursor): void {
    this.conn()
      .query(
        'INSERT INTO ingest_cursor (file, size, offset, prefix_hash) VALUES (?, ?, ?, ?) ' +
        'ON CONFLICT(file) DO UPDATE SET size = excluded.size, offset = excluded.offset, prefix_hash = excluded.prefix_hash',
      )
      .run(cursor.file, cursor.size, cursor.offset, cursor.prefix_hash)
  }

  deleteCursors(): void {
    this.conn().run('DELETE FROM ingest_cursor')
  }

  stepIdsOfLog(sessionId: string, tail: string): string[] {
    const rows = this.conn().query('SELECT id, src_file FROM step WHERE session_id = ?').all(sessionId) as { id: string; src_file: string }[]
    return rows.filter((r) => r.src_file.endsWith(tail)).map((r) => r.id)
  }

  deleteSteps(ids: string[]): void {
    const db = this.conn()
    const stale = db.prepare('DELETE FROM task_rules WHERE session_id = (SELECT session_id FROM step WHERE id = ?)')
    const drops = ['DELETE FROM step_file WHERE step_id = ?', 'DELETE FROM step_content WHERE step_id = ?', 'DELETE FROM judgment WHERE step_id = ?', 'DELETE FROM task_judgment WHERE evidence_step_id = ?', 'DELETE FROM step WHERE id = ?'].map((sql) => db.prepare(sql))
    db.transaction(() => {
      for (const id of ids) {
        stale.run(id)
        for (const drop of drops) drop.run(id)
      }
    })()
  }

  replaceSessionTasks(session: SessionRow, tasks: TaskRow[]): void { this.sql().replaceSessionTasks(session, tasks) }
  keepTasks(sessionId: string): void { this.sql().keepTasks(sessionId) }
  onlyRulesChanged(sessionId: string): boolean { return this.sql().onlyRulesChanged(sessionId) }
  sessionRow(id: string): SessionRow | null { return this.sql().sessionRow(id) }
  tasksOfSession(sessionId: string): TaskRow[] { return this.sql().tasksOfSession(sessionId) }
  countTasks(): number { return this.sql().countTasks() }
  casesOfSession(sessionId: string): string[] { return this.sql().casesOfSession(sessionId) }
  unindexedSessions(): { case_name: string; session_id: string }[] { return this.sql().unindexedSessions() }
  finishedTasks(filter?: TaskFilter): FinishedTask[] { return this.sql().finishedTasks(filter) }
  countFinished(filter?: TaskFilter): number { return this.sql().countFinished(filter) }

  signalCounts(scope?: SignalScope): SignalCounts { return this.signalSql().signalCounts(scope) }
  mcpByServer(scope?: SignalScope): McpServerCount[] { return this.signalSql().mcpByServer(scope) }
  stepsBySignal(kind: SignalKind, limit: number, scope?: SignalScope): StepRow[] { return this.signalSql().stepsBySignal(kind, limit, scope) }
  stepContent(stepId: string): StepContent[] { return this.signalSql().stepContent(stepId) }
  sampleSteps(count: number, seed: number): StepRow[] { return this.signalSql().sampleSteps(count, seed) }

  replaceBaselines(set: BaselineSet): void { this.baselineSql().replaceBaselines(set) }
  indexedSessions(): { case_name: string; session_id: string }[] { return this.baselineSql().indexedSessions() }
  stepRefs(ids: string[]): Map<string, { src_file: string; src_offset: number }> { return this.baselineSql().stepRefs(ids) }
  failureModeCounts(): { session_id: string; task_id: string; failure_mode_id: string; n: number }[] { return this.baselineSql().failureModeCounts() }
  forEachFileStep(visit: (row: FileStepTime) => void): void { this.baselineSql().forEachFileStep(visit) }
  baselineTasks(filter?: { typeTag?: string; mode?: string }): TaskBaseline[] { return this.baselineSql().baselineTasks(filter) }
  baselineEvidence(taskId: string, measure?: BaselineMeasure): EvidenceLink[] { return this.baselineSql().baselineEvidence(taskId, measure) }
  baselineFirstSteps(taskId: string): FirstStep[] { return this.baselineSql().baselineFirstSteps(taskId) }
  baselineTypes(): TypeBaseline[] { return this.baselineSql().baselineTypes() }
  baselineFiles(filter?: { caseName?: string; limit?: number }): FileBaseline[] { return this.baselineSql().baselineFiles(filter) }
  baselineFileEvidence(caseName: string, path: string): FileEvidence[] { return this.baselineSql().baselineFileEvidence(caseName, path) }

  private attach(db: Database): void {
    this.baselines = new BaselineSql(db)
    this.tasks = new SessionTaskSql(db)
    this.signals = new SignalSql(db)
    this.reader = new StepReader(db)
  }

  private baselineSql(): BaselineSql {
    if (!this.baselines) throw new Error(NOT_OPEN)
    return this.baselines
  }

  private signalSql(): SignalSql {
    if (!this.signals) throw new Error(NOT_OPEN)
    return this.signals
  }

  private sql(): SessionTaskSql {
    if (!this.tasks) throw new Error(NOT_OPEN)
    return this.tasks
  }

  private conn(): Database {
    if (!this.db) throw new Error(NOT_OPEN)
    return this.db
  }

  /** attaches each step's files (insertion order) and signals to rows read from the step table */
  private withFiles(rows: Record<string, unknown>[]): StepRow[] {
    if (!this.reader) throw new Error(NOT_OPEN)
    return this.reader.rows(rows)
  }
}
