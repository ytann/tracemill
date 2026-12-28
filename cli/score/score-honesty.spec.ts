import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { ActivityMapper } from '../../hooks/process/activity-map'
import { TaskEndings } from '../../hooks/process/analysis/task-endings'
import { TaskProfiler } from '../../hooks/process/analysis/task-profiler'
import { DEFAULT_CONFIG } from '../../hooks/process/config'
import { EventLine, type ProcessEvent } from '../../hooks/process/event'
import { PromptTagger } from '../../hooks/process/prompt-tagger'
import { TranscriptReader } from '../../hooks/process/transcript-reader'
import { StepMapper } from '../trajectory/step-mapper'
import { MeasureDb } from './measure-db.fixture'
import { DefaultCurve } from './default-curve'
import { OwnHistoryCurve } from './own-history-curve'
import { ReliabilityMeasure } from './reliability-measure'
import { UNSEEN_REPEATS } from './repeated-steps'
import { ScoreEngine } from './score-engine'
import { SqliteMeasureSource } from './sqlite-measure-source'
import { SuccessMeasure } from './success-measure'
import type { TaskFacts } from './task-facts'
import { task } from './task-facts.fixture'
import { TaskSettler } from './task-settler'

let m: MeasureDb
let open: SqliteMeasureSource[] = []
beforeEach(async () => { m = await MeasureDb.create(); open = [] })
afterEach(async () => { for (const s of open) s.close(); await m.close() })
const source = (): SqliteMeasureSource => { const s = new SqliteMeasureSource(m.path); open.push(s); return s }
const project = { kind: 'project' as const, id: 'demo' }

const run = (ts: number, outcome: ProcessEvent['outcome'], head = 'bun', sub = 'test'): ProcessEvent => ({
  v: 1, id: `s:${ts}`, ts, run_id: 'r', session_id: 's', task_id: 'T-1', case: 'demo', stage: '', event_type: 'tool_call', raw_tool: 'Bash',
  command_head: head, command_sub: sub, file_paths: [], actor: { kind: 'main' }, intent: '', outcome,
  tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 }, duration_ms: 0, commit_sha: '', source: 'live', approximate: false,
})
const ending = (...events: ProcessEvent[]) => [...TaskEndings.of(events, ActivityMapper.shared(DEFAULT_CONFIG.mapping)).values()][0]
const finished = (...events: ProcessEvent[]) => TaskProfiler.of(events, DEFAULT_CONFIG)[0]!.finished

describe('a test run without a count is not a pass', () => {
  const uncounted = { status: 'ok' as const }
  const passed = { status: 'ok' as const, tests_passed: 3, tests_failed: 0 }
  const failed = { status: 'fail' as const, tests_passed: 1, tests_failed: 2 }

  test('the task ends with nothing known, and is not finished', () => {
    expect(ending(run(1, uncounted))).toBe('none')
    expect(finished(run(1, uncounted))).toBe(false)
  })
  test('a counted pass still ends the task on passing tests', () => {
    expect(ending(run(1, passed))).toBe('passed')
    expect(finished(run(1, passed))).toBe(true)
  })
  test('the last run decides: an uncounted one after a pass or a failure leaves it open', () => {
    expect(ending(run(1, passed), run(2, uncounted))).toBe('none')
    expect(finished(run(1, passed), run(2, uncounted))).toBe(false)
    expect(ending(run(1, failed), run(2, uncounted))).toBe('none')
  })
  test('a failure needs no count', () => {
    expect(ending(run(1, { status: 'fail' }), run(2, uncounted, 'ls', ''))).toBe('failing')
  })
  test('Success leaves the task out, and the project has no result to go by', () => {
    m.task({ session: 's', task: 'T-1', outcome: 'none', finished: 0 })
    m.step({ id: 's:1', session: 's', task: 'T-1', ts: 1, head: 'bun', sub: 'test' })
    const [t] = source().tasksInScope(project)
    expect(t!.finalTests).toBe('none')
    expect(t!.testsUnclear).toBe(true)
    expect(t!.resultsRecorded).toBe(false)
    expect(SuccessMeasure.logs(t!)).toBeNull()
  })
  test('a project whose log can only show failures has no Success, not 0', () => {
    m.task({ session: 's', task: 'T-1', outcome: 'failing', finished: 0 })
    m.step({ id: 's:1', session: 's', task: 'T-1', ts: 1, head: 'bun', sub: 'test', outcome: 'fail' })
    expect(SuccessMeasure.logs(source().tasksInScope(project)[0]!)).toBeNull()
  })
  test('more open tasks than decided ones: not measured, as only failures would show', () => {
    const facts = (outcome: TaskFacts['outcome'], testsUnclear = false) => task({ outcome, verified: outcome === 'committed', testsUnclear })
    const measure = (...t: TaskFacts[]) => new SuccessMeasure().measure(t, { medianTokensPerTask: null, medianMsPerTask: null })
    const bad = measure(facts('corrected'), facts('none', true), facts('none', true))
    expect([bad.raw, bad.enough]).toEqual([null, false])
    expect(bad.missingReason).toContain('no count of passed tests')
    expect(measure(facts('corrected'), facts('committed'), facts('none', true)).raw).toBe(0.5)
    expect(measure(facts('corrected'), facts('none')).raw).toBe(0)
  })
  test('an uncounted run after a counted pass leaves the final tests open', () => {
    m.task({ session: 's', task: 'T-1', outcome: 'none', finished: 0 })
    m.step({ id: 's:1', session: 's', task: 'T-1', ts: 1, head: 'bun', sub: 'test', passed: 3 })
    m.step({ id: 's:2', session: 's', task: 'T-1', ts: 2, head: 'bun', sub: 'test' })
    expect(source().tasksInScope(project)[0]!.finalTests).toBe('none')
  })
})

describe('a repeated step is the same call, by its arguments', () => {
  const read = (command: string, id: string, tool = 'Bash'): string => {
    const line = (o: object): string => JSON.stringify(o) + '\n'
    const r = new TranscriptReader({ sessionId: 's', tagger: new PromptTagger(DEFAULT_CONFIG.tagger), actor: { kind: 'main' }, intentMax: 200 })
    const out = r.feed(line({ type: 'assistant', timestamp: '2026-01-01T00:00:00Z', message: { id: `m${id}`, content: [{ type: 'tool_use', id, name: tool, input: { command, description: `d${id}` } }] } })
      + line({ type: 'user', uuid: `u${id}`, timestamp: '2026-01-01T00:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'x' }] } }))
    return out.find((e) => e.event_type === 'tool_call')!.call_hash!
  }

  test('the recorder keeps a short hash: same arguments, same hash, whatever the description says', () => {
    expect(read('python3 a', '1')).toMatch(/^[0-9a-f]{16}$/)
    expect(read('python3 a', '1')).toBe(read('python3 a', '2'))
    expect(read('python3 a', '1')).not.toBe(read('python3 b', '1'))
    expect(read('python3 a', '1')).not.toBe(read('python3 a', '1', 'Other'))
  })
  test('a secret does not shape the hash, so it cannot be guessed from it', () => {
    const key = (c: string): string => `curl -H "Authorization: Bearer sk-ant-api03-${c.repeat(40)}"`
    expect(read(key('a'), '1')).toBe(read(key('b'), '1'))
  })
  test('the hash survives the log line and reaches the step row; a damaged one is dropped', () => {
    const e = { ...run(1, { status: 'ok' }), call_hash: '0123456789abcdef' }
    const back = EventLine.parse(EventLine.serialize(e))!
    expect(back.call_hash).toBe('0123456789abcdef')
    expect(StepMapper.fromEvent(back, 'f', 0).call_hash).toBe('0123456789abcdef')
    expect(EventLine.parse(JSON.stringify({ ...e, call_hash: 'my text' }))!.call_hash).toBeUndefined()
  })

  const repeats = (...steps: { hash?: string; tool?: string }[]): number => {
    m.task({ session: 's', task: 'T-1' })
    steps.forEach((s, i) => m.step({ id: `s:${i}`, session: 's', task: 'T-1', ts: i + 1, head: 'python3', ...s }))
    return source().tasksInScope(project)[0]!.repeatedSteps
  }
  test('same hash: a repeat', () => expect(repeats({ hash: 'a' }, { hash: 'a' })).toBe(1))
  test('other arguments: not a repeat', () => expect(repeats({ hash: 'a' }, { hash: 'b' })).toBe(0))
  test('an old log without hashes says nothing', () => expect(repeats({}, {})).toBe(0))
  test('a click is never a repeat: the page may have changed', () => expect(repeats({ hash: 'a', tool: 'mcp__b__click' }, { hash: 'a', tool: 'mcp__b__click' })).toBe(0))
})

describe('a resumed session is counted once', () => {
  beforeEach(() => {
    for (const s of ['old', 'new']) {
      m.task({ session: s, task: 'T-1' })
      for (const n of [1, 2, 3]) m.step({ id: `${s}:${n}`, session: s, task: 'T-1', ts: n })
    }
    m.task({ session: 'new', task: 'T-2' })
    m.step({ id: 'new:9', session: 'new', task: 'T-2', ts: 9 })
  })
  const ids = (scope: Parameters<SqliteMeasureSource['tasksInScope']>[0]): string[] => source().tasksInScope(scope).map((t) => t.taskId).sort()

  test('the copy in the session that went on is kept', () => {
    expect(ids(project)).toEqual(['new/T-1', 'new/T-2'])
    expect(source().finishedTasks().length).toBe(2)
  })
  test('the old session still has its own score', () => expect(ids({ kind: 'session', id: 'old' })).toEqual(['old/T-1']))
  test('its own later work stays', () => {
    m.task({ session: 'old', task: 'T-5' })
    m.step({ id: 'old:7', session: 'old', task: 'T-5', ts: 7 })
    m.step({ id: 'new:10', session: 'new', task: 'T-2', ts: 10 })
    expect(ids(project)).toEqual(['new/T-1', 'new/T-2', 'old/T-5'])
  })
  test('two sessions with steps at the same time are not copies', () => {
    m.task({ session: 'x', task: 'T-1' })
    m.step({ id: 'x:other', session: 'x', task: 'T-1', ts: 1 })
    expect(ids(project)).toContain('x/T-1')
  })
})

describe('no grade when most finished tasks rest on a commit alone', () => {
  const ctx = { medianTokensPerTask: null, medianMsPerTask: null }
  const engine = new ScoreEngine()
  const scoreWith = (tasks: TaskFacts[], settler: TaskSettler = TaskSettler.logsOnly(), own = false) => {
    const success = new SuccessMeasure(settler).measure(tasks, ctx)
    const curve = own
      ? new OwnHistoryCurve('all', { success: [0, 0.5, 1], reliability: [0, 0.5, 1], focus: [0, 0.5, 1], efficiency: [0, 0.5, 1], autonomy: [0, 0.5, 1], quality: [0, 0.5, 1] }, 30)
      : new DefaultCurve()
    return engine.score({
      scope: { kind: 'project', id: 'demo' }, mode: 'build', axes: [success],
      tasksInScope: tasks.filter((t) => t.finished).length, finishedTotal: 25, curve, now: 123,
    })
  }

  test('3 commit-only tasks give composite not null, grade null, gradeHeld and note present', () => {
    const tasks = [task({ finalTests: 'none' }), task({ finalTests: 'none' }), task({ finalTests: 'fail' })]
    const r = scoreWith(tasks)
    expect(r.composite).not.toBeNull()
    expect(r.grade).toBeNull()
    expect(r.gradeHeld).toBe('unconfirmed')
    expect(r.notes).toContain('No grade: 3 of 3 tasks that could be judged ended in a commit that no test, mark or check confirmed. A commit shows the work was saved, not that it was right.')
  })

  test('2 commit-only + 2 with passing tests keep the grade (tie)', () => {
    const tasks = [
      task({ finalTests: 'none' }), task({ finalTests: 'none' }),
      task({ finalTests: 'pass' }), task({ finalTests: 'pass' }),
    ]
    const r = scoreWith(tasks)
    expect(r.composite).not.toBeNull()
    expect(r.grade).not.toBeNull()
    expect(r.gradeHeld).toBeUndefined()
    expect(r.notes.some((n) => n.startsWith('No grade:'))).toBe(false)
  })

  test('a user mark on the task confirms it', () => {
    const tasks = [task({ taskId: 'a', finalTests: 'none' }), task({ taskId: 'b', finalTests: 'none' })]
    const settler = TaskSettler.with({
      verdictFor: (id) => ({ mark: id === 'a' ? 'done' : null, judge: null, evidenceStepId: null, judgeStanding: 'untested' }),
    }, null)
    const r = scoreWith(tasks, settler)
    expect(r.grade).not.toBeNull()
    expect(r.gradeHeld).toBeUndefined()
  })

  test('not-done tasks count as confirmed, and own-curve scores follow the same rule', () => {
    const mixed = [task({ finalTests: 'none' }), task({ finalTests: 'none', outcome: 'failing' })]
    expect(scoreWith(mixed).grade).not.toBeNull()
    const allCommitOnly = [task({ finalTests: 'none' }), task({ finalTests: 'none' }), task({ finalTests: 'none' })]
    const own = scoreWith(allCommitOnly, TaskSettler.logsOnly(), true)
    expect(own.composite).not.toBeNull()
    expect(own.grade).toBeNull()
    expect(own.gradeHeld).toBe('unconfirmed')
  })

  test('Success not measured: a number and no letter, with the reason', () => {
    const m = new SuccessMeasure().measure([], ctx)
    expect(m.confirmation).toBeUndefined()
    const r = engine.score({
      scope: { kind: 'project', id: 'demo' }, mode: 'build',
      axes: [m, { axis: 'focus', raw: 0.95, n: 25, trust: 'counted', evidenceRefs: [], enough: true, judgeId: null }],
      tasksInScope: 5, finishedTotal: 25, curve: new DefaultCurve(), now: 123,
    })
    expect(r.composite).not.toBeNull()
    expect(r.grade).toBeNull()
    expect(r.gradeHeld).toBe('success-not-measured')
    expect(r.notes.some((n) => n.startsWith('No grade: nothing in the log shows'))).toBe(true)
  })
})

describe('a log that cannot show repeated steps says so', () => {
  const score = () => {
    const src = source()
    const tasks = src.tasksInScope(project)
    return new ScoreEngine().score({ scope: project, mode: 'build', axes: [new ReliabilityMeasure().measure(tasks, src.context())], tasksInScope: tasks.length, finishedTotal: tasks.length, curve: new DefaultCurve(), now: 1 })
  }
  const note = () => score().notes.find((n) => n.startsWith(UNSEEN_REPEATS))
  const two = (task: string, hash: string, tool = 'Bash'): void => {
    m.task({ session: 's', task, outcome: 'committed', finished: 1 })
    m.step({ id: `${task}1`, session: 's', task, ts: 1, tool, hash })
    m.step({ id: `${task}2`, session: 's', task, ts: 2, tool, hash })
  }

  test('counts the tasks with a call that has no hash, and leaves the number as it is', () => {
    two('T-1', '')
    two('T-2', 'aa')
    expect(note()).toContain('in 1 of 2 tasks')
    expect(note()).toContain('backfill <project folder>')
    // the terminal cuts a notice at 200 characters
    expect(note()!.length).toBeLessThan(180)
  })
  test('says nothing when every call has a hash, or when the calls are never compared', () => {
    two('T-1', 'aa')
    two('T-2', '', 'mcp__browser__click')
    expect(note()).toBeUndefined()
  })
})
