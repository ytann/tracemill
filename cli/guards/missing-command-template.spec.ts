import { describe, expect, test } from 'bun:test'

import { call, trace } from '../mining/mining-test-data'
import { GuardProposer } from './guard-proposer'
import { MissingCommandTemplate } from './missing-command-template'

const miss = (head = 'bunx', sub = 'nope', error: 'command_not_found' | 'module_not_found' = 'command_not_found', session = 's1', agent?: string) => {
  const e = call({ tool: 'Bash', head, sub, status: 'fail', error, session })
  return agent === undefined ? e : { ...e, actor: { kind: 'agent' as const, agent_id: agent } }
}
const ok = (head = 'bunx', sub = 'nope', session = 's1') => call({ tool: 'Bash', head, sub, status: 'ok', session })

describe('MissingCommandTemplate', () => {
  test('is offered when at least 2 tasks repeat a missing command error', () => {
    const t1 = trace('t1', [miss('bunx', 'foo', 'command_not_found', 's1'), miss('bunx', 'foo', 'command_not_found', 's1')])
    const t2 = trace('t2', [miss('node', 'bar', 'command_not_found', 's2'), miss('node', 'bar', 'command_not_found', 's2')])
    const r = MissingCommandTemplate.propose([t1, t2])
    expect(r).toEqual({
      v: 1,
      id: 'known-missing-command',
      title: 'Warn about a command that was not found',
      on: { tools: ['Bash'], heads: ['bunx', 'node'] },
      condition: { kind: 'failed-before', errors: ['command_not_found'] },
      action: 'hint',
      message: 'This command was not found earlier in this session. If it is still missing, install it or use another one.',
      fromMistakes: [],
    })
    expect(GuardProposer.propose([], [t1, t2]).map((x) => x.id)).toEqual(['known-missing-command'])
  })

  test('a missing module says nothing about the command, so it is not a reason', () => {
    const t = (s: string) => trace(s, [miss('python3', '', 'module_not_found', s), miss('python3', '', 'module_not_found', s)])
    expect(MissingCommandTemplate.propose([t('s1'), t('s2')])).toBeNull()
  })

  test('is not offered for one task only or when different agents fail', () => {
    const oneTask = trace('t1', [miss('bunx', 'foo', 'command_not_found', 's1'), miss('bunx', 'foo', 'command_not_found', 's1')])
    expect(MissingCommandTemplate.propose([oneTask])).toBeNull()
    const splitAgents = [
      trace('t1', [miss('bunx', 'foo', 'command_not_found', 's1', 'a1'), miss('bunx', 'foo', 'command_not_found', 's1', 'a2')]),
      trace('t2', [miss('bunx', 'foo', 'command_not_found', 's2', 'a1'), miss('bunx', 'foo', 'command_not_found', 's2', 'a2')]),
    ]
    expect(MissingCommandTemplate.propose(splitAgents)).toBeNull()
  })

  test('is dropped by GuardProposer when replay gives caught <= falseAlarms', () => {
    const traces = [
      trace('t1', [miss('bunx', 'foo', 'command_not_found', 's1'), miss('bunx', 'foo', 'command_not_found', 's1')]),
      trace('t2', [miss('bunx', 'foo', 'command_not_found', 's2'), miss('bunx', 'foo', 'command_not_found', 's2')]),
      trace('t3', [miss('bunx', 'foo', 'command_not_found', 's3'), ok('bunx', 'foo', 's3')]),
      trace('t4', [miss('bunx', 'foo', 'command_not_found', 's4'), ok('bunx', 'foo', 's4')]),
    ]
    expect(MissingCommandTemplate.propose(traces)?.id).toBe('known-missing-command')
    expect(GuardProposer.propose([], traces).map((x) => x.id)).toEqual([])
  })
})
