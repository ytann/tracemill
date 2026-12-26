import type { Database } from 'bun:sqlite'

import type { SessionRow } from './session-row'
import type { FinishedTask, TaskFilter } from './task-history'
import type { TaskStore } from './task-store'
import type { TaskRow } from './task-row'

const TASK_COLUMNS = [
  'id', 'session_id', 'task_id', 'case_name', 'prompt_head', 'started', 'ended', 'type_tag', 'type_reason', 'mode', 'outcome',
  'finished', 'steps_to_finish', 'step_count', 'failed_steps', 'commit_count', 'edit_count', 'corrections', 'loops', 'rework',
  'tokens_in', 'tokens_out', 'cache_read', 'cache_write', 'wall_ms', 'active_ms',
]
const SESSION_COLUMNS = ['id', 'case_name', 'project', 'started', 'ended', 'branch', 'title', 'harness']
/** raise it when a task's type, mode or outcome is decided differently: the next import then writes every stored task again */
export const TASK_RULES = 5 // 2: sessions also record their harness; 3: a task ending on a passing test with no commit is 'passed', not 'none'; 4: a session logged in several folders keeps the tasks of all of them; 5: a test run without a count is not a pass
const FINISHED_FROM = 'FROM task t WHERE t.finished = 1'

/** the SQL of every TaskStore method */
export class SessionTaskSql implements TaskStore {
  constructor(private readonly db: Database) {}

  replaceSessionTasks(session: SessionRow, tasks: TaskRow[]): void {
    const putSession = this.db.prepare(
      `INSERT OR REPLACE INTO session (${SESSION_COLUMNS.join(', ')}) VALUES (${SESSION_COLUMNS.map(() => '?').join(', ')})`,
    )
    const drop = this.db.prepare('DELETE FROM task WHERE session_id = ?')
    const put = this.db.prepare(`INSERT INTO task (${TASK_COLUMNS.join(', ')}) VALUES (${TASK_COLUMNS.map(() => '?').join(', ')})`)
    this.db.transaction(() => {
      putSession.run(...SESSION_COLUMNS.map((c) => session[c as keyof SessionRow]))
      this.keepTasks(session.id)
      drop.run(session.id)
      for (const t of tasks) {
        put.run(...TASK_COLUMNS.map((c) => (c === 'finished' ? (t.finished ? 1 : 0) : t[c as keyof TaskRow])) as (string | number)[])
      }
    })()
  }

  keepTasks(sessionId: string): void {
    this.db.query('INSERT OR REPLACE INTO task_rules (session_id, version) VALUES (?, ?)').run(sessionId, TASK_RULES)
  }

  onlyRulesChanged(sessionId: string): boolean {
    return this.db.query('SELECT 1 FROM task_rules WHERE session_id = ? AND version < ?').get(sessionId, TASK_RULES) !== null
  }

  sessionRow(id: string): SessionRow | null {
    return (this.db.query(`SELECT ${SESSION_COLUMNS.join(', ')} FROM session WHERE id = ?`).get(id) as SessionRow | null) ?? null
  }

  tasksOfSession(sessionId: string): TaskRow[] {
    const rows = this.db.query(`SELECT ${TASK_COLUMNS.join(', ')} FROM task WHERE session_id = ? ORDER BY started, id`).all(sessionId)
    return (rows as Record<string, unknown>[]).map((r) => ({ ...r, finished: r.finished === 1 }) as unknown as TaskRow)
  }

  countTasks(): number {
    return (this.db.query('SELECT COUNT(*) AS n FROM task').get() as { n: number }).n
  }

  casesOfSession(sessionId: string): string[] {
    return (this.db.query('SELECT DISTINCT case_name AS c FROM step WHERE session_id = ? ORDER BY c').all(sessionId) as { c: string }[]).map((r) => r.c)
  }

  /** sessions without tasks yet, or with tasks written by older rules */
  unindexedSessions(): { case_name: string; session_id: string }[] {
    return this.db
      .query('SELECT DISTINCT case_name, session_id FROM step WHERE session_id NOT IN (SELECT s.id FROM session s JOIN task_rules r ON r.session_id = s.id WHERE r.version >= ?) ORDER BY session_id')
      .all(TASK_RULES) as { case_name: string; session_id: string }[]
  }

  finishedTasks(filter: TaskFilter = {}): FinishedTask[] {
    const { where, params } = SessionTaskSql.filter(filter)
    const rows = this.db.query(`SELECT t.*, t.case_name AS project ${FINISHED_FROM}${where} ORDER BY t.started, t.id`).all(...params)
    return (rows as Record<string, unknown>[]).map((r) => {
      const { finished: _f, prompt_head: _p, type_reason: _r, ...rest } = r
      return rest as unknown as FinishedTask
    })
  }

  countFinished(filter: TaskFilter = {}): number {
    const { where, params } = SessionTaskSql.filter(filter)
    return (this.db.query(`SELECT COUNT(*) AS n ${FINISHED_FROM}${where}`).get(...params) as { n: number }).n
  }

  private static filter(f: TaskFilter): { where: string; params: (string | number)[] } {
    const parts: string[] = []
    const params: (string | number)[] = []
    if (f.mode !== undefined) { parts.push('t.mode = ?'); params.push(f.mode) }
    if (f.typeTag !== undefined) { parts.push('t.type_tag = ?'); params.push(f.typeTag) }
    if (f.sinceTs !== undefined) { parts.push('t.started >= ?'); params.push(f.sinceTs) }
    if (f.caseName !== undefined) { parts.push('t.case_name = ?'); params.push(f.caseName) }
    return { where: parts.map((p) => ` AND ${p}`).join(''), params }
  }
}
