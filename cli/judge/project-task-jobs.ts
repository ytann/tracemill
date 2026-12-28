import { Database } from 'bun:sqlite'

import { TestResult } from '../../hooks/process/analysis/test-result'
import { TestStep } from '../trajectory/test-step'
import { JudgeText } from './judge-text'
import type { TaskJudgeInput, TaskJudgeStep, TaskKey } from './task-judge-input'
import { TaskRubric } from './task-rubric'

/** a task with no later one in its session and nothing recorded for this long is over */
const QUIET_MS = 3_600_000
/** the score's own rule: fewer steps than this and no checked end is a question, not work */
const MIN_REAL_STEPS = 3
const MAX_FILES = 10

/** harness: which tool recorded the task; read by the privacy gate only, never sent to the judge */
export interface TaskRef extends TaskKey { harness: string; project: string; outcome: string }

interface RefRow { session_id: string; task_id: string; case_name: string; outcome: string; harness: string }
interface TaskRow { prompt_head: string; type_tag: string; step_count: number; failed_steps: number; commit_count: number }
interface StepLite { id: string; tool: string; cmd_head: string; cmd_sub: string; outcome: string }

/** the tasks a judge may be asked about: over, real work, with a request and at least one step */
export class ProjectTaskJobs {
  constructor(private readonly dbPath: string, private readonly now: () => number = Date.now) {}

  /** newest first; one project, or all of them */
  refs(caseName: string | null): TaskRef[] {
    return this.read((db) => (db.query(
      `SELECT t.session_id, t.task_id, t.case_name, t.outcome, COALESCE(ss.harness, '') AS harness
       FROM task t LEFT JOIN session ss ON ss.id = t.session_id
       WHERE (?1 IS NULL OR t.case_name = ?1) AND t.prompt_head <> '' AND (t.finished = 1 OR t.step_count >= ${MIN_REAL_STEPS})
         AND (MAX(t.started, t.ended) < ?2 OR EXISTS (SELECT 1 FROM task n WHERE n.session_id = t.session_id AND n.started > t.started))
         AND EXISTS (SELECT 1 FROM step s WHERE s.session_id = t.session_id AND s.task_id = t.task_id AND s.tool <> '')
       ORDER BY t.started DESC, t.id`,
    ).all(caseName, this.now() - QUIET_MS) as RefRow[])
      .map((r) => ({ sessionId: r.session_id, taskId: r.task_id, harness: r.harness, project: r.case_name, outcome: r.outcome })))
  }

  input(ref: TaskKey): TaskJudgeInput {
    return this.read((db) => {
      const key = [ref.sessionId, ref.taskId]
      const c = (s: string) => JudgeText.clean(s)
      const t = db.query('SELECT prompt_head, type_tag, step_count, failed_steps, commit_count FROM task WHERE session_id = ? AND task_id = ?').get(...key) as TaskRow | null
      if (t === null) throw new Error('the task is no longer in the database')
      const steps = (db.query(
        "SELECT id, tool, cmd_head, cmd_sub, outcome FROM step WHERE session_id = ? AND task_id = ? AND tool <> '' ORDER BY ts DESC, id DESC LIMIT ?",
      ).all(...key, TaskRubric.STEPS) as StepLite[]).reverse()
      const files = db.query('SELECT path FROM step_file WHERE step_id = ? ORDER BY path LIMIT ?')
      return {
        sessionId: ref.sessionId, taskId: ref.taskId, request: c(t.prompt_head), taskType: c(t.type_tag), stepCount: t.step_count, failedSteps: t.failed_steps,
        tests: ProjectTaskJobs.tests(db, key), committed: t.commit_count > 0,
        steps: steps.map((s): TaskJudgeStep => ({
          id: s.id, tool: c(s.tool), cmd_head: c(s.cmd_head), cmd_sub: c(s.cmd_sub), outcome: s.outcome === 'ok' || s.outcome === 'fail' ? s.outcome : 'unknown',
          files: (files.all(s.id, MAX_FILES) as { path: string }[]).map((f) => c(f.path)),
        })),
      }
    })
  }

  /** the last test run with a result, over the whole task */
  private static tests(db: Database, key: string[]): TaskJudgeInput['tests'] {
    const r = db.query(
      `SELECT outcome, tests_passed, tests_failed FROM step WHERE session_id = ? AND task_id = ?
       AND (tests_passed + tests_failed > 0 OR ${TestStep.SQL}) ORDER BY ts DESC, id DESC LIMIT 1`,
    ).get(...key) as { outcome: string; tests_passed: number; tests_failed: number } | null
    const result = r === null ? null : TestResult.from(r.tests_passed, r.tests_failed, r.outcome, true)
    return result === null ? 'none' : result === 'fail' ? 'failed' : 'passed'
  }

  private read<T>(work: (db: Database) => T): T {
    const db = new Database(this.dbPath, { readonly: true })
    try {
      db.run('PRAGMA busy_timeout = 5000')
      return work(db)
    } finally {
      db.close()
    }
  }
}
