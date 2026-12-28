import { describe, expect, test } from 'bun:test'

import type { ProcessEvent } from '../../hooks/process/event'
import { call, frictionOf, trace } from '../mining/mining-test-data'
import { GuardCalls } from './guard-calls'
import { GuardProposer } from './guard-proposer'
import { GuardReplay } from './guard-replay'

/** the commit line the transcript reader writes next to the call that made it */
const commitOf = (e: ProcessEvent): ProcessEvent => ({ ...e, id: `${e.id}:commit`, event_type: 'commit', command_head: 'git', command_sub: 'commit', commit_sha: 'abc' })
const bash = (head: string, sub: string, over = {}): ProcessEvent => call({ tool: 'Bash', head, sub, ...over })

describe('GuardCalls', () => {
  test('a commit is one step, though the log holds its call and its commit; a commit later in a chain is still seen', () => {
    const plain = bash('git', 'commit')
    const chain = bash('git', 'add')
    expect(GuardCalls.of([plain, commitOf(plain)]).map((c) => c.call.sub)).toEqual(['commit'])
    expect(GuardCalls.of([chain, commitOf(chain)]).map((c) => c.call.sub)).toEqual(['add', 'commit'])
    const three = [bash('bun', 'test'), ...[1, 2, 3].flatMap(() => { const c = bash('git', 'commit'); return [c, commitOf(c)] })]
    expect(GuardProposer.tooFewCommits([trace('t', three)])).toBe(3)
  })

  test('a call that was let through after a question was not refused', () => {
    const e = { ...bash('docker', 'ps', { status: 'fail' }), permission: { by: 'mode', answer: 'allow', delay_ms: 1 } } as ProcessEvent
    expect(GuardCalls.of([e, frictionOf(e, 'permission_denial')])[0]!.refused).toBe(false)
  })
})

describe('refused calls did not run', () => {
  const refused = (): ProcessEvent[] => { const e = bash('npm', 'publish', { status: 'fail' }); return [e, frictionOf(e, 'permission_denial')] }
  const repeat = { v: 1 as const, id: 'stop-repeating', title: 't', on: { tools: ['Bash'] }, condition: { kind: 'repeat' as const, times: 2 }, action: 'hint' as const, message: 'm', fromMistakes: [] }

  test('a rule about failing steps does not remember them, as in a live session', () => {
    expect(GuardReplay.run(repeat, [trace('t', [...refused(), ...refused(), ...refused()])]).fired).toBe(0)
    expect(GuardProposer.propose([], [trace('t', [...refused(), ...refused(), ...refused()])]).map((r) => r.id)).not.toContain('stop-repeating')
  })

  test('a refused call that a rule fires on neither failed nor worked', () => {
    const fail = (): ProcessEvent => bash('npm', 'publish', { status: 'fail' })
    const r = GuardReplay.run(repeat, [trace('t', [fail(), fail(), ...refused()])])
    expect([r.fired, r.caught, r.falseAlarms, r.unknown]).toEqual([1, 0, 0, 1])
  })
})

test('a new kind of rule is offered on the numbers that are shown: by session, not by task', () => {
  const edit = (session: string, task: string, status: 'ok' | 'fail', path: string): ProcessEvent => ({ ...call({ session, tool: 'Edit', path, status, ...(status === 'fail' ? { error: 'text_not_found' as const } : {}) }), task_id: task })
  // within a task the rule is right twice; over the session every first edit of the next task works
  const events = ['a', 'b'].flatMap((s) => [edit(s, 't1', 'fail', 'x.ts'), edit(s, 't1', 'fail', 'x.ts'), ...[2, 3, 4].flatMap((n) => [edit(s, `t${n}`, 'ok', 'x.ts'), edit(s, `t${n}`, 'fail', 'x.ts')])])
  const byTask = new Map<string, ProcessEvent[]>()
  for (const e of events) byTask.set(`${e.session_id}/${e.task_id}`, [...(byTask.get(`${e.session_id}/${e.task_id}`) ?? []), e])
  expect(GuardProposer.propose([], [...byTask].map(([id, list]) => trace(id, list))).map((r) => r.id)).not.toContain('read-again-after-failed-edit')
})
