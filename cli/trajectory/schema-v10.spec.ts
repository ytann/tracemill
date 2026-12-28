import { afterEach, beforeEach, expect, test } from 'bun:test'

import { MeasureDb } from '../score/measure-db.fixture'
import { ForwardMigrator } from './forward-migrator'

let m: MeasureDb
beforeEach(async () => { m = await MeasureDb.create() })
afterEach(async () => { await m.close() })

test('version 10 adds an unknown harness to existing sessions, keeps their rows, and marks them for a rewrite', () => {
  m.db.run("INSERT OR REPLACE INTO session (id, case_name, project, started, ended, branch, title, harness) VALUES ('old', 'c', 'c', 1, 2, 'main', 't', '')")
  m.db.run("INSERT OR REPLACE INTO task_rules (session_id, version) VALUES ('old', 1)")
  // rebuild a version 9 session table without the column
  m.db.run('CREATE TABLE session9 AS SELECT id, case_name, project, started, ended, branch, title FROM session')
  m.db.run('DROP TABLE session')
  m.db.run('ALTER TABLE session9 RENAME TO session')
  m.db.run('PRAGMA user_version = 9')
  expect(new ForwardMigrator().migrate(m.db)).toBe(12)
  expect(ForwardMigrator.latest()).toBe(12)
  expect(m.db.query("SELECT id, branch, title, harness FROM session WHERE id = 'old'").get()).toEqual({ id: 'old', branch: 'main', title: 't', harness: '' })
  expect(m.db.query("SELECT version FROM task_rules WHERE session_id = 'old'").get()).toEqual({ version: 0 })
})
