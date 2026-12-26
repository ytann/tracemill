import { Database } from 'bun:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { SqliteTrajectoryStore } from '../trajectory/sqlite-trajectory-store'

export interface TaskSeed {
  session: string; task: string; project?: string; mode?: string; outcome?: string; finished?: number
  started?: number; ended?: number; steps?: number; failed?: number; tokensIn?: number; tokensOut?: number
  active?: number; corrections?: number; typeTag?: string
}
export interface StepSeed {
  id: string; session: string; task: string; ts: number; event?: string; tool?: string; head?: string; sub?: string
  outcome?: string; mode?: string; perm?: string; passed?: number; failed?: number; files?: string[]; hash?: string
}

/** a real migrated trajectory database on a temp file, with helpers to insert session, task and step rows */
export class MeasureDb {
  private constructor(readonly dir: string, readonly path: string, readonly db: Database) {}

  static async create(): Promise<MeasureDb> {
    const dir = await mkdtemp(join(tmpdir(), 'tm-measure-'))
    const path = join(dir, 't.db')
    const s = new SqliteTrajectoryStore()
    s.open(path)
    s.close()
    return new MeasureDb(dir, path, new Database(path))
  }

  session(id: string, project: string): void {
    this.db.query('INSERT OR IGNORE INTO session (id, case_name, project, started, ended, branch, title) VALUES (?, ?, ?, 0, 0, ?, ?)').run(id, project, project, '', '')
  }

  task(t: TaskSeed): void {
    this.session(t.session, t.project ?? 'demo')
    this.db.query(`INSERT INTO task (id, session_id, task_id, case_name, prompt_head, started, ended, type_tag, type_reason, mode, outcome, finished, steps_to_finish,
      step_count, failed_steps, commit_count, edit_count, corrections, loops, rework, tokens_in, tokens_out, cache_read, cache_write, wall_ms, active_ms)
      VALUES (?, ?, ?, ?, '', ?, ?, ?, '', ?, ?, ?, 0, ?, ?, 0, 0, ?, 0, 0, ?, ?, 0, 0, 0, ?)`).run(
      `${t.session}/${t.task}`, t.session, t.task, t.project ?? 'demo', t.started ?? 1000, t.ended ?? 2000, t.typeTag ?? 'feature', t.mode ?? 'build',
      t.outcome ?? 'committed', t.finished ?? 1, t.steps ?? 10, t.failed ?? 0, t.corrections ?? 0, t.tokensIn ?? 600, t.tokensOut ?? 400, t.active ?? 60_000)
  }

  step(s: StepSeed): void {
    this.db.query(`INSERT INTO step (id, case_name, session_id, task_id, ts, stage, event_type, tool, cmd_head, cmd_sub, outcome, tokens_in, tokens_out, cache_read, cache_write,
      duration_ms, actor_kind, agent_type, model, friction_kind, failure_mode_id, commit_sha, src_file, src_offset, perm_answer, tests_passed, tests_failed, call_hash)
      VALUES (?, COALESCE((SELECT project FROM session WHERE id = ?), 'c'), ?, ?, ?, '', ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 'main', '', '', '', ?, '', '', 0, ?, ?, ?, ?)`).run(
      s.id, s.session, s.session, s.task, s.ts, s.event ?? 'tool_call', s.tool ?? 'Bash', s.head ?? '', s.sub ?? '', s.outcome ?? 'ok', s.mode ?? '', s.perm ?? '', s.passed ?? 0, s.failed ?? 0, s.hash ?? '')
    for (const p of s.files ?? []) this.db.query('INSERT INTO step_file (step_id, path) VALUES (?, ?)').run(s.id, p)
  }

  async close(): Promise<void> {
    this.db.close()
    await rm(this.dir, { recursive: true, force: true })
  }
}
