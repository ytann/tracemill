import { describe, expect, test } from 'bun:test'

import { call, trace } from '../mining/mining-test-data'
import { GuardProposer } from './guard-proposer'
import { RereadTemplate } from './reread-template'

const editFail = (path = 'src/a.ts', error: 'text_not_found' | 'text_not_unique' | 'file_changed' = 'text_not_found', session = 's1') =>
  call({ tool: 'Edit', path, status: 'fail', error, session })
const editOk = (path = 'src/a.ts', session = 's1') => call({ tool: 'Edit', path, status: 'ok', session })
const readOk = (path = 'src/a.ts', session = 's1') => call({ tool: 'Read', path, status: 'ok', session })

describe('RereadTemplate', () => {
  test('is offered when at least 2 tasks repeat a failed edit with no read between', () => {
    const t1 = trace('t1', [editFail('src/a.ts', 'text_not_found', 's1'), editFail('src/a.ts', 'text_not_found', 's1')])
    const t2 = trace('t2', [editFail('src/b.ts', 'file_changed', 's2'), editFail('src/b.ts', 'text_not_unique', 's2')])
    expect(RereadTemplate.propose([t1, t2])).toEqual({
      v: 1,
      id: 'read-again-after-failed-edit',
      title: 'Read a file again after a failed edit',
      on: { tools: ['Edit', 'MultiEdit'] },
      condition: { kind: 'needs-reread' },
      action: 'hint',
      message: 'Your last edit of this file did not match its text. Look at the file again before you edit it.',
      fromMistakes: [],
    })
    expect(GuardProposer.propose([], [t1, t2]).map((x) => x.id)).toEqual(['read-again-after-failed-edit'])
  })

  test('is not offered for one task only or when an ok Read sits between', () => {
    const one = trace('t1', [editFail('src/a.ts', 'text_not_found', 's1'), editFail('src/a.ts', 'text_not_found', 's1')])
    expect(RereadTemplate.propose([one])).toBeNull()
    const reread = [
      trace('t1', [editFail('src/a.ts', 'text_not_found', 's1'), readOk('src/a.ts', 's1'), editFail('src/a.ts', 'text_not_found', 's1')]),
      trace('t2', [editFail('src/a.ts', 'text_not_found', 's2'), readOk('src/a.ts', 's2'), editFail('src/a.ts', 'text_not_found', 's2')]),
    ]
    expect(RereadTemplate.propose(reread)).toBeNull()
  })

  test('is dropped by GuardProposer when replay gives caught <= falseAlarms', () => {
    const traces = [
      trace('t1', [editFail('src/a.ts', 'text_not_found', 's1'), editFail('src/a.ts', 'text_not_found', 's1')]),
      trace('t2', [editFail('src/a.ts', 'text_not_found', 's2'), editFail('src/a.ts', 'text_not_found', 's2')]),
      trace('t3', [editFail('src/a.ts', 'text_not_found', 's3'), editOk('src/a.ts', 's3')]),
      trace('t4', [editFail('src/a.ts', 'text_not_found', 's4'), editOk('src/a.ts', 's4')]),
    ]
    expect(RereadTemplate.propose(traces)?.id).toBe('read-again-after-failed-edit')
    expect(GuardProposer.propose([], traces).map((x) => x.id)).toEqual([])
  })
})
