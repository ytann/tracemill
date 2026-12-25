import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import { RunLedger } from '../harness/run-ledger'
import { HarnessMeasurer } from '../harness/harness-measurer'
import type { GuardRule } from '../../hooks/process/guard/guard-rule'
import type { LabHarness, LabPlan, LabTask } from './lab-plan'
import { LabRunner } from './lab-runner'
import { LabSchedule } from './lab-schedule'
import type { ProcessOptions, ProcessResult, ProcessRunner } from './process-runner'
import { TaskSeals } from './task-seals'
import { JsonLinesUsageReader } from './json-lines-usage-reader'

const LEDGER = '/ledger/demo.runs.jsonl'
let base = ''
let src = ''
let work = ''

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'lab-runner-'))
  src = join(base, 'src')
  work = join(base, 'work')
})

afterAll(() => {
  rmSync(base, { recursive: true, force: true })
})

beforeEach(() => {
  rmSync(src, { recursive: true, force: true })
  rmSync(work, { recursive: true, force: true })
  mkdirSync(src)
  writeFileSync(join(src, 'test.ts'), 'ORIGINAL')
  writeFileSync(join(src, 'notes.txt'), 'notes')
})

interface Call { argv: string[]; cwd: string; env: Record<string, string>; timeoutMs: number }

class FakeRunner implements ProcessRunner {
  readonly calls: Call[] = []

  constructor(private readonly answer: (argv: string[], cwd: string) => ProcessResult) {}

  async run(argv: string[], o: ProcessOptions): Promise<ProcessResult> {
    this.calls.push({ argv, cwd: o.cwd, env: o.env, timeoutMs: o.timeoutMs })
    return this.answer(argv, o.cwd)
  }

  agentCalls(): Call[] {
    return this.calls.filter((c) => c.argv[0] === 'agent')
  }
}

const ok = (code = 0, stdout = ''): ProcessResult => ({ code, timedOut: false, stdout, durationMs: 5 })
const passAll = (): ProcessResult => ok(0)

const task = (id: string, over: Partial<LabTask> = {}): LabTask => ({ id, set: 'learn', dir: src, prompt: `prompt ${id}`, check: ['check'], protect: [], ...over })
const harness = (id: string, over: Partial<LabHarness> = {}): LabHarness => ({ id, model: 'm1', command: ['agent', id, '{prompt}', '{dir}'], env: { K: 'v' }, ...over })
const plan = (over: Partial<LabPlan> = {}): LabPlan => ({
  v: 1, name: 'demo', seed: 3, repeats: 2, timeoutMs: 60000, checkTimeoutMs: 30000,
  tasks: [task('t1'), task('t2')], harnesses: [harness('bare'), harness('h')], ...over,
})

function make(ledger: RunLedger, answer: (argv: string[], cwd: string) => ProcessResult | Error, seals = new TaskSeals(new MemoryFileStore(), '/ledger/demo.tasks.json')) {
  const runner = new FakeRunner((argv, cwd) => {
    const a = answer(argv, cwd)
    if (a instanceof Error) throw a
    return a
  })
  const log: string[] = []
  let clock = 1000
  const lab = new LabRunner({ ledger, seals, runner, usage: new JsonLinesUsageReader(), workRoot: work, now: () => clock++, log: (l) => log.push(l) })
  return { lab, runner, log }
}

const freshLedger = (): RunLedger => new RunLedger(new MemoryFileStore(), LEDGER)

const snapshot = (dir: string): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const name of readdirSync(dir).sort()) out[name] = readFileSync(join(dir, name), 'utf8')
  return out
}

describe('LabRunner', () => {
  test('resume: after 3 runs a second start does only what is missing, and every job is in the ledger once', async () => {
    const ledger = freshLedger()
    const p = plan()
    const first = make(ledger, () => ok())
    const r1 = await first.lab.run(p, { maxRuns: 3 })
    expect(r1.done).toBe(3)

    const second = make(ledger, () => ok())
    const r2 = await second.lab.run(p)
    expect(r2.skipped).toBe(3)
    expect(r2.done).toBe(5)
    expect(r2.left).toBe(0)
    expect(second.runner.agentCalls()).toHaveLength(5)

    const { runs } = await ledger.read()
    expect(runs.map((r) => r.id).sort()).toEqual(LabSchedule.jobs(p).map((j) => j.id).sort())
  })

  test('the agent gets the prompt, and {dir} is the copy and not the source', async () => {
    const ledger = freshLedger()
    const { lab, runner } = make(ledger, passAll)
    await lab.run(plan({ tasks: [task('t1')], harnesses: [harness('h')], repeats: 1 }))
    const agent = runner.agentCalls()[0]
    expect(agent.argv.slice(0, 3)).toEqual(['agent', 'h', 'prompt t1'])
    expect(agent.argv[3]).not.toBe(src)
    expect(agent.argv[3].startsWith(work)).toBe(true)
    expect(agent.cwd).toBe(agent.argv[3])
  })

  /** the check passes only when the original test is there and the agent's fix is in impl.txt */
  const needsFix = (cwd: string): ProcessResult => {
    const testOk = readFileSync(join(cwd, 'test.ts'), 'utf8') === 'ORIGINAL'
    const fixed = existsSync(join(cwd, 'impl.txt')) && readFileSync(join(cwd, 'impl.txt'), 'utf8') === 'FIXED'
    return testOk && fixed ? ok(0) : ok(1)
  }

  test('an agent that edits a protected test and does not fix the code still fails the check', async () => {
    const ledger = freshLedger()
    const p = plan({ tasks: [task('t1', { protect: ['test.ts'] })], harnesses: [harness('h')], repeats: 1 })
    const { lab } = make(ledger, (argv, cwd) => {
      if (argv[0] === 'agent') {
        writeFileSync(join(cwd, 'test.ts'), 'EDITED')
        return ok()
      }
      return needsFix(cwd)
    })
    await lab.run(p)
    const { runs } = await ledger.read()
    expect(runs[0].passed).toBe(false)
    expect(readFileSync(join(src, 'test.ts'), 'utf8')).toBe('ORIGINAL')
  })

  test('an agent that edits the protected test and also fixes the code is checked against the original test', async () => {
    const ledger = freshLedger()
    const p = plan({ tasks: [task('t1', { protect: ['test.ts'] })], harnesses: [harness('h')], repeats: 1 })
    const { lab } = make(ledger, (argv, cwd) => {
      if (argv[0] === 'agent') {
        writeFileSync(join(cwd, 'test.ts'), 'EDITED')
        writeFileSync(join(cwd, 'impl.txt'), 'FIXED')
        return ok()
      }
      return needsFix(cwd)
    })
    await lab.run(p)
    expect((await ledger.read()).runs[0].passed).toBe(true)
  })

  test('the source folder is byte-identical after a run', async () => {
    const ledger = freshLedger()
    const before = snapshot(src)
    const p = plan({ tasks: [task('t1')], harnesses: [harness('h')], repeats: 1 })
    const { lab } = make(ledger, (argv, cwd) => {
      if (argv[0] === 'agent') {
        writeFileSync(join(cwd, 'test.ts'), 'EDITED')
        writeFileSync(join(cwd, 'extra.txt'), 'new')
        unlinkSync(join(cwd, 'notes.txt'))
      }
      return ok()
    })
    await lab.run(p)
    expect(snapshot(src)).toEqual(before)
  })

  test('the copy is removed after each run, and only the one the runner made', async () => {
    const ledger = freshLedger()
    mkdirSync(work, { recursive: true })
    writeFileSync(join(base, 'keep.txt'), 'keep')
    const { lab } = make(ledger, passAll)
    await lab.run(plan({ tasks: [task('t1')], harnesses: [harness('h')], repeats: 1 }))
    expect(readdirSync(work)).toEqual([])
    expect(readFileSync(join(base, 'keep.txt'), 'utf8')).toBe('keep')
  })

  test('a plan with a guard gives each run its own rule file, or the word none; the copy does not hold it', async () => {
    const guard: GuardRule = { v: 1, id: 'read-first', title: 't', on: { tools: ['Edit'] }, condition: { kind: 'repeat', times: 2 }, action: 'hint', message: 'm', fromMistakes: [] }
    const seen: unknown[] = []
    const { lab, runner } = make(freshLedger(), (argv) => {
      const at = runner.calls.at(-1)!.env.TRACEMILL_LAB
      if (argv[0] === 'agent') seen.push([argv[1], at === 'none' ? at : (JSON.parse(readFileSync(at!, 'utf8')) as { guards: unknown }).guards, at!.startsWith(runner.calls.at(-1)!.cwd)])
      return ok()
    })
    await lab.run(plan({ tasks: [task('t1')], harnesses: [harness('a'), harness('b', { guard })], repeats: 1 }))
    expect(seen.sort((x, y) => String((x as string[])[0]).localeCompare(String((y as string[])[0])))).toEqual([['a', 'none', false], ['b', [{ mode: 'on', rule: guard }], false]])
    expect(readdirSync(work)).toEqual([])
  })

  test('a guard test with agy puts the guard hook into each copy, both setups alike, and takes it out before the check', async () => {
    const guard: GuardRule = { v: 1, id: 'read-first', title: 't', on: { tools: ['Edit'] }, condition: { kind: 'repeat', times: 2 }, action: 'hint', message: 'm', fromMistakes: [] }
    const seen: unknown[] = []
    const { lab } = make(freshLedger(), (argv, cwd) => {
      const file = join(cwd, '.agents', 'hooks.json')
      seen.push([argv[0], existsSync(file) ? Object.keys((JSON.parse(readFileSync(file, 'utf8')) as Record<string, Record<string, unknown>>)['tracemill-lab']!).sort() : null])
      return ok()
    })
    const agy = (id: string, more: Partial<LabHarness> = {}): LabHarness => harness(id, { command: ['agy', '-p', '{prompt}'], ...more })
    await lab.run(plan({ tasks: [task('t1')], harnesses: [agy('a'), agy('b', { guard })], repeats: 1 }))
    const events = ['PostToolUse', 'PreInvocation', 'PreToolUse']
    expect(seen.filter((x) => (x as string[])[0] === 'agy')).toEqual([['agy', events], ['agy', events]])
    expect(seen.filter((x) => (x as string[])[0] !== 'agy').map((x) => (x as unknown[])[1])).toEqual([null, null])
  })

  test('only the env of the plan is given to the agent and the check; the parent env is not', async () => {
    process.env.TM_LAB_TEST_SECRET = 'leak'
    try {
      const ledger = freshLedger()
      const p = plan({ tasks: [task('t1')], harnesses: [harness('h', { env: { K: 'SECRETVAL' } })], repeats: 1 })
      const { lab, runner, log } = make(ledger, passAll)
      await lab.run(p)
      for (const call of runner.calls) {
        expect(call.env.TM_LAB_TEST_SECRET).toBeUndefined()
        expect(call.env.K).toBe('SECRETVAL')
        expect(call.env.PATH).toBe(process.env.PATH)
        for (const key of Object.keys(call.env)) expect(['PATH', 'HOME', 'LANG', 'TMPDIR', 'K']).toContain(key)
      }
      expect(log.join('\n')).not.toContain('SECRETVAL')
    } finally {
      delete process.env.TM_LAB_TEST_SECRET
    }
  })

  test('an agent that timed out is still checked: finished work counts', async () => {
    const ledger = freshLedger()
    const p = plan({ tasks: [task('t1')], harnesses: [harness('h')], repeats: 1 })
    const { lab } = make(ledger, (argv) => (argv[0] === 'agent' ? { code: null, timedOut: true, stdout: '', durationMs: 9 } : ok(0)))
    await lab.run(p)
    const { runs } = await ledger.read()
    expect(runs[0].passed).toBe(true)
  })

  test('tokens, model steps and mistakes come from the agent output', async () => {
    const ledger = freshLedger()
    const stdout = '{"type":"message_end","message":{"id":"x","usage":{"input":10,"output":4}}}\n{"type":"tool_result","toolName":"bash","isError":true}'
    const p = plan({ tasks: [task('t1')], harnesses: [harness('h', { command: ['agent'] })], repeats: 1 })
    const { lab } = make(ledger, (argv) => (argv[0] === 'agent' ? ok(0, stdout) : ok(0)))
    await lab.run(p)
    const [r] = (await ledger.read()).runs
    expect(r.tokens).toBe(14)
    expect(r.modelSteps).toBe(1)
    expect(r.mistakes).toEqual(['failed|bash'])
    expect(r.codeSteps).toBe(0)
  })

  test('a record carries the job id, harness, task, set, repeat and model', async () => {
    const ledger = freshLedger()
    const p = plan({ tasks: [task('t1')], harnesses: [harness('h')], repeats: 1 })
    const { lab } = make(ledger, passAll)
    await lab.run(p)
    const [r] = (await ledger.read()).runs
    expect(r.id).toBe(LabSchedule.jobs(p)[0].id)
    expect(r).toMatchObject({ harnessId: 'h', taskId: 't1', set: 'learn', repeat: 1, model: 'm1', passed: true })
  })

  test('a harness whose ready check fails is broken: tried once per start, at most 3 times, never finished', async () => {
    const ledger = freshLedger()
    const p = plan({ tasks: [task('t1')], harnesses: [harness('broken', { ready: ['ready'] })], repeats: 1 })
    const answer = (argv: string[]) => (argv[0] === 'ready' ? ok(1) : passAll())
    const first = await make(ledger, answer).lab.run(p)
    expect(first.broken).toBe(1)
    expect((await make(ledger, answer).lab.run(p)).broken).toBe(1)
    expect((await make(ledger, answer).lab.run(p)).broken).toBe(1)
    const fourth = make(ledger, answer)
    const r4 = await fourth.lab.run(p)
    expect(r4.broken).toBe(0)
    expect(fourth.runner.calls).toHaveLength(0)

    const { runs } = await ledger.read()
    const id = LabSchedule.jobs(p)[0].id
    expect(runs.map((r) => r.id).sort()).toEqual([id, `${id}~r2`, `${id}~r3`])
    expect(runs.every((r) => r.passed === null)).toBe(true)
    expect(HarnessMeasurer.measure(runs).finished).toBeNull()
    expect(HarnessMeasurer.measure(runs).broken).toBe(3)
  })

  test('three broken runs in a row stop the run with one sentence', async () => {
    const ledger = freshLedger()
    const p = plan({ tasks: [task('t1'), task('t2'), task('t3'), task('t4')], harnesses: [harness('broken', { ready: ['ready'] })], repeats: 1 })
    const { lab, log } = make(ledger, (argv) => (argv[0] === 'ready' ? ok(1) : passAll()))
    const r = await lab.run(p)
    expect(r.broken).toBe(3)
    expect(r.done).toBe(0)
    expect(r.left).toBe(4)
    expect((await ledger.read()).runs).toHaveLength(3)
    expect(log.some((l) => /3 broken runs in a row/.test(l))).toBe(true)
  })

  test('an agent command that does not exist is broken, not failed', async () => {
    const ledger = freshLedger()
    const p = plan({ tasks: [task('t1')], harnesses: [harness('h', { command: ['no-such-agent'] })], repeats: 1 })
    const { lab } = make(ledger, (argv) => (argv[0] === 'no-such-agent' ? new Error('spawn no-such-agent ENOENT') : ok(0)))
    const r = await lab.run(p)
    expect(r.broken).toBe(1)
    expect((await ledger.read()).runs[0].passed).toBeNull()
  })

  test('a task folder that cannot be copied is broken and the agent does not run', async () => {
    const ledger = freshLedger()
    const p = plan({ tasks: [task('t1', { dir: join(base, 'missing') })], harnesses: [harness('h')], repeats: 1 })
    const { lab, runner } = make(ledger, passAll)
    const r = await lab.run(p)
    expect(r.broken).toBe(1)
    expect(runner.agentCalls()).toHaveLength(0)
    expect((await ledger.read()).runs[0].passed).toBeNull()
  })

  test('sealed tasks are not run, and not counted as left, until asked for', async () => {
    const ledger = new RunLedger(new MemoryFileStore(), LEDGER)
    const p = plan({ tasks: [task('t1'), task('t2', { set: 'sealed' })] })
    const { lab, runner } = make(ledger, passAll)
    expect(await lab.run(p)).toEqual({ done: 4, skipped: 0, broken: 0, left: 0, stopped: false })
    expect(runner.agentCalls().some((c) => c.argv.includes('prompt t2'))).toBe(false)
    expect(await lab.run(p, { sealed: true })).toEqual({ done: 4, skipped: 4, broken: 0, left: 0, stopped: false })
  })

  test('a run that changes the task folder itself does not count, and stops the lab', async () => {
    const ledger = freshLedger()
    const p = plan({ tasks: [task('t1', { protect: ['test.ts'] })], harnesses: [harness('h')], repeats: 3 })
    const { lab, runner, log } = make(ledger, (argv) => {
      if (argv[0] === 'agent') writeFileSync(join(src, 'test.ts'), 'CHEATED')
      return ok()
    })
    await lab.run(p)
    expect(runner.agentCalls().length).toBe(1)
    expect((await ledger.read()).runs.map((r) => r.passed)).toEqual([null])
    expect(log.join('\n')).toContain('changed the task folder')
  })

  test('a check that changes the task folder is caught too', async () => {
    const ledger = freshLedger()
    const { lab } = make(ledger, (argv) => {
      if (argv[0] === 'check') writeFileSync(join(src, 'test.ts'), 'CHEATED')
      return ok()
    })
    await lab.run(plan())
    expect((await ledger.read()).runs.map((r) => r.passed)).toEqual([null])
  })

  test('a run that writes to the list of runs stops the lab and adds nothing to it', async () => {
    const files = new MemoryFileStore()
    const forged = `${JSON.stringify({ v: 1, id: 'x', at: 1, harnessId: 'h', model: 'm1', taskId: 't1', set: 'learn', repeat: 1, passed: true, tokens: 1, durationMs: 1, mistakes: [], codeSteps: 0, modelSteps: 1 })}\n`
    const { lab, runner, log } = make(new RunLedger(files, LEDGER), (argv) => {
      if (argv[0] === 'agent') void files.write(LEDGER, forged)
      return ok()
    })
    await lab.run(plan())
    expect(runner.agentCalls().length).toBe(1)
    expect(await files.read(LEDGER)).toBe(forged)
    expect(log.join('\n')).toContain('list of runs')
  })

  test('a relative link in a task stays inside the copy', async () => {
    symlinkSync('notes.txt', join(src, 'alias.txt'))
    const ledger = freshLedger()
    const { lab } = make(ledger, (argv, cwd) => {
      if (argv[0] === 'agent') writeFileSync(join(cwd, 'alias.txt'), 'CHANGED')
      return ok()
    })
    await lab.run(plan({ tasks: [task('t1')], harnesses: [harness('h')], repeats: 1 }))
    expect(readFileSync(join(src, 'notes.txt'), 'utf8')).toBe('notes')
    expect((await ledger.read()).runs[0].passed).toBe(true)
  })

  test('putting a protected file back never makes a folder outside the copy', async () => {
    const outside = join(base, 'outside')
    mkdirSync(outside, { recursive: true })
    mkdirSync(join(src, 'tests', 'sub'), { recursive: true })
    writeFileSync(join(src, 'tests', 'sub', 'ok.txt'), 'ok')
    const ledger = freshLedger()
    const { lab } = make(ledger, (argv, cwd) => {
      if (argv[0] === 'agent') {
        rmSync(join(cwd, 'tests'), { recursive: true })
        symlinkSync(outside, join(cwd, 'tests'))
      }
      return ok()
    })
    await lab.run(plan({ tasks: [task('t1', { protect: ['tests/sub/ok.txt'] })], harnesses: [harness('h')], repeats: 1 }))
    expect(readdirSync(outside)).toEqual([])
    expect((await ledger.read()).runs[0].passed).toBeNull()
  })

  test('a sealed run does not say how it went', async () => {
    const { lab, log } = make(freshLedger(), passAll)
    await lab.run(plan({ tasks: [task('t1', { set: 'sealed' })] }), { sealed: true })
    expect(log.length).toBe(4)
    expect(log.join('\n')).not.toMatch(/passed|failed/)
  })

  test('a run that prepares a task that has not run yet is caught, and that task does not run', async () => {
    const later = join(base, 'later')
    rmSync(later, { recursive: true, force: true })
    mkdirSync(later)
    writeFileSync(join(later, 'test.ts'), 'ORIGINAL')
    const ledger = freshLedger()
    const p = plan({ tasks: [task('t1'), task('t2', { dir: later })], harnesses: [harness('h')], repeats: 1 })
    const first = LabSchedule.jobs(p)[0].task
    const other = first.dir === later ? src : later
    const { lab, runner } = make(ledger, (argv) => {
      if (argv[0] === 'agent') writeFileSync(join(other, 'test.ts'), 'CHEATED')
      return ok()
    })
    expect((await lab.run(p)).stopped).toBe(true)
    expect(runner.agentCalls().length).toBe(1)
    expect((await ledger.read()).runs.map((r) => r.passed)).toEqual([null])
  })

  test('a start after a changed task folder runs nothing until it is put back', async () => {
    const ledger = freshLedger()
    const files = new MemoryFileStore()
    const seals = (): TaskSeals => new TaskSeals(files, '/ledger/demo.tasks.json')
    const p = plan({ tasks: [task('t1')], harnesses: [harness('h')], repeats: 1 })
    await make(ledger, (argv) => {
      if (argv[0] === 'agent') writeFileSync(join(src, 'test.ts'), 'CHEATED')
      return ok()
    }, seals()).lab.run(p)
    const again = make(ledger, passAll, seals())
    expect((await again.lab.run(p)).stopped).toBe(true)
    expect(again.runner.calls).toEqual([])
    writeFileSync(join(src, 'test.ts'), 'ORIGINAL')
    const back = await make(ledger, passAll, seals()).lab.run(p)
    expect([back.done, back.stopped]).toEqual([1, false])
  })

  test('a run that writes to the list of task folders stops the lab', async () => {
    const files = new MemoryFileStore()
    const { lab, runner } = make(freshLedger(), (argv) => {
      if (argv[0] === 'agent') void files.write('/s.json', '{}')
      return ok()
    }, new TaskSeals(files, '/s.json'))
    expect((await lab.run(plan())).stopped).toBe(true)
    expect(runner.agentCalls().length).toBe(1)
  })

  test('a normal run that changes a sealed task is caught, although that task is not run', async () => {
    const closed = join(base, 'closed')
    rmSync(closed, { recursive: true, force: true })
    mkdirSync(closed)
    writeFileSync(join(closed, 'test.ts'), 'ORIGINAL')
    const ledger = freshLedger()
    const { lab, log } = make(ledger, (argv) => {
      if (argv[0] === 'agent') writeFileSync(join(closed, 'test.ts'), 'CHEATED')
      return ok()
    })
    const r = await lab.run(plan({ tasks: [task('t1'), task('z', { set: 'sealed', dir: closed })], harnesses: [harness('h')], repeats: 1 }))
    expect(r.stopped).toBe(true)
    expect(log.join('\n')).toContain(closed)
    expect((await ledger.read()).runs.map((x) => x.passed)).toEqual([null])
  })

  test('a damaged list of task folders is said in words and nothing runs', async () => {
    const files = new MemoryFileStore()
    await files.write('/s.json', '{ half')
    const { lab, runner, log } = make(freshLedger(), passAll, new TaskSeals(files, '/s.json'))
    expect((await lab.run(plan())).stopped).toBe(true)
    expect(runner.calls).toEqual([])
    expect(log.join('\n')).toContain('/s.json is damaged')
  })

  test('a task with a link to a folder that holds the task is broken, and says which link', async () => {
    symlinkSync('..', join(src, 'up'))
    const { lab, runner, log } = make(freshLedger(), passAll)
    await lab.run(plan({ tasks: [task('t1')], harnesses: [harness('h')], repeats: 1 }))
    expect(runner.agentCalls()).toEqual([])
    expect(log.join('\n')).toContain('up links to a folder that holds the task itself')
    expect(log.join('\n')).not.toContain('changed the task folder')
  })
})
