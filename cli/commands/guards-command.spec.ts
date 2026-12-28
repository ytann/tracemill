import { beforeEach, expect, test } from 'bun:test'

import { EventLine, type ProcessEvent } from '../../hooks/process/event'
import { GuardFile } from '../../hooks/process/guard/guard-file'
import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import { call } from '../mining/mining-test-data'
import type { CliEnv } from './cli-env'
import { GuardsCommand } from './guards-command'

const ROOT = '/events'
const NOW = 1_700_100_000_000

let files: MemoryFileStore
let out: string[]
let err: string[]

beforeEach(() => {
  files = new MemoryFileStore()
  out = []
  err = []
})

function env(): CliEnv {
  return { pipelineDir: '/pipeline', eventsRoot: ROOT, out: (s) => out.push(s), err: (s) => err.push(s), files, now: () => NOW }
}

/** each session is one file with its own events */
async function seed(sessions: ProcessEvent[][], caseName = 'demo'): Promise<void> {
  for (const [i, steps] of sessions.entries()) {
    const events = steps.map((e, k) => ({ ...e, id: `s${i}:${k}`, session_id: `s${i}`, task_id: 'task', case: caseName, ts: NOW + i * 100_000 + k * 1000 }))
    await files.write(`${ROOT}/${caseName}/s${i}.jsonl`, events.map((e) => EventLine.serialize(e) + '\n').join(''))
  }
}

const editFail = (): ProcessEvent => call({ tool: 'Edit', path: 'src/a.ts', status: 'fail', friction: 'tool_error', tokens: 5 })
const editOk = (): ProcessEvent => call({ tool: 'Edit', path: 'src/a.ts', tokens: 10 })
const readOk = (): ProcessEvent => call({ tool: 'Read', path: 'src/a.ts', tokens: 10 })
const commitOk = (): ProcessEvent => call({ tool: 'Bash', head: 'git', sub: 'commit', tokens: 10 })
const testOk = (): ProcessEvent => call({ tool: 'Bash', head: 'bun', sub: 'test', tokens: 10 })

/** 11 sessions whose first edit fails without a read, 1 whose edit works without a read, 3 that read first */
function readFixture(): ProcessEvent[][] {
  return [
    ...Array.from({ length: 11 }, () => [editFail()]),
    [editOk()],
    ...Array.from({ length: 3 }, () => [readOk(), editOk()]),
  ]
}

test('guards: text names the guard, its past counts and the verdict', async () => {
  await seed(readFixture())
  expect(await GuardsCommand.run(['demo', '--root', ROOT], env())).toBe(0)
  expect(out.join('\n')).toBe([
    'Guards that would fit demo',
    '1. Read a file before editing it (read-before-edit)',
    '   In your past sessions it would have stepped in 12 times: 11 on steps that failed, 1 on a step that worked.',
    '   Verdict: worth trying.',
    'A rule does nothing until you switch it on: --watch <id> only counts, --on <id> lets it act. These numbers come from past logs; a live run can differ, because a stopped step changes what comes next.',
  ].join('\n'))
  expect(out.join('\n')).not.toContain('src/a.ts')
  expect(err).toEqual([])
})

test('guards: an ask guard says how often it would ask, and leaves the choice to the user', async () => {
  const sessions = [...Array.from({ length: 12 }, () => [commitOk()]), [testOk()]]
  await seed(sessions)
  expect(await GuardsCommand.run(['demo', '--root', ROOT], env())).toBe(0)
  expect(out.join('\n')).toBe([
    'Guards that would fit demo',
    '1. Run tests before a commit (test-before-commit)',
    '   In your past sessions it would have asked on 12 of 12 such steps.',
    '   Verdict: your choice, the logs cannot say if it helps.',
    'A rule does nothing until you switch it on: --watch <id> only counts, --on <id> lets it act. These numbers come from past logs; a live run can differ, because a stopped step changes what comes next.',
  ].join('\n'))
})

test('guards: json has the case and each guard with its replay and verdict', async () => {
  await seed(readFixture())
  expect(await GuardsCommand.run(['demo', '--json', '--root', ROOT], env())).toBe(0)
  const data = JSON.parse(out.join('\n'))
  expect(Object.keys(data)).toEqual(['case', 'guards', 'live'])
  expect(data.case).toBe('demo')
  expect(data.guards.length).toBe(1)
  expect(data.guards[0].rule.id).toBe('read-before-edit')
  expect(data.guards[0].replay.caught).toBe(11)
  expect(data.guards[0].replay.falseAlarms).toBe(1)
  expect(data.guards[0].verdict).toBe('worth trying')
})

test('guards: clean logs say no guard fits', async () => {
  await seed([[readOk(), editOk()], [readOk(), editOk(), testOk()]])
  expect(await GuardsCommand.run(['demo', '--root', ROOT], env())).toBe(0)
  expect(out).toEqual(['No guard fits what the logs show.'])
})

test('guards: too few cases says so', async () => {
  await seed(readFixture().slice(0, 3))
  expect(await GuardsCommand.run(['demo', '--root', ROOT], env())).toBe(0)
  expect(out.join('\n')).toContain('Verdict: too few cases to say.')
})

test('guards: an unknown or empty case prints a plain line and exits 1', async () => {
  expect(await GuardsCommand.run(['nothere', '--root', ROOT], env())).toBe(1)
  expect(err).toEqual(['No events for nothere.'])
  expect(out).toEqual([])
})

test('guards: no case gives usage and exits 2', async () => {
  expect(await GuardsCommand.run([], env())).toBe(2)
  expect(err[0]).toContain('usage: guards <case>')
})

const saved = async (): Promise<[string, string][]> => GuardFile.parse(await files.read('/pipeline/guards/demo.json')).map((g) => [g.rule.id, g.mode])
const guards = (...args: string[]): Promise<number> => GuardsCommand.run(['demo', ...args, '--root', ROOT], env())

test('guards: watch, then on, then off, and the file keeps one entry per rule', async () => {
  await seed(readFixture())
  expect(await guards('--watch', 'read-before-edit')).toBe(0)
  expect(await saved()).toEqual([['read-before-edit', 'watch']])
  expect(await guards('--on', 'read-before-edit')).toBe(0)
  expect(await saved()).toEqual([['read-before-edit', 'on']])
  expect(await guards('--off', 'read-before-edit')).toBe(0)
  expect(await saved()).toEqual([])
  expect(await guards('--off', 'read-before-edit')).toBe(1)
})

test('guards: a rule that refuses steps cannot act on a weak record, but can be watched', async () => {
  await seed(readFixture().slice(0, 3))
  expect(await guards('--on', 'read-before-edit')).toBe(1)
  expect(err.join()).toContain('Use --watch read-before-edit')
  expect(await saved()).toEqual([])
  expect(await guards('--watch', 'read-before-edit')).toBe(0)
})

test('guards: enough real failures seen while watching earn the right to act; mostly working steps do not', async () => {
  await seed(readFixture().slice(0, 3))
  const fire = (ok: boolean): string => JSON.stringify({ v: 1, ts: 1, rule: 'read-before-edit', mode: 'watch', action: 'deny', tool: 'Edit', ok })
  await files.write('/pipeline/guards/demo/s1.jsonl', [...Array.from({ length: 5 }, () => fire(true)), ...Array.from({ length: 5 }, () => fire(false))].join('\n'))
  expect(await guards('--on', 'read-before-edit')).toBe(1)
  await files.write('/pipeline/guards/demo/s1.jsonl', ['broken', ...Array.from({ length: 10 }, () => fire(false))].join('\n'))
  expect(await guards('--on', 'read-before-edit')).toBe(0)
  out = []
  await guards()
  expect(out.join('\n')).toContain('Live: Read a file before editing it (read-before-edit), on. Fired 10 times in real sessions: 10 failed, 0 worked, 0 did not run or unknown.')
})

test('guards: an unknown rule, or two switches at once, changes nothing', async () => {
  await seed(readFixture())
  expect(await guards('--watch', 'nope')).toBe(1)
  expect(await guards('--watch', 'read-before-edit', '--on', 'read-before-edit')).toBe(2)
  expect(await saved()).toEqual([])
})

test('guards: switching on a rule that asks says what happens with nobody there', async () => {
  await seed([...Array.from({ length: 12 }, () => [commitOk()]), [testOk()]])
  expect(await guards('--on', 'test-before-commit')).toBe(0)
  expect(out[0]).toContain('With nobody at the screen, the step does not run.')
})

const FEW = 'The guard test-before-commit needs at least 5 commits in the logs; demo has 0. Older versions missed many. To look for them: tracemill recover commits demo'

test('guards: tests but hardly any commits in the logs says why the commit guard is not offered', async () => {
  await seed([[readOk(), editOk(), testOk()]])
  expect(await GuardsCommand.run(['demo', '--root', ROOT], env())).toBe(0)
  expect(err).toEqual([FEW])
})

test('guards: asking for the commit guard with too few commits says why, and writes nothing', async () => {
  await seed([[readOk(), editOk(), testOk()]])
  expect(await GuardsCommand.run(['demo', '--watch', 'test-before-commit', '--root', ROOT], env())).toBe(1)
  expect(err).toEqual(['No guard called test-before-commit fits what the logs show. Run guards demo for the list.', FEW])
  expect(await files.read(GuardFile.path('/pipeline', 'demo'))).toBeNull()
})

test('guards: commits but no test known to have passed says that, not only that nothing fits', async () => {
  await seed([Array.from({ length: 6 }, () => commitOk())])
  expect(await GuardsCommand.run(['demo', '--watch', 'test-before-commit', '--root', ROOT], env())).toBe(1)
  expect(err.join('\n')).toContain('needs a test run that is known to have passed; demo has none')
  expect(err.join('\n')).not.toContain('<case>')
})

test('guards: json output stays clean, and enough commits or no tests gives no such line', async () => {
  await seed([[testOk()]])
  await GuardsCommand.run(['demo', '--json', '--root', ROOT], env())
  expect(err).toEqual([])
  await seed([Array.from({ length: 5 }, () => commitOk()).concat(testOk())], 'many')
  await GuardsCommand.run(['many', '--root', ROOT], env())
  await seed([[readOk()]], 'none')
  await GuardsCommand.run(['none', '--root', ROOT], env())
  expect(err).toEqual([])
})

for (const [what, text] of [['a file with a stray comma', '{ "v": 1, "guards": [ { "mode": "on", "rule": { "id": "my-own-rule" } }, ] }'], ['a rule that this version cannot read', JSON.stringify({ v: 1, guards: [{ mode: 'on', rule: { v: 9, id: 'my-own-rule' } }] })]] as const) {
  test(`guards: ${what} is never written over`, async () => {
    await seed(readFixture())
    const path = GuardFile.path('/pipeline', 'demo')
    await files.write(path, text)
    for (const flag of ['--watch', '--on', '--off']) expect(await GuardsCommand.run(['demo', flag, 'read-before-edit', '--root', ROOT], env())).toBe(1)
    expect(await files.read(path)).toBe(text)
    expect(err.join('\n')).toContain(path)
  })
}
