import { describe, expect, test } from 'bun:test'

import { DEFAULT_CONFIG } from '../config'
import type { ProcessEvent } from '../event'
import { TaskProfiler } from './task-profiler'

let n = 0
function ev(over: Partial<ProcessEvent> = {}): ProcessEvent {
  n += 1
  return {
    v: 1, id: `s:${n}`, ts: n * 1000, run_id: 'r', session_id: 's', task_id: 'T-1', case: 'c', stage: 'Build',
    event_type: 'tool_call', raw_tool: 'Read', command_head: '', command_sub: '', file_paths: [], actor: { kind: 'main' },
    intent: '', outcome: { status: 'ok' }, tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
    duration_ms: 0, commit_sha: '', source: 'live', approximate: false, ...over,
  }
}
const ask = (intent: string, over: Partial<ProcessEvent> = {}) => ev({ event_type: 'user_prompt', raw_tool: '', intent, prompt_tag: 'new_request', ...over })
const pytest = (status: 'ok' | 'fail', over: Partial<ProcessEvent> = {}) => ev({ raw_tool: 'Bash', command_head: 'pytest', outcome: status === 'ok' ? { status, tests_passed: 1, tests_failed: 0 } : { status }, ...over })
const commit = (over: Partial<ProcessEvent> = {}) => ev({ event_type: 'commit', raw_tool: '', commit_sha: 'a', ...over })
const move = (stage: string, task_id: string) => ev({ event_type: 'stage_move', raw_tool: '', stage, task_id })
const out = (model: string, output: number) => ev({ event_type: 'model_turn', raw_tool: '', actor: { kind: 'main', model }, tokens: { input: 0, output, cache_read: 0, cache_write: 0 } })
const one = (events: ProcessEvent[]) => TaskProfiler.of(events, DEFAULT_CONFIG)[0]!

describe('model', () => {
  test('most output wins, synthetic is ignored, no model is empty', () => {
    expect(one([ask('x'), out('a', 5), out('b', 9), out('<synthetic>', 99)]).model).toBe('b')
    expect(one([ask('x'), out('a', 0), out('b', 0)]).model).toBe('a')
    expect(one([ask('x')]).model).toBe('')
  })
})

describe('finished and steps', () => {
  test('a commit ends the task, steps count the calls before it', () => {
    const p = one([ask('fix it'), ev(), ev(), commit(), ev()])
    expect([p.finished, p.steps]).toEqual([true, 2])
  })
  test('fail then pass is finished at the pass', () => {
    const p = one([ask('x'), pytest('fail'), ev(), pytest('ok'), ev()])
    expect([p.finished, p.steps]).toEqual([true, 3])
  })
  test('not finished: failing test after a commit, correction, tool error after commit, nothing to end on', () => {
    const cases = [
      [ask('x'), commit(), pytest('fail')],
      [ask('x'), commit(), ask('no, undo that', { prompt_tag: 'correction' })],
      [ask('x'), commit(), ev({ event_type: 'friction', friction_kind: 'tool_error', outcome: { status: 'fail' } }), ev()],
      [ask('x'), ev()],
    ]
    for (const c of cases) expect([one(c).finished, one(c).steps]).toEqual([false, null])
  })
})

describe('class', () => {
  test('a task without its own request takes the session earlier one', () => {
    const second = TaskProfiler.of([ask('fix the bug'), ev(), ev({ task_id: 'T-2' })], DEFAULT_CONFIG)[1]!
    expect([second.problem_class, second.reason, second.request]).toEqual(['bugfix', 'bugfix: earlier request said "fix"', 'fix the bug'])
  })
  test('a notice from a program is not a request: the task keeps the earlier one', () => {
    const second = TaskProfiler.of([ask('add a cart page'), ev(), ask('<task-notification> the build failed with an error', { task_id: 'T-2' }), ev({ task_id: 'T-2' })], DEFAULT_CONFIG)[1]!
    expect([second.problem_class, second.reason, second.request]).toEqual(['feature', 'feature: earlier request said "add"', 'add a cart page'])
    expect(one([ask('<task-notification> the build failed with an error'), ev()]).problem_class).toBe('general')
  })
  test('a short follow-up that names no work goes on with the earlier request; one that names work does not', () => {
    const list = (text: string) => TaskProfiler.of([ask('fix the bug'), ev(), ask(text, { task_id: 'T-2' }), ev({ task_id: 'T-2' }), ask('go on', { task_id: 'T-3' }), ev({ task_id: 'T-3' })], DEFAULT_CONFIG)
    expect([list('continue')[1]!.reason, list('continue')[1]!.request]).toEqual(['bugfix: earlier request said "fix"', 'continue'])
    expect(list('continue')[2]!.problem_class).toBe('bugfix')
    expect(list('now the readme')[1]!.problem_class).toBe('docs')
    expect(list('now the readme')[2]!.problem_class).toBe('docs')
    expect(list('take card payments at the checkout page')[1]!.problem_class).toBe('general')
  })
  test('a request stored cut short is typed by the word kept from after the cut, also for the task that goes on with it', () => {
    const [a, b] = TaskProfiler.of([ask('take card payments and then', { request_word: 'add' }), ev(), ask('go on', { task_id: 'T-2' }), ev({ task_id: 'T-2' })], DEFAULT_CONFIG)
    expect([a!.reason, b!.reason]).toEqual(['feature: prompt said "add" further on', 'feature: earlier request said "add" further on'])
  })
  test('another session does not lend its request', () => {
    const all = TaskProfiler.of([ask('fix the bug'), ev(), ev({ session_id: 'z' })], DEFAULT_CONFIG)
    expect(all[1]!.problem_class).toBe('general')
  })
})

describe('tasks and harness', () => {
  test('bookkeeping alone is no task; harness comes from the events', () => {
    const all = TaskProfiler.of([ev({ event_type: 'session_start', raw_tool: '', task_id: 'T-0' }), ask('x', { harness: 'other' })], DEFAULT_CONFIG)
    expect(all.map((p) => [p.task_id, p.harness])).toEqual([['T-1', 'other']])
  })
})

describe('detours', () => {
  const failing = () => [pytest('fail'), pytest('fail'), pytest('fail')]
  test('loop only', () => {
    const p = one([ask('x'), ...failing()])
    expect([p.loops, p.rework, p.detours, p.stagesRecorded]).toEqual([1, 0, 1, false])
  })
  test('a return to a stage counts in the task that returns; with a loop it is one detour', () => {
    const events = [move('Build', 'T-1'), ask('x'), move('Test', 'T-2'), ev({ task_id: 'T-2' }), move('Build', 'T-3'), ...failing().map((e) => ({ ...e, task_id: 'T-3' }))]
    const back = TaskProfiler.of(events, DEFAULT_CONFIG).find((p) => p.task_id === 'T-3')!
    expect([back.loops, back.rework, back.detours, back.stagesRecorded]).toEqual([1, 1, 1, true])
  })
  test('more than 20 returns are all counted', () => {
    const events = [ask('x')]
    for (let i = 0; i < 50; i++) events.push(move(i % 2 ? 'Test' : 'Build', `T-${i}`), ev({ task_id: `T-${i}` }))
    const total = TaskProfiler.of(events, DEFAULT_CONFIG).reduce((sum, p) => sum + p.rework, 0)
    expect(total).toBe(48)
  })
})
