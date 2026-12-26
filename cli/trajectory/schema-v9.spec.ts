import { afterEach, beforeEach, expect, test } from 'bun:test'

import { MeasureDb } from '../score/measure-db.fixture'
import { ForwardMigrator } from './forward-migrator'

let m: MeasureDb
beforeEach(async () => { m = await MeasureDb.create() })
afterEach(async () => { await m.close() })

test('version 9 clears the cost marks of a version 8 database and keeps the other marks', () => {
  m.step({ id: 'k1', session: 's', task: 'T-1', ts: 1 })
  m.step({ id: 'k2', session: 's', task: 'T-1', ts: 2 })
  m.db.run("UPDATE step SET failure_mode_id = 'cost' WHERE id = 'k1'")
  m.db.run("UPDATE step SET failure_mode_id = 'loop' WHERE id = 'k2'")
  m.db.run('PRAGMA user_version = 8')
  // migrates on to the latest version
  expect(new ForwardMigrator().migrate(m.db)).toBe(12)
  expect(ForwardMigrator.latest()).toBe(12)
  const marks = m.db.query("SELECT id, failure_mode_id FROM step WHERE id IN ('k1', 'k2') ORDER BY id").all()
  expect(marks).toEqual([{ id: 'k1', failure_mode_id: '' }, { id: 'k2', failure_mode_id: 'loop' }])
})

test('version 9 marks every session it finds as sorted by older rules', () => {
  m.db.run('DROP TABLE task_rules')
  m.db.run("INSERT OR REPLACE INTO session (id, case_name, project, started, ended, branch, title) VALUES ('old', 'c', 'c', 1, 2, '', '')")
  m.db.run('PRAGMA user_version = 8')
  new ForwardMigrator().migrate(m.db)
  expect(m.db.query("SELECT version FROM task_rules WHERE session_id = 'old'").get()).toEqual({ version: 0 })
})
