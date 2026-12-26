import { beforeEach, expect, test } from 'bun:test'

import { EventLine } from '../../hooks/process/event'
import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import { HISTORIES } from '../tokens/histories.fixture'
import { MadeUpHistory } from '../tokens/history.fixture'
import type { CliEnv } from './cli-env'
import { TokensCommand } from './tokens-command'

let files: MemoryFileStore
let out: string[]
let err: string[]
beforeEach(() => { files = new MemoryFileStore(); out = []; err = [] })

const env = (over: Partial<CliEnv> = {}): CliEnv => ({ pipelineDir: '/p', eventsRoot: '/events', out: (s) => out.push(s), err: (s) => err.push(s), files, now: () => 0, ...over })
const seed = (h: MadeUpHistory): Promise<void> => files.write('/events/demo/s1.jsonl', h.events.map((e) => `${EventLine.serialize(e)}\n`).join(''))
const run = async (...args: string[]): Promise<string> => {
  out = []
  err = []
  expect(await TokensCommand.run(['demo', ...args], env())).toBe(0)
  return out.join('\n')
}

test('the answer comes first, in one plain sentence', async () => {
  await seed(HISTORIES['work after the last proof']!())
  const text = await run()
  expect(text.split('\n')[0]).toBe('Between 53% and 100% of the output reached a result that stood.')
  expect(text).toContain('47%  no trace to a result')
  expect(text).toContain('g1  14 Nov 2023  217  add an invoice footer: 53% to 100% (committed)')
})

test('a task left out as off topic can be put back, and one can be left out by hand', async () => {
  await seed(HISTORIES['off-topic chat']!())
  const text = await run()
  expect(text.split('\n')[0]).toBe('100% of the output reached a result that stood.')
  expect(text).toContain('Left out as off topic: 1 task, 600 tokens\n  s1/T-2  what should I cook tonight with leftover rice')
  expect(text).toContain('Put one back: tokens demo --keep s1/T-2')
  expect(await run('--keep', 's1/T-2')).toBe('Put back s1/T-2: it counts again.')
  expect(await run()).toContain('Nothing was left out as off topic.')
  await run('--aside', 's1/T-1')
  expect(await run()).toContain('s1/T-1  add tax to the invoice total (by you)')
})

test('tasks can be named as one goal, and one goal can be shown alone', async () => {
  await seed(HISTORIES['off-topic chat']!())
  expect(await run('--name', 'Totals', '--tasks', 's1/T-1,s1/T-3')).toBe('"Totals" is now a goal with 2 tasks.')
  expect(await run('--goal', 'totals')).toContain('Totals (g1, 14 Nov 2023, committed)\n100% of the output reached a result that stood.')
  expect(JSON.parse(await run('--goal', 'Totals', '--json')).goal.taskIds).toEqual(['s1/T-1', 's1/T-3'])
})

test('a log without token counts is not measured, never 0%', async () => {
  await seed(HISTORIES['no tokens recorded']!())
  const text = await run()
  expect(text.split('\n')[0]).toBe('Not measured: this log does not say how much the model wrote.')
  expect(text).not.toContain('0%')
  expect(JSON.parse(await run('--json')).project.low).toBeNull()
})

test('wrong use says how, and an unknown task or goal changes nothing', async () => {
  await seed(HISTORIES['a clean feature']!())
  for (const args of [[], ['demo', '--name', 'x'], ['demo', '--tasks', 's1/T-1'], ['demo', '--aside', 'a', '--keep', 'b'], ['demo', '--what'], ['demo', '--goal'], ['demo', '--aside', 's1/T-1,s1/T-1']]) {
    expect(await TokensCommand.run(args, env()), args.join(' ')).toBe(2)
  }
  err = []
  expect(await TokensCommand.run(['demo', '--aside', 's9/T-1'], env())).toBe(1)
  expect(err[0]).toBe('No task here is called s9/T-1. A task id looks like s1/T-1. Nothing was changed.')
  expect(await TokensCommand.run(['demo', '--goal', 'nope'], env())).toBe(1)
  expect(await TokensCommand.run(['nothere'], env())).toBe(1)
  await seed(HISTORIES['off-topic chat']!())
  expect(await TokensCommand.run(['demo', '--goal', 'invoice total'], env())).toBe(2)
  expect(err.at(-1)).toStartWith('2 goals in demo match "invoice total". Say which one by its key:\n  g2  14 Nov 2023  141  add a discount to the invoice total\n  g1  14 Nov 2023  130  ')
  expect(await files.read('/p/token-goals/demo.json')).toBeNull()
})

test('text from the log cannot steer the terminal', async () => {
  const h = HISTORIES['a clean feature']!()
  h.events[0]!.intent = 'add \u001b[2Jan export'
  await seed(h)
  expect(await run()).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f]/)
})

test('a saved goals or marks file that cannot be read is named, with what to do, and is left as it was', async () => {
  await seed(HISTORIES['a clean feature']!())
  await files.write('/p/token-goals/demo.json', '{broken')
  for (const args of [[], ['--json'], ['--keep', 's1/T-1']]) {
    err = []
    expect(await TokensCommand.run(['demo', ...args], env())).toBe(1)
    expect(err[0]).toContain('Not measured: what you said about the goals of demo cannot be read. /p/token-goals/demo.json is not valid: it is not JSON')
    expect(err[0]).toContain('move it away to start over')
  }
  expect(await files.read('/p/token-goals/demo.json')).toBe('{broken')
  await files.remove('/p/token-goals/demo.json')
  await files.write('/p/task-marks.json', '[]')
  err = []
  expect(await TokensCommand.run(['demo'], env())).toBe(1)
  expect(err[0]).toContain('your marks on tasks cannot be read')
  expect(err[0]).toContain('/p/task-marks.json')
})

test('says in one sentence what the two ends mean, and what to do when the range is too wide to help', async () => {
  await seed(HISTORIES['idle exploration beside a proven change']!())
  const text = await run()
  expect(text).toContain('The low end is the output the log ties to a result that stood; the high end adds output that nothing ties to one and nothing shows to be in vain.')
  expect(text).toContain('The range is wide: this log holds 1 commit and 0 test passes with a count, so little can be tied to a result.')
  expect(text).toContain('then tokens demo --root <new folder>')
  await seed(HISTORIES['a clean feature']!())
  expect(await run()).not.toMatch(/The low end|The range is wide/)
})

test('two goals of one name are listed, never one of them shown in silence, and the key tells them apart', async () => {
  const h = new MadeUpHistory()
  for (const file of ['a', 'b']) h.ask('tidy the invoice page').edit(`src/${file}.ts`, 50, '').commit()
  await seed(h)
  out = []
  expect(await TokensCommand.run(['demo', '--goal', 'tidy the invoice'], env())).toBe(2)
  expect(out).toEqual([])
  expect(err[0]!.split('\n').slice(1).map((l) => l.trim().split('  ').slice(0, 3))).toEqual([['g1', '14 Nov 2023', '50'], ['g2', '14 Nov 2023', '50']])
  expect(await run('--goal', 'G2')).toContain('Tasks: s1/T-2')
})

test('putting a task back undoes leaving it out, and pins only what the rule would leave out', async () => {
  await seed(HISTORIES['off-topic chat']!())
  const saved = async (): Promise<{ aside: string[]; keep: string[] }> => JSON.parse((await files.read('/p/token-goals/demo.json'))!)
  await run('--aside', 's1/T-1')
  await run('--keep', 's1/T-1')
  expect(await saved()).toMatchObject({ aside: [], keep: [] })
  await run('--keep', 's1/T-2')
  expect(await saved()).toMatchObject({ aside: [], keep: ['s1/T-2'] })
})

test('a goal the user named can be taken back', async () => {
  await seed(HISTORIES['off-topic chat']!())
  const before = await run()
  await run('--name', 'Totals', '--tasks', 's1/T-1,s1/T-3')
  expect(await TokensCommand.run(['demo', '--unname', 'Other'], env())).toBe(1)
  expect(err.at(-1)).toBe('You named no goal "Other". You named: "Totals". Nothing was changed.')
  expect(await run('--unname', 'totals')).toContain('is no longer a goal of yours')
  expect(await run()).toBe(before)
})
