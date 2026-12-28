import { describe, expect, test } from 'bun:test'

import { call, frictionOf, trace } from '../mining/mining-test-data'
import { GuardProposer } from './guard-proposer'
import { GuardReplay } from './guard-replay'
import { OftenRefusedTemplate } from './often-refused-template'

const refused = (head: string, sub: string, session = 's1') => call({ tool: 'Bash', head, sub, status: 'fail', friction: 'permission_denial', session })
const allowed = (head: string, sub: string, session = 's1') => call({ tool: 'Bash', head, sub, status: 'ok', session })

describe('OftenRefusedTemplate', () => {
  test('offers a rule when refused in at least 2 tasks and more often than allowed, counting sibling friction lines', () => {
    const first = call({ tool: 'Bash', head: 'git', sub: 'push', status: 'fail', session: 's1' })
    const t1 = trace('t1', [first, frictionOf(first, 'permission_denial')])
    const t2 = trace('t2', [refused('git', 'push', 's2'), refused('git', 'push', 's2'), allowed('git', 'push', 's2')])
    const rules = OftenRefusedTemplate.propose([t1, t2])
    expect(rules).toEqual([{
      v: 1,
      id: 'ask-git-push',
      title: 'Ask before running git push',
      on: { tools: ['Bash'], heads: ['git'], subs: ['push'] },
      condition: { kind: 'always' },
      action: 'ask',
      message: 'This command was refused 3 of 4 times before.',
      fromMistakes: [],
    }])
    const replay = GuardReplay.run(rules[0], [t1, t2])
    expect(replay.caught).toBe(3)
    expect(replay.falseAlarms).toBe(1)
    expect(GuardProposer.propose([], [t1, t2]).map((r) => r.id)).toEqual(['ask-git-push'])
  })

  test('skips one task only, ties, empty sub, and ids that do not match the pattern', () => {
    const traces = [
      trace('t1', [refused('git', 'push', 's1'), refused('git', 'push', 's1'), refused('git', 'reset', 's1'), refused('ls', '', 's1'), refused('Bad_Cmd', 'sub', 's1')]),
      trace('t2', [allowed('git', 'reset', 's2'), refused('git', 'reset', 's2'), allowed('git', 'reset', 's2'), refused('ls', '', 's2'), refused('Bad_Cmd', 'sub', 's2')]),
    ]
    expect(OftenRefusedTemplate.propose(traces)).toEqual([])
  })

  test('keeps at most 3 rules, most refusals first', () => {
    const mk = (head: string, sub: string, n: number) => [
      trace(`${head}-${sub}-1`, Array.from({ length: n - 1 }, () => refused(head, sub, 's1'))),
      trace(`${head}-${sub}-2`, [refused(head, sub, 's2')]),
    ]
    const traces = [...mk('a', 'one', 2), ...mk('b', 'two', 5), ...mk('c', 'three', 4), ...mk('d', 'four', 3)]
    expect(OftenRefusedTemplate.propose(traces).map((r) => r.id)).toEqual(['ask-b-two', 'ask-c-three', 'ask-d-four'])
  })
})
