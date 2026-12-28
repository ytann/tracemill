import { afterEach, beforeEach, expect, test } from 'bun:test'

import { ScopeMeasurer } from '../score/scope-measurer'
import { ScoreRunner } from '../score/score-runner'
import { SqliteGoalCheckSource } from '../score/sqlite-goal-check-source'
import { SqliteMeasureSource } from '../score/sqlite-measure-source'
import { MemoryScoreStore } from './memory-score-store'
import { DatabaseScoreSource } from './database-score-source'
import { SeededDb } from './seeded-db.fixture'

let d: SeededDb
const NOW = 1_700_100_000_000
beforeEach(async () => {
  d = await SeededDb.create()
  for (let i = 1; i <= 6; i++) {
    const s = `s${i}`
    d.session(s, i <= 4 ? 'alpha' : 'beta')
    d.task(s, 't1', i <= 4 ? 'alpha' : 'beta', 'p')
    d.step({ id: `a${i}`, project: i <= 4 ? 'alpha' : 'beta', session: s, ts: 1_700_000_000_000 + i * 1000, offset: i, outcome: i === 2 ? 'fail' : 'ok' })
  }
})
afterEach(async () => { await d.close() })

function direct(kind: 'session' | 'project' | 'week', id: string) {
  const source = new SqliteMeasureSource(d.path)
  const goals = new SqliteGoalCheckSource(d.path, null, 1)
  const r = new ScoreRunner(source, ScopeMeasurer.standard(source, { passed: () => false }, goals).measures, new MemoryScoreStore(), { smallSampleBelow: 5, now: () => NOW }).run({ kind, id })
  source.close(); goals.close()
  return r
}

test('Q-01: project rows carry every column; numbers equal tasks 13 and 14', () => {
  const r = new DatabaseScoreSource(() => NOW).scores(d.db, { limit: 50, scope: 'project' })
  expect(r.total).toBe(2)
  const alpha = r.rows.find((x) => x.fields.scope_id === 'alpha')!
  const want = direct('project', 'alpha')
  expect(alpha.fields.composite).toBe(want.composite)
  expect(alpha.fields.grade).toBe(want.grade)
  expect(alpha.fields.curve_version).toBe(want.curveVersion)
  expect(alpha.fields.success).toBe(want.axes.find((a) => a.axis === 'success')!.score)
  for (const c of ['scope', 'scope_id', 'mode', 'composite', 'grade', 'confidence', 'label', 'judge', 'curve_version', 'success', 'reliability', 'focus', 'efficiency', 'autonomy', 'quality']) expect(c in alpha.fields).toBe(true)
  expect(alpha.evidence.length).toBe(4)
  expect(alpha.evidence_total).toBe(4)
})

test('Q-01: session and week scopes work; an axis without data is null; small sample is labelled', () => {
  const s = new DatabaseScoreSource(() => NOW).scores(d.db, { limit: 50, scope: 'session', session: 's1' })
  expect(s.total).toBe(1)
  expect(s.rows[0]!.fields.scope).toBe('session')
  const values = ['success', 'reliability', 'focus', 'efficiency', 'autonomy', 'quality'].map((a) => s.rows[0]!.fields[a])
  expect(values.some((v) => v === null)).toBe(true)
  expect(String(s.rows[0]!.fields.label)).toContain('small sample')
  const w = new DatabaseScoreSource(() => NOW).scores(d.db, { limit: 50, scope: 'week' })
  expect(w.total).toBe(1)
  expect(w.rows[0]!.fields.scope_id).toBe('1969-12-29')
})

test('Q-01: with no judge the notice says the AI-judged parts are left out; nothing is written', () => {
  const r = new DatabaseScoreSource(() => NOW).scores(d.db, { limit: 50 })
  expect(r.notices.some((n) => n.startsWith('the AI-judged parts are left out'))).toBe(true)
  expect(d.db.query("SELECT name FROM sqlite_master WHERE name = 'score'").all().length).toBe(1)
  expect(d.db.query('SELECT COUNT(*) AS n FROM score').get()).toEqual({ n: 0 })
})

test('an unknown project gives no rows', () => {
  expect(new DatabaseScoreSource(() => NOW).scores(d.db, { limit: 50, project: "x' OR '1'='1" })).toMatchObject({ rows: [], total: 0 })
})

test('a score without a grade says why: in full for one, as a count for several', () => {
  const one = new DatabaseScoreSource(() => NOW).scores(d.db, { limit: 50, scope: 'project', project: 'alpha' })
  const held = direct('project', 'alpha')
  expect(held.gradeHeld).toBeDefined()
  expect(one.notices).toContain(held.notes.find((n) => n.startsWith('No grade:'))!)
  const all = new DatabaseScoreSource(() => NOW).scores(d.db, { limit: 50, scope: 'project' })
  expect(all.notices.filter((n) => n.includes('no grade'))).toHaveLength(1)
})
