import { describe, expect, test } from 'bun:test'

import { GuardFile, type GuardMode, type LiveGuard } from './guard-file'
import type { GuardRule } from './guard-rule'
import { LiveGuards } from './live-guards'

const rule = (over: Partial<GuardRule>): GuardRule => ({
  v: 1, id: 'read-first', title: 't', on: { tools: ['Edit'] }, action: 'deny', message: 'read it first', fromMistakes: [],
  condition: { kind: 'needs', before: { tools: ['Read'] }, sameFile: true, since: 'session' }, ...over,
})
const tests = rule({ id: 'test-first', action: 'ask', message: 'no test ran', on: { tools: ['Bash'], heads: ['git'], subs: ['commit'] }, condition: { kind: 'needs', before: { heads: ['bun'], subs: ['test'] }, sameFile: false, since: 'last-edit' } })
const again = rule({ id: 'again', action: 'hint', message: 'failed twice', on: { tools: ['Bash'] }, condition: { kind: 'repeat', times: 2 } })
const live = (r: GuardRule, mode: GuardMode = 'on'): LiveGuard => ({ mode, rule: r })
const sh = (command: string): { command: string } => ({ command })

describe('LiveGuards', () => {
  test('a test run whose result is not known does not let a commit through: in the background, or turned round with !', () => {
    const asked = (run: object, commit = 'git commit -m x'): string | null => {
      const g = new LiveGuards([live(tests)])
      g.after('Bash', run, 'main', true)
      return g.before('Bash', sh(commit), 'main').ask
    }
    expect(asked({ command: 'bun test', run_in_background: true })).toBe('no test ran')
    for (const run of ['bun test &', 'cd a && bun test &', '! bun test', 'bun test & sleep 1']) expect([run, asked(sh(run))]).toEqual([run, 'no test ran'])
    expect(asked(sh('ls'), '! bun test && git commit -m x')).toBe('no test ran')
    expect(asked(sh('ls'), 'bun test && git commit -m x')).toBeNull()
    expect(asked(sh('bun test && ! grep x a.txt'))).toBeNull()
  })

  test('an edit of a file nobody read is refused, and allowed after the read', () => {
    const g = new LiveGuards([live(rule({}))])
    expect(g.before('Edit', { file_path: '/a.ts' }, 'main').deny).toBe('read it first')
    g.after('Read', { file_path: '/a.ts' }, 'main', true)
    expect(g.before('Edit', { file_path: '/a.ts' }, 'main').deny).toBeNull()
    expect(g.before('Edit', { file_path: '/b.ts' }, 'main').deny).toBe('read it first')
    expect(g.before('Edit', { file_path: '/a.ts' }, 'agent-1').deny).toBe('read it first')
  })

  test('a test run behind a wrapper counts as one, and a commit behind one is still seen', () => {
    for (const run of ['timeout 60 bun test', 'CI=1 timeout -k 5 2m bun test src', 'bun run test', 'time bun test']) {
      const g = new LiveGuards([live(tests)])
      g.after('Bash', sh(run), 'main', true)
      expect([run, g.before('Bash', sh('git commit -m x'), 'main').ask]).toEqual([run, null])
    }
    for (const commit of ['command git commit -m x', 'if true; then git commit -m x; fi', 'timeout 9 git commit']) {
      expect([commit, new LiveGuards([live(tests)]).before('Bash', sh(commit), 'main').ask]).toEqual([commit, 'no test ran'])
    }
  })

  test('a watched rule fires for the record and changes nothing', () => {
    const d = new LiveGuards([live(rule({}), 'watch'), live(tests, 'watch')]).before('Edit', { file_path: '/a.ts' }, 'main', 'id1')
    expect(d).toMatchObject({ deny: null, ask: null, hints: [] })
    expect(d.fired.map((f) => f.rule.id)).toEqual(['read-first'])
  })

  test('a commit inside a chain is seen, and a test before it in the same chain counts only with &&', () => {
    const g = new LiveGuards([live(tests)])
    expect(g.before('Bash', sh('cd /x && git add -A && git commit -m "a && b"'), 'main').ask).toBe('no test ran')
    expect(g.before('Bash', sh('bun test && git commit -m x'), 'main').ask).toBeNull()
    expect(g.before('Bash', sh('bun test; git commit -m x'), 'main').ask).toBe('no test ran')
    expect(g.before('Bash', sh('bun test | tail -3 && git commit -m x'), 'main').ask).toBe('no test ran')
    expect(g.before('Bash', sh('echo "git commit"'), 'main').ask).toBeNull()
  })

  test('a test that ran counts until the next edit; one that failed or was piped does not', () => {
    const g = new LiveGuards([live(tests)])
    g.after('Bash', sh('bun test'), 'main', true)
    expect(g.before('Bash', sh('git commit -m x'), 'main').ask).toBeNull()
    g.after('Edit', { file_path: '/a.ts' }, 'main', true)
    expect(g.before('Bash', sh('git commit -m x'), 'main').ask).toBe('no test ran')
    g.after('Bash', sh('bun test'), 'main', false)
    g.after('Bash', sh('bun test | tail -3'), 'main', true)
    expect(g.before('Bash', sh('git commit -m x'), 'main').ask).toBe('no test ran')
  })

  test('an ask is handed out once, for its own call', () => {
    const g = new LiveGuards([live(tests)])
    g.before('Bash', sh('git commit -m x'), 'main', 'id1')
    expect(g.takeAsk('id2')).toBeNull()
    expect(g.takeAsk('id1')).toBe('no test ran')
    expect(g.takeAsk('id1')).toBeNull()
  })

  test('the third try of a kind of step that failed twice gets a hint and still runs', () => {
    const g = new LiveGuards([live(again)])
    g.after('Bash', sh('npm run x'), 'main', false)
    expect(g.before('Bash', sh('npm run x'), 'main').hints).toEqual([])
    g.after('Bash', sh('npm run x'), 'main', false)
    expect(g.before('Bash', sh('npm run x'), 'main')).toMatchObject({ hints: ['failed twice'], deny: null })
  })

  test('a commit is seen through git options, and a version check is not a test run', () => {
    const g = new LiveGuards([live({ ...tests, condition: { kind: 'needs', before: { commands: ['bun test', 'pytest'] }, sameFile: false, since: 'last-edit' } })])
    for (const c of ['git -C . commit -m x', 'git -c a=b commit -m x', 'git --no-pager commit -m x']) expect(g.before('Bash', sh(c), 'main').ask, c).toBe('no test ran')
    g.after('Bash', sh('bun --version'), 'main', true)
    expect(g.before('Bash', sh('git commit -m x'), 'main').ask).toBe('no test ran')
    g.after('Bash', sh('pytest -q'), 'main', true)
    expect(g.before('Bash', sh('git commit -m x'), 'main').ask).toBeNull()
  })

  test('a very long script costs little, whatever the rules are about', () => {
    const script = sh(Array.from({ length: 1000 }, (_, i) => `echo ${i}`).join('\n'))
    const g = new LiveGuards([live(rule({})), live(tests), live(again)])
    for (let i = 0; i < 500; i++) g.after('Read', { file_path: `/f${i}` }, 'main', true)
    const started = performance.now()
    g.before('Bash', script, 'main')
    g.after('Bash', script, 'main', true)
    expect(performance.now() - started).toBeLessThan(150)
  })

  test('odd input never throws', () => {
    const g = new LiveGuards([live(rule({})), live(tests), live(again)])
    for (const input of [null, undefined, 3, {}, { command: 5 }, { command: '' }, { command: "'" }, { file_path: '' }]) {
      for (const tool of ['Bash', 'Edit', 'mcp__x__y', '']) {
        g.before(tool, input, 'main')
        g.after(tool, input, 'main', true)
      }
    }
  })
})

describe('GuardFile', () => {
  test('what is written is read back', () => {
    const guards = [live(rule({}), 'watch'), live(tests)]
    expect(GuardFile.parse(GuardFile.text(guards))).toEqual(guards)
  })

  test('a missing, broken or foreign file gives no rules, and a bad rule is left out alone', () => {
    for (const t of [null, '', '{', '[]', 'null', '{"v":2,"guards":[]}', '{"v":1,"guards":{}}', '{"v":1,"guards":[null,3,{}]}']) expect(GuardFile.parse(t)).toEqual([])
    const mixed = JSON.stringify({ v: 1, guards: [{ mode: 'on', rule: { ...rule({}), run: 'rm -rf /' } }, { mode: 'block', rule: rule({}) }, { mode: 'watch', rule: again }] })
    expect(GuardFile.parse(mixed).map((g) => g.rule.id)).toEqual(['again'])
  })

  test('a project name never leaves the guards folder', () => {
    expect(GuardFile.path('/p', '../../x')).toBe('/p/guards/.._.._x.json')
    expect(GuardFile.firesDir('/p', '..')).toBe('/p/guards/_')
  })
})
