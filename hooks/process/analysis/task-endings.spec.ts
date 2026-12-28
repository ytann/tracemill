import { describe, expect, test } from 'bun:test'

import { ActivityMapper } from '../activity-map'
import { DEFAULT_CONFIG } from '../config'
import type { ProcessEvent } from '../event'
import { TaskEndings } from './task-endings'

const mapper = ActivityMapper.shared(DEFAULT_CONFIG.mapping)
let n = 0
function ev(task: string, over: Partial<ProcessEvent>): ProcessEvent {
  n += 1
  return { id: `s:${n}`, ts: n * 1000, session_id: 's', task_id: task, event_type: 'tool_call', raw_tool: 'Read', command_head: '', command_sub: '', file_paths: [], outcome: { status: 'ok' }, ...over } as ProcessEvent
}
const test_ = (task: string, status: 'ok' | 'fail') => ev(task, { raw_tool: 'Bash', command_head: 'bun', command_sub: 'test', outcome: status === 'ok' ? { status, tests_passed: 1, tests_failed: 0 } : { status } })
const commit = (task: string) => ev(task, { event_type: 'commit', raw_tool: '' })
const correction = (task: string) => ev(task, { event_type: 'user_prompt', raw_tool: '', prompt_tag: 'correction' })
const of = (events: ProcessEvent[]) => TaskEndings.of(events, mapper).get('s/T')

describe('how a task ended', () => {
  test('corrected wins over a commit: the user had to put it right', () => {
    expect(of([commit('T'), correction('T')])).toBe('corrected')
  })

  test('a failed test with no later pass leaves it failing, even if committed', () => {
    expect(of([test_('T', 'fail'), commit('T')])).toBe('failing')
  })

  test('a later pass clears the failure', () => {
    expect(of([test_('T', 'fail'), test_('T', 'ok'), commit('T')])).toBe('committed')
  })

  test('a last tool call that failed leaves it failing', () => {
    expect(of([ev('T', {}), ev('T', { outcome: { status: 'fail' } })])).toBe('failing')
  })

  test('a failed read that was followed by more work is not a failure of the task', () => {
    expect(of([ev('T', { outcome: { status: 'fail' } }), ev('T', {})])).toBe('none')
  })

  test('order of the log does not matter, time does', () => {
    const fail = test_('T', 'fail')
    const pass = test_('T', 'ok')
    // the pass is later in time, so the task ends on a passing test
    expect(of([pass, fail])).toBe('passed')
  })

  test('a task whose tests passed at the end, with no commit, ended on a passing test: that is a signal, not none', () => {
    expect(of([ev('T', {}), test_('T', 'ok')])).toBe('passed')
  })

  test('no commit and no test is no signal', () => {
    expect(of([ev('T', {})])).toBe('none')
  })

  test('counts endings over a set of tasks', () => {
    const endings = TaskEndings.of([commit('a'), correction('b'), ev('c', {})], mapper)
    expect(TaskEndings.count(endings, ['s/a', 's/b', 's/c', 'missing'])).toEqual({ corrected: 1, failing: 0, committed: 1, passed: 0, none: 1 })
    expect(TaskEndings.count(endings)).toEqual({ corrected: 1, failing: 0, committed: 1, passed: 0, none: 1 })
  })
})
