import { Database } from 'bun:sqlite'
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { MeasureDb } from './measure-db.fixture'
import { SqliteMeasureSource } from './sqlite-measure-source'

let m: MeasureDb
beforeEach(async () => { m = await MeasureDb.create() })
afterEach(async () => { await m.close() })

const MON = Date.UTC(2026, 11, 14) // Monday 2026-12-14
const SUN_END = MON + 7 * 86_400_000 - 1
const NEXT_MON = MON + 7 * 86_400_000

function seed(): void {
  // sa: project p1, three tasks; sb: project p1; sc: project p2
  m.task({ session: 'sa', task: 'T-1', project: 'p1', mode: 'build', outcome: 'committed', started: MON + 1000, ended: MON + 5000, steps: 8, failed: 1, tokensIn: 700, tokensOut: 300, active: 50_000 })
  m.task({ session: 'sa', task: 'T-2', project: 'p1', mode: 'fix', outcome: 'corrected', started: MON + 6000, ended: SUN_END, steps: 4, corrections: 2, tokensIn: 100, tokensOut: 100, active: 10_000 })
  m.task({ session: 'sb', task: 'T-1', project: 'p1', mode: 'fix', outcome: 'failing', started: NEXT_MON - 10, ended: NEXT_MON, steps: 5, tokensIn: 300, tokensOut: 100, active: 20_000 })
  m.task({ session: 'sc', task: 'T-1', project: 'p2', mode: 'build', outcome: 'none', finished: 0, started: MON + 100, ended: 0, steps: 2 })
  m.task({ session: 'sc', task: 'T-2', project: 'p2', mode: 'ops', outcome: 'committed', started: MON + 200, ended: MON + 300, steps: 0, tokensIn: 0, tokensOut: 0, active: 0 })
  // sa/T-1 steps: 3 identical bash (2 repeats, one failed repeat), loop + rework, permission, decision, revert, tests
  const t = MON + 1000
  m.step({ id: 'a1', session: 'sa', task: 'T-1', ts: t + 1, event: 'user_prompt', tool: '' })
  m.step({ id: 'a2', session: 'sa', task: 'T-1', ts: t + 2, tool: 'Bash', head: 'ls', hash: 'ls', files: ['/x', '/y'] })
  m.step({ id: 'a3', session: 'sa', task: 'T-1', ts: t + 3, tool: 'Bash', head: 'ls', hash: 'ls', files: ['/y', '/x'], mode: 'loop' })
  m.step({ id: 'a4', session: 'sa', task: 'T-1', ts: t + 4, tool: 'Bash', head: 'ls', hash: 'ls', files: ['/x', '/y'], outcome: 'fail', mode: 'rework' })
  m.step({ id: 'a5', session: 'sa', task: 'T-1', ts: t + 5, tool: 'Bash', head: 'ls', hash: 'ls', files: ['/x', '/y'], outcome: 'fail', perm: 'allow' })
  m.step({ id: 'a6', session: 'sa', task: 'T-1', ts: t + 6, event: 'decision', tool: '', mode: 'tool_error' })
  m.step({ id: 'a7', session: 'sa', task: 'T-1', ts: t + 7, tool: 'Bash', head: 'git', sub: 'revert' })
  m.step({ id: 'a8', session: 'sa', task: 'T-1', ts: t + 8, tool: 'Bash', head: 'git', sub: 'restore' })
  m.step({ id: 'a9', session: 'sa', task: 'T-1', ts: t + 9, tool: 'Bash', head: 'bun', sub: 'test', outcome: 'ok', passed: 3, failed: 2 }) // counts win over ok
  m.step({ id: 'a10', session: 'sa', task: 'T-1', ts: t + 10, tool: 'Bash', head: 'git', sub: 'status' })
  // sa/T-2: a counted pass
  m.step({ id: 'b1', session: 'sa', task: 'T-2', ts: MON + 7000, tool: 'Bash', head: 'bun', sub: 'test', outcome: 'ok', passed: 3 })
  // sb/T-1: unknown test outcome is skipped, no prompt in session sb
  m.step({ id: 'c1', session: 'sb', task: 'T-1', ts: NEXT_MON - 5, tool: 'Bash', head: 'pytest', outcome: 'unknown' })
}

test('TaskFacts fields match the rows and steps', () => {
  seed()
  const s = new SqliteMeasureSource(m.path)
  const t = s.tasksInScope({ kind: 'session', id: 'sa' }).find((x) => x.taskId === 'sa/T-1')!
  expect(t).toMatchObject({
    sessionId: 'sa', project: 'p1', mode: 'build', typeTag: 'feature', finished: true, outcome: 'committed',
    steps: 8, failedSteps: 1, tokens: 1000, durationMs: 50_000, corrections: 0,
    permissionPrompts: 1, questions: 1, reverts: 2, unfocusedSteps: 2, signalsRecorded: true, lastStepId: 'a10',
    finalTests: 'fail', // tests_failed > 0 wins over outcome ok
  })
  // a2 starts, a3 the same call as a2 is repeated, a4 same but failed -> not repeated, a5 same as a4 but failed -> not repeated
  expect(t.repeatedSteps).toBe(1)
  expect(t.evidence).toEqual({ failed: ['a4', 'a5'], repeated: ['a3'], unfocused: ['a3', 'a4'], prompts: ['a1'], permission: ['a5'], reverts: ['a7', 'a8'] })
  const t2 = s.tasksInScope({ kind: 'session', id: 'sa' }).find((x) => x.taskId === 'sa/T-2')!
  expect(t2.finalTests).toBe('pass')
  expect(t2.corrections).toBe(2)
  const sb = s.tasksInScope({ kind: 'session', id: 'sb' })[0]!
  expect(sb.finalTests).toBe('none')
  expect(sb.signalsRecorded).toBe(false)
  s.close()
})

test('session, project and week scope membership', () => {
  seed()
  const s = new SqliteMeasureSource(m.path)
  const ids = (kind: 'session' | 'project' | 'week', id: string) => s.tasksInScope({ kind, id }).map((t) => t.taskId).sort()
  expect(ids('session', 'sa')).toEqual(['sa/T-1', 'sa/T-2'])
  expect(ids('project', 'p1')).toEqual(['sa/T-1', 'sa/T-2', 'sb/T-1'])
  expect(ids('project', 'p2')).toEqual(['sc/T-1', 'sc/T-2'])
  // Sunday 23:59:59.999 is in the week of 12-14, Monday 00:00:00.000 in the next; an unended task uses its start
  expect(ids('week', '2026-12-14')).toEqual(['sa/T-1', 'sa/T-2', 'sc/T-1', 'sc/T-2'])
  expect(ids('week', '2026-12-21')).toEqual(['sb/T-1'])
  expect(ids('week', '2026-12-15')).toEqual([]) // not a Monday
  s.close()
})

test('finishedTasks pools projects, filters by mode and has empty evidence; context medians', () => {
  seed()
  const s = new SqliteMeasureSource(m.path)
  expect(s.finishedTasks().map((t) => t.taskId).sort()).toEqual(['sa/T-1', 'sa/T-2', 'sb/T-1', 'sc/T-2'])
  expect(s.finishedTasks('fix').map((t) => t.taskId).sort()).toEqual(['sa/T-2', 'sb/T-1'])
  const first = s.finishedTasks().find((t) => t.taskId === 'sa/T-1')!
  expect(first.evidence).toEqual({ failed: [], repeated: [], unfocused: [], prompts: [], permission: [], reverts: [] })
  expect(first.repeatedSteps).toBe(1)
  // tokens of tasks above 0: 1000, 200, 400 -> median 400; active_ms 50000, 10000, 20000 -> 20000
  expect(s.context()).toEqual({ medianTokensPerTask: 400, medianMsPerTask: 20_000 })
  s.close()
})

test('context is null with no finished task; lower middle for an even count', () => {
  const s = new SqliteMeasureSource(m.path)
  expect(s.context()).toEqual({ medianTokensPerTask: null, medianMsPerTask: null })
  s.close()
  for (const [i, tok] of [100, 200, 300, 400].entries()) m.task({ session: `s${i}`, task: 'T', tokensIn: tok, tokensOut: 0, active: tok * 10 })
  const s2 = new SqliteMeasureSource(m.path)
  expect(s2.context()).toEqual({ medianTokensPerTask: 200, medianMsPerTask: 2000 })
  s2.close()
})

test('a database at version 2 throws; the file is never written', () => {
  seed()
  m.db.run('PRAGMA user_version = 2')
  expect(() => new SqliteMeasureSource(m.path)).toThrow('database needs migration: run migrate')
})

test('hostile scope ids return nothing and the tables survive', () => {
  seed()
  const s = new SqliteMeasureSource(m.path)
  expect(s.tasksInScope({ kind: 'project', id: "'; DROP TABLE task;--" })).toEqual([])
  expect(s.tasksInScope({ kind: 'session', id: "' OR 1=1 --" })).toEqual([])
  expect(s.tasksInScope({ kind: 'project', id: 'x'.repeat(10_000) })).toEqual([])
  expect(s.tasksInScope({ kind: 'week', id: 'x'.repeat(10_000) })).toEqual([])
  expect(s.tasksInScope({ kind: 'session', id: 'sa' })).toHaveLength(2)
  s.close()
  const db = new Database(m.path, { readonly: true })
  expect((db.query('SELECT COUNT(*) AS n FROM task').get() as { n: number }).n).toBe(5)
  db.close()
})

test('evidence arrays stop at 20', () => {
  m.task({ session: 'big', task: 'T', steps: 50 })
  for (let i = 0; i < 40; i++) m.step({ id: `f${i}`, session: 'big', task: 'T', ts: 5000 + i, head: `c${i}`, outcome: 'fail' })
  const s = new SqliteMeasureSource(m.path)
  const t = s.tasksInScope({ kind: 'session', id: 'big' })[0]!
  expect(t.evidence.failed).toHaveLength(20)
  expect(t.evidence.failed[0]).toBe('f0')
  s.close()
})

test('task.mode written by the indexer as a label maps to the score mode', () => {
  const rows: [string, string][] = [['Build features', 'build'], ['Fix bugs', 'fix'], ['Research', 'research'], ['Set up and ops', 'ops'], ['ops', 'ops'], ['whatever', 'build']]
  rows.forEach(([label], i) => m.task({ session: `m${i}`, task: 'T', mode: label }))
  const s = new SqliteMeasureSource(m.path)
  rows.forEach(([, want], i) => expect(s.tasksInScope({ kind: 'session', id: `m${i}` })[0]!.mode).toBe(want))
  expect(s.finishedTasks('fix').map((t) => t.taskId)).toEqual(['m1/T'])
  s.close()
})

test('real work (3+ steps) counts even when it did not finish; a question does not', () => {
  m.task({ session: 'sd', task: 'T-1', project: 'p3', mode: 'research', outcome: 'none', finished: 0, started: MON + 10, ended: MON + 20, steps: 5 })
  m.task({ session: 'sd', task: 'T-2', project: 'p3', mode: 'research', outcome: 'none', finished: 0, started: MON + 30, ended: MON + 40, steps: 1 })
  const src = new SqliteMeasureSource(m.path)
  const tasks = src.tasksInScope({ kind: 'project', id: 'p3' })
  expect(tasks.map((t) => [t.finished, t.verified])).toEqual([[true, false], [false, false]])
  src.close()
})

test('resultsRecorded and commitsRecorded are per project, over the whole project', () => {
  seed()
  m.task({ session: 'sd', task: 'T-1', project: 'p3', steps: 3 })
  m.task({ session: 'se', task: 'T-1', project: 'p3', steps: 3 })
  m.step({ id: 'd1', session: 'se', task: 'T-1', ts: MON + 20, event: 'commit', tool: '' })
  const s = new SqliteMeasureSource(m.path)
  const one = s.tasksInScope({ kind: 'session', id: 'sd' })
  expect(one[0]).toMatchObject({ resultsRecorded: true, commitsRecorded: true })
  const sa = s.tasksInScope({ kind: 'session', id: 'sa' })
  expect(sa.every((t) => t.resultsRecorded === true && t.commitsRecorded === false)).toBe(true)
  const sc = s.tasksInScope({ kind: 'session', id: 'sc' })
  expect(sc.every((t) => t.resultsRecorded === false && t.commitsRecorded === false)).toBe(true)
  s.close()
})

test('scoring task by task stays fast: what holds for a whole project is read once, not once per task', () => {
  m.db.transaction(() => {
    for (let t = 0; t < 300; t++) {
      m.task({ session: `s${t % 30}`, task: `T-${t}` })
      for (let i = 0; i < 40; i++) m.step({ id: `x${t}-${i}`, session: `s${t % 30}`, task: `T-${t}`, ts: t * 100 + i })
    }
  })()
  const s = new SqliteMeasureSource(m.path)
  const ids = s.finishedTasks().map((t) => t.taskId)
  const t0 = performance.now()
  for (const id of ids) expect(s.tasksInScope({ kind: 'task', id }).length).toBe(1)
  expect([ids.length, performance.now() - t0 < 1000]).toEqual([300, true])
  s.close()
})

test('one long session with many tasks is read in time: prompts are looked up once, not once per task', () => {
  m.db.transaction(() => {
    for (let t = 0; t < 1000; t++) {
      m.task({ session: 'long', task: `T-${t}`, project: 'long', started: 1000 + t, ended: 2000 + t })
      for (let i = 0; i < 20; i++) m.step({ id: `l${t}-${i}`, session: 'long', task: `T-${t}`, ts: t * 100 + i })
    }
  })()
  const s = new SqliteMeasureSource(m.path)
  try {
    const start = performance.now()
    const tasks = s.tasksInScope({ kind: 'project', id: 'long' })
    expect(performance.now() - start).toBeLessThan(1500)
    expect(tasks).toHaveLength(1000)
    expect(tasks.every((t) => t.signalsRecorded === false)).toBe(true)
  } finally {
    s.close()
  }
})
