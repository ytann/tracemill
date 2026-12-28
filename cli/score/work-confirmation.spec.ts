import { describe, expect, test } from 'bun:test'

import type { TaskFacts } from './task-facts'
import { task } from './task-facts.fixture'
import type { Settlement } from './task-settler'
import { WorkConfirmation } from './work-confirmation'

const settled = (by: Settlement['by'], value: number | null): Settlement => ({
  by, value, evidenceStepId: null, disagreement: null,
})

describe('WorkConfirmation.of', () => {
  test('empty and unfinished tasks give zero counts', () => {
    const pick = () => settled('logs', 1)
    expect(WorkConfirmation.of([], pick)).toEqual({ confirmed: 0, commitOnly: 0 })
    expect(WorkConfirmation.of([task({ finished: false, finalTests: 'none' })], pick)).toEqual({ confirmed: 0, commitOnly: 0 })
  })

  test('open (unsettled) tasks are ignored', () => {
    const t = task({ finalTests: 'none' })
    expect(WorkConfirmation.of([t], () => settled('open', null))).toEqual({ confirmed: 0, commitOnly: 0 })
  })

  test('done by logs without passing tests is commitOnly, including none and fail', () => {
    const tasks: TaskFacts[] = [task({ finalTests: 'none' }), task({ finalTests: 'fail' })]
    expect(WorkConfirmation.of(tasks, () => settled('logs', 1))).toEqual({ confirmed: 0, commitOnly: 2 })
  })

  test('done by logs with passing tests is confirmed', () => {
    const t = task({ finalTests: 'pass' })
    expect(WorkConfirmation.of([t], () => settled('logs', 1))).toEqual({ confirmed: 1, commitOnly: 0 })
  })

  test('not-done tasks (value 0) count as confirmed regardless of tests or source', () => {
    const tasks: TaskFacts[] = [
      task({ finalTests: 'none', outcome: 'failing' }),
      task({ finalTests: 'fail', outcome: 'corrected' }),
    ]
    expect(WorkConfirmation.of(tasks, () => settled('logs', 0))).toEqual({ confirmed: 2, commitOnly: 0 })
  })

  test('a user mark or a judge confirms a done task even without passing tests', () => {
    const byMark = task({ finalTests: 'none' })
    const byJudge = task({ finalTests: 'none' })
    const map = new Map<string, Settlement>([
      [byMark.taskId, settled('mark', 1)],
      [byJudge.taskId, settled('judge', 1)],
    ])
    expect(WorkConfirmation.of([byMark, byJudge], (t) => map.get(t.taskId)!)).toEqual({ confirmed: 2, commitOnly: 0 })
  })
})

describe('WorkConfirmation.missing', () => {
  test('true only when commitOnly strictly exceeds confirmed', () => {
    expect(WorkConfirmation.missing({ confirmed: 0, commitOnly: 0 })).toBe(false)
    expect(WorkConfirmation.missing({ confirmed: 2, commitOnly: 2 })).toBe(false)
    expect(WorkConfirmation.missing({ confirmed: 3, commitOnly: 2 })).toBe(false)
    expect(WorkConfirmation.missing({ confirmed: 2, commitOnly: 3 })).toBe(true)
    expect(WorkConfirmation.missing({ confirmed: 0, commitOnly: 1 })).toBe(true)
  })
})
