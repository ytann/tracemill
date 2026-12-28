import { beforeEach, expect, test } from 'bun:test'

import { EventLine, type ProcessEvent } from '../../hooks/process/event'
import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import { call } from '../mining/mining-test-data'
import { ChecksCommand } from './checks-command'
import type { CliEnv } from './cli-env'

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

async function seed(tasks: Array<{ session: string; task: string; ts: number; steps: ProcessEvent[] }>, caseName = 'demo'): Promise<void> {
  for (const [i, t] of tasks.entries()) {
    const events = t.steps.map((e, k) => ({
      ...e,
      id: `${t.session}:${k}`,
      session_id: t.session,
      task_id: t.task,
      case: caseName,
      ts: t.ts + k * 1000,
    }))
    await files.write(`${ROOT}/${caseName}/s${i}.jsonl`, events.map((e) => EventLine.serialize(e) + '\n').join(''))
  }
}

const read = (path = 'src/a.ts'): ProcessEvent => call({ tool: 'Read', path })
const edit = (path = 'src/a.ts'): ProcessEvent => call({ tool: 'Edit', path })
const testRun = (): ProcessEvent => call({ tool: 'Bash', head: 'bun', sub: 'test' })

test('checks: text prints counts, up to 10 newest changed after last test, shell note and honesty line', async () => {
  const tasks = [
    { session: 'ok', task: 't1', ts: NOW, steps: [edit('a.ts'), testRun()] },
    { session: 'never', task: 't1', ts: NOW + 10_000, steps: [edit('n.ts')] },
    { session: 'none', task: 't1', ts: NOW + 20_000, steps: [read('r.ts')] },
    ...Array.from({ length: 12 }, (_, i) => ({
      session: `late-${String(i).padStart(2, '0')}`,
      task: 't1',
      ts: NOW + 100_000 + i * 10_000,
      steps: [testRun(), edit(`file-${i}.ts`)],
    })),
  ]
  await seed(tasks)
  expect(await ChecksCommand.run(['demo', '--root', ROOT], env())).toBe(0)
  const text = out.join('\n')
  expect(text).toContain('Tested after last change: 1')
  expect(text).toContain('Changed after last test: 12')
  expect(text).toContain('Never tested: 1')
  expect(text).toContain('No edit seen: 1')
  // newest 10 shown (late-11 down to late-02); oldest 2 omitted
  expect(text).toContain('late-11/t1')
  expect(text).toContain('file-11.ts')
  expect(text).toContain('late-02/t1')
  expect(text).not.toContain('late-01/t1')
  expect(text).not.toContain('late-00/t1')
  expect(text).toContain('Changes made through the shell are not seen.')
  expect(text).toContain('This says when tests ran, not whether the work is right. In our own tests it did not go with wrong results.')
  expect(err).toEqual([])
})

test('checks: json returns counts and all checks', async () => {
  await seed([
    { session: 's1', task: 't1', ts: NOW, steps: [edit('a.ts'), testRun()] },
    { session: 's2', task: 't1', ts: NOW + 10_000, steps: [testRun(), edit('b.ts')] },
  ])
  expect(await ChecksCommand.run(['demo', '--json', '--root', ROOT], env())).toBe(0)
  const data = JSON.parse(out.join('\n'))
  expect(data.case).toBe('demo')
  expect(data.tasks).toBe(2)
  expect(data.counts).toEqual({
    'tested-after-last-change': 1,
    'changed-after-last-test': 1,
    'never-tested': 0,
    'no-change': 0,
  })
  expect(data.checks).toHaveLength(2)
  expect(data.checks[0]).toEqual({
    taskId: 's1/t1',
    state: 'tested-after-last-change',
    lastChange: 's1:0',
    lastTest: 's1:1',
    filesSince: [],
  })
  expect(data.checks[1]).toEqual({
    taskId: 's2/t1',
    state: 'changed-after-last-test',
    lastChange: 's2:1',
    lastTest: 's2:0',
    filesSince: ['b.ts'],
  })
})

test('checks: no events prints plain message and exits 1', async () => {
  expect(await ChecksCommand.run(['missing', '--root', ROOT], env())).toBe(1)
  expect(err).toEqual(['No events for missing.'])
  expect(out).toEqual([])
})

test('checks: bad args prints usage and exits 2', async () => {
  expect(await ChecksCommand.run([], env())).toBe(2)
  expect(err[0]).toContain('usage: checks <case>')
})

test('checks: cleans control characters in file names before printing', async () => {
  await seed([
    { session: 's1', task: 't1', ts: NOW, steps: [testRun(), edit('bad\u001b[2J\u0007name.ts')] },
  ])
  expect(await ChecksCommand.run(['demo', '--root', ROOT], env())).toBe(0)
  expect(out.join('\n')).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f]/)
})

test('checks: unknown flags and a flag without a value are usage errors', async () => {
  await seed([{ session: 's1', task: 't1', ts: NOW, steps: [edit('a.ts')] }])
  for (const args of [['demo', '--bogus', 'hello'], ['demo', '--bogus'], ['demo', '--root'], ['demo', '--root', '--json']]) {
    err = []
    expect(await ChecksCommand.run(args, env())).toBe(2)
    expect(err[0]).toContain('usage: checks <case>')
  }
})

test('checks: cleans the project name in messages', async () => {
  expect(await ChecksCommand.run(['\u001b[31mEVIL', '--root', ROOT], env())).toBe(1)
  expect(err.join('\n')).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f]/)
})

test('checks: says how many tasks and files are left out; json keeps all tasks and the file count', async () => {
  await seed(Array.from({ length: 12 }, (_, i) => ({
    session: `s${String(i).padStart(2, '0')}`,
    task: 't1',
    ts: NOW + i * 100_000,
    steps: [testRun(), ...Array.from({ length: 13 }, (_, k) => edit(`f${k}.ts`))],
  })))
  expect(await ChecksCommand.run(['demo', '--root', ROOT], env())).toBe(0)
  const text = out.join('\n')
  expect(text).toContain('f9.ts (and 3 more files)')
  expect(text).toContain('(and 2 more tasks)')
  out = []
  expect(await ChecksCommand.run(['demo', '--json', '--root', ROOT], env())).toBe(0)
  const data = JSON.parse(out.join('\n'))
  expect(data.checks).toHaveLength(12)
  expect(data.checks[0].filesSinceTotal).toBe(13)
})
