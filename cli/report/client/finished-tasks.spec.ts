import { describe, expect, test } from 'bun:test'

import type { ProcessEvent } from '../../../hooks/process/event'
import { FinishedTasks } from './finished-tasks'

function ev(overrides: Partial<ProcessEvent> & { id: string; ts: number }): ProcessEvent {
  return {
    v: 1,
    run_id: 'r1',
    session_id: 's1',
    task_id: 't1',
    case: 'demo-shop',
    stage: 'Build',
    event_type: 'tool_call',
    raw_tool: 'Edit',
    command_head: '',
    command_sub: '',
    file_paths: ['src/app.ts'],
    actor: { kind: 'main', model: 'claude-sonnet-5-5', agent_type: 'main' },
    intent: '',
    outcome: { status: 'ok' },
    tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
    duration_ms: 1000,
    commit_sha: '',
    source: 'live',
    approximate: false,
    ...overrides,
  }
}

const calls = (task: string, n: number): ProcessEvent[] =>
  Array.from({ length: n }, (_, i) => ev({ id: `${task}-${i}`, ts: 1_000 + i, task_id: task, raw_tool: 'Read' }))

describe('FinishedTasks.scored (the score\'s own count, not called finished on any page)', () => {
  test('a task with 3 tool calls counts toward the score', () => {
    expect(FinishedTasks.scored(calls('a', 3))).toBe(1)
  })

  test('a task with 2 tool calls and no verified end does not count', () => {
    expect(FinishedTasks.scored(calls('a', 2))).toBe(0)
  })

  test('counts each task once', () => {
    expect(FinishedTasks.scored([...calls('a', 4), ...calls('b', 1), ...calls('c', 3)])).toBe(2)
  })
})

describe('FinishedTasks.count: finished means a commit or a passing test after the last failure', () => {
  test('many tool calls with no commit and no passing test is not finished', () => {
    expect(FinishedTasks.count(calls('a', 6))).toBe(0)
  })

  test('a task that ends in a commit is finished', () => {
    const evs = [...calls('a', 2), ev({ id: 'a-c', ts: 2_000, task_id: 'a', event_type: 'commit', raw_tool: '', commit_sha: 'abc' })]
    expect(FinishedTasks.count(evs)).toBe(1)
  })

  test('a test that passes after a failed one finishes the task', () => {
    const evs = [
      ev({ id: 'a-1', ts: 1_000, task_id: 'a', raw_tool: 'Bash', command_head: 'pytest', outcome: { status: 'fail' } }),
      ev({ id: 'a-2', ts: 1_100, task_id: 'a', raw_tool: 'Edit' }),
      ev({ id: 'a-3', ts: 1_200, task_id: 'a', raw_tool: 'Bash', command_head: 'pytest', outcome: { status: 'ok', tests_passed: 1, tests_failed: 0 } }),
    ]
    expect(FinishedTasks.count(evs)).toBe(1)
  })
})
