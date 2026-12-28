import { expect, test } from 'bun:test'

import { ActivityMapper } from '../../hooks/process/activity-map'
import { DEFAULT_CONFIG } from '../../hooks/process/config'
import type { Outcome, ProcessEvent } from '../../hooks/process/event'
import { LastCheckFinder } from './last-check'

const mapper = ActivityMapper.shared(DEFAULT_CONFIG.mapping)
const BASE = 1_700_000_000_000

function ev(over: Partial<ProcessEvent> & { id: string; ts: number }): ProcessEvent {
  return {
    v: 1,
    run_id: 'r1',
    session_id: 's1',
    task_id: 't1',
    case: 'demo',
    stage: 'build',
    event_type: 'tool_call',
    raw_tool: 'Read',
    command_head: '',
    command_sub: '',
    file_paths: [],
    actor: { kind: 'main' },
    intent: '',
    outcome: { status: 'ok' },
    tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
    duration_ms: 0,
    commit_sha: '',
    source: 'live',
    approximate: false,
    ...over,
  }
}

const edit = (id: string, ts: number, path: string, over: Partial<ProcessEvent> = {}): ProcessEvent =>
  ev({ id, ts, raw_tool: 'Edit', file_paths: [path], ...over })

const testRun = (id: string, ts: number, outcome: Outcome = { status: 'ok' }, over: Partial<ProcessEvent> = {}): ProcessEvent =>
  ev({ id, ts, raw_tool: 'Bash', command_head: 'bun', command_sub: 'test', outcome, ...over })

test('empty events list returns empty result', () => {
  expect(LastCheckFinder.of([], mapper)).toEqual([])
})

test('no-change when task only reads', () => {
  const events = [
    ev({ id: 'e1', ts: BASE + 1, raw_tool: 'Read', file_paths: ['a.ts'] }),
    testRun('e2', BASE + 2),
  ]
  expect(LastCheckFinder.of(events, mapper)).toEqual([
    { taskId: 's1/t1', state: 'no-change', lastChange: null, lastTest: 'e2', filesSince: [] },
  ])
})

test('only failed edits do not count as a change', () => {
  const events = [
    edit('e1', BASE + 1, 'a.ts', { outcome: { status: 'fail' } }),
    ev({ id: 'e2', ts: BASE + 2, raw_tool: 'Bash', command_head: 'sed', file_paths: ['b.ts'], outcome: { status: 'fail' } }),
  ]
  expect(LastCheckFinder.of(events, mapper)).toEqual([
    { taskId: 's1/t1', state: 'no-change', lastChange: null, lastTest: null, filesSince: [] },
  ])
})

test('never-tested when changes occur without any test run', () => {
  const events = [
    edit('e1', BASE + 1, 'a.ts'),
    edit('e2', BASE + 2, 'b.ts'),
    edit('e3', BASE + 3, 'a.ts'),
  ]
  expect(LastCheckFinder.of(events, mapper)).toEqual([
    { taskId: 's1/t1', state: 'never-tested', lastChange: 'e3', lastTest: null, filesSince: ['a.ts', 'b.ts'] },
  ])
})

test('tested-after-last-change counts a test run without a count', () => {
  const events = [
    edit('e1', BASE + 1, 'a.ts'),
    testRun('e2', BASE + 2, { status: 'ok' }),
  ]
  expect(LastCheckFinder.of(events, mapper)).toEqual([
    { taskId: 's1/t1', state: 'tested-after-last-change', lastChange: 'e1', lastTest: 'e2', filesSince: [] },
  ])
})

test('tested-after-last-change counts a failing test run too', () => {
  const events = [
    edit('e1', BASE + 1, 'a.ts'),
    testRun('e2', BASE + 2, { status: 'fail', tests_passed: 2, tests_failed: 1 }),
  ]
  expect(LastCheckFinder.of(events, mapper)).toEqual([
    { taskId: 's1/t1', state: 'tested-after-last-change', lastChange: 'e1', lastTest: 'e2', filesSince: [] },
  ])
})

test('changed-after-last-test lists only unique files changed since last test, capped at 10', () => {
  const events = [
    edit('e0', BASE, 'before.ts'),
    testRun('t1', BASE + 1),
    ...Array.from({ length: 12 }, (_, i) => edit(`c${i}`, BASE + 10 + i, `f${i}.ts`)),
    edit('dup', BASE + 30, 'f0.ts'),
  ]
  const [res] = LastCheckFinder.of(events, mapper)
  expect(res.state).toBe('changed-after-last-test')
  expect(res.lastTest).toBe('t1')
  expect(res.lastChange).toBe('dup')
  expect(res.filesSince).toEqual(Array.from({ length: 10 }, (_, i) => `f${i}.ts`))
  expect(res.filesSinceTotal).toBe(12)
})

test('combines main agent and subagent events inside one task in time order', () => {
  const events = [
    edit('e1', BASE + 10, 'src/a.ts', { actor: { kind: 'main' } }),
    testRun('e2', BASE + 20, { status: 'ok' }, { actor: { kind: 'agent', agent_id: 'sub1' } }),
    edit('e3', BASE + 30, 'src/b.ts', { actor: { kind: 'agent', agent_id: 'sub1' } }),
  ]
  expect(LastCheckFinder.of(events, mapper)).toEqual([
    { taskId: 's1/t1', state: 'changed-after-last-test', lastChange: 'e3', lastTest: 'e2', filesSince: ['src/b.ts'] },
  ])
})

test('a test run and an edit in one shell line counts as a test run and not a change after it', () => {
  const combo = ev({
    id: 'e2',
    ts: BASE + 2,
    raw_tool: 'Bash',
    command_head: 'sed',
    file_paths: ['src/a.ts'],
    outcome: { status: 'ok', tests_passed: 1, tests_failed: 0 },
  })
  const comboNoCount = testRun('e3', BASE + 3, { status: 'ok' }, { file_paths: ['src/b.ts'] })
  expect(LastCheckFinder.of([edit('e1', BASE + 1, 'src/a.ts'), combo], mapper)).toEqual([
    { taskId: 's1/t1', state: 'tested-after-last-change', lastChange: 'e1', lastTest: 'e2', filesSince: [] },
  ])
  expect(LastCheckFinder.of([edit('e1', BASE + 1, 'src/a.ts'), comboNoCount], mapper)).toEqual([
    { taskId: 's1/t1', state: 'tested-after-last-change', lastChange: 'e1', lastTest: 'e3', filesSince: [] },
  ])
})

test('a change and a test at the same time count as changed after the test, in either order', () => {
  const events = [
    edit('e2', BASE + 10, 'src/a.ts'),
    testRun('e1', BASE + 10),
  ]
  expect(LastCheckFinder.of(events, mapper)).toEqual([
    { taskId: 's1/t1', state: 'changed-after-last-test', lastChange: 'e2', lastTest: 'e1', filesSince: ['src/a.ts'] },
  ])

  const reversed = [
    edit('e1', BASE + 10, 'src/a.ts'),
    testRun('e2', BASE + 10),
  ]
  expect(LastCheckFinder.of(reversed, mapper)).toEqual([
    { taskId: 's1/t1', state: 'changed-after-last-test', lastChange: 'e1', lastTest: 'e2', filesSince: ['src/a.ts'] },
  ])
})

test('an agent start and shell commands are not changes', () => {
  const events = [
    edit('e1', BASE + 1, 'a.ts'),
    testRun('e2', BASE + 2),
    ev({ id: 'e3', ts: BASE + 3, event_type: 'agent_spawn', raw_tool: 'Agent' }),
    ev({ id: 'e4', ts: BASE + 4, raw_tool: 'Bash', command_head: 'cat', file_paths: ['a.ts'] }),
    ev({ id: 'e5', ts: BASE + 5, raw_tool: 'Bash', command_head: 'sed', file_paths: ['b.ts'] }),
    ev({ id: 'e6', ts: BASE + 6, raw_tool: 'Bash', command_head: 'eslint', file_paths: ['c.ts'] }),
  ]
  expect(LastCheckFinder.of(events, mapper)).toEqual([
    { taskId: 's1/t1', state: 'tested-after-last-change', lastChange: 'e1', lastTest: 'e2', filesSince: [] },
  ])
})

test('go test and cargo test are test runs', () => {
  for (const head of ['go', 'cargo']) {
    const events = [edit('e1', BASE + 1, 'a.ts'), testRun('e2', BASE + 2, { status: 'ok' }, { command_head: head })]
    expect(LastCheckFinder.of(events, mapper)).toEqual([
      { taskId: 's1/t1', state: 'tested-after-last-change', lastChange: 'e1', lastTest: 'e2', filesSince: [] },
    ])
  }
})
