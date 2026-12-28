import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'

import { SqliteJudgeStore } from '../judge/sqlite-judge-store'
import { MeasureDb } from '../score/measure-db.fixture'
import { SqliteGoalCheckSource } from '../score/sqlite-goal-check-source'
import { CaseEraser } from './case-eraser'
import { ForwardMigrator } from './forward-migrator'
import { SqliteTrajectoryStore } from './sqlite-trajectory-store'

let m: MeasureDb
beforeEach(async () => { m = await MeasureDb.create() })
afterEach(async () => { await m.close() })

/** the file as a version 10 Tracemill left it */
function backTo10(): void {
  m.db.run('DROP TABLE task_judgment')
  for (const c of ['task_tested_right', 'task_tested_of', 'task_tested_few', 'task_rubric_version']) m.db.run(`ALTER TABLE judge DROP COLUMN ${c}`)
  m.db.run('PRAGMA user_version = 10')
}
const JUDGE = "INSERT INTO judge (id, kind, name, licence, runs_where, rubric_version, tested_right, tested_of) VALUES ('j', 'claude', 'J', '', '', 3, 29, 30)"
const put = (session: string, task: string, evidence: string | null = 'e1', verdict = 'done') =>
  m.db.query("INSERT INTO task_judgment (session_id, task_id, judge_id, rubric_version, verdict, evidence_step_id, reason, tokens, step_count, created) VALUES (?, ?, 'j', 1, ?, ?, '', 1, 1, 1)").run(session, task, verdict, evidence)
const left = () => (m.db.query('SELECT session_id || \'/\' || task_id AS t FROM task_judgment ORDER BY t').all() as { t: string }[]).map((r) => r.t)

test('version 11 adds the task answers and keeps every judge and answer there was', () => {
  m.db.run(JUDGE)
  m.db.run("INSERT INTO judgment VALUES ('s1', 'j', 3, 'yes', 'r', 5, 1)")
  backTo10()
  expect(new ForwardMigrator().migrate(m.db)).toBe(12)
  expect(m.db.query("SELECT * FROM judge WHERE id = 'j'").get()).toMatchObject({ rubric_version: 3, tested_right: 29, tested_of: 30, task_tested_right: null, task_tested_of: null, task_rubric_version: null })
  expect(m.db.query('SELECT COUNT(*) AS n FROM judgment').get()).toEqual({ n: 1 })
  put('s', 'T-1')
  // a second run changes nothing
  expect(new ForwardMigrator().migrate(m.db)).toBe(12)
  expect(left()).toEqual(['s/T-1'])
})

test('a verdict outside the set, or a sure one without its step, cannot be stored', () => {
  expect(() => put('s', 'T-1', 'e', 'yes')).toThrow()
  expect(() => put('s', 'T-1', null, 'done')).toThrow()
  put('s', 'T-1', null, 'unsure')
  expect(left()).toEqual(['s/T-1'])
})

test('a version 10 file still opens for reading and for the step judge; it has no task answers', () => {
  m.db.run(JUDGE)
  backTo10()
  const goals = new SqliteGoalCheckSource(m.path, 'j', 3)
  expect(goals.judgeId()).toBe('j')
  goals.close()
  const store = new SqliteJudgeStore()
  store.open(m.path)
  expect(store.tasks).toBeNull()
  expect(store.judgeRow('j')?.tested_right).toBe(29)
  store.close()
  expect((new Database(m.path, { readonly: true }).query('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(10)
})

test('forgetting a project takes its task answers only: task ids repeat between sessions', () => {
  m.task({ session: 'a', task: 'T-1', project: 'gone' })
  m.step({ id: 'e1', session: 'a', task: 'T-1', ts: 1 })
  m.task({ session: 'b', task: 'T-1', project: 'kept' })
  put('a', 'T-1')
  put('b', 'T-1', 'e2')
  expect(new CaseEraser(m.db).plan('gone').counts.task_judgment).toBe(1)
  expect(new CaseEraser(m.db).erase('gone').counts.task_judgment).toBe(1)
  expect(left()).toEqual(['b/T-1'])
})

test('a step that leaves the store takes the task answer that rests on it', () => {
  put('a', 'T-1', 'e1')
  put('a', 'T-2', 'e2')
  m.step({ id: 'e1', session: 'a', task: 'T-1', ts: 1 })
  const store = new SqliteTrajectoryStore()
  store.open(m.path)
  store.deleteSteps(['e1'])
  store.close()
  expect(left()).toEqual(['a/T-2'])
})
