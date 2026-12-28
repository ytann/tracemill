import { describe, expect, test } from 'bun:test'

import { DEFAULT_CONFIG } from '../../hooks/process/config'
import type { ProcessEvent } from '../../hooks/process/event'
import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import { GuardFile } from '../../hooks/process/guard/guard-file'
import { NoticeFile } from '../../hooks/process/notices/notice-file'
import { SessionNotice } from '../../hooks/session-notice'
import type { CliEnv } from '../commands/cli-env'
import { MistakeMiner } from '../mining/mistake-miner'
import { TraceBuilder } from '../../hooks/process/analysis/trace-builder'
import { NoticeBuilder } from './notice-builder'

// a Monday noon, local time
const MONDAY = new Date(2026, 11, 21, 12).getTime()
const HOUR = 3_600_000

let seq = 0
const event = (task: number, over: Partial<ProcessEvent>): ProcessEvent => ({
  v: 1, id: `e${++seq}`, ts: MONDAY - 1000 * HOUR + task * HOUR + seq, run_id: 'r', session_id: 's1', task_id: `t${task}`, case: 'app', stage: 'Build',
  event_type: 'tool_call', raw_tool: 'Bash', command_head: 'bun', command_sub: 'test', file_paths: [], actor: { kind: 'main' }, intent: '', outcome: { status: 'ok', tests_passed: 1, tests_failed: 0 },
  tokens: { input: 1, output: 1, cache_read: 0, cache_write: 0 }, duration_ms: 1, commit_sha: '', source: 'live', approximate: false, ...over,
})
/** a task with `fails` failed test runs that then ends on a passing one, so it counts as finished */
const task = (n: number, fails = 0): ProcessEvent[] => [
  event(n, { event_type: 'user_prompt', raw_tool: '', command_head: '', command_sub: '', intent: 'add a thing', prompt_tag: 'new_request' }),
  ...Array.from({ length: fails }, () => event(n, { outcome: { status: 'fail' } })),
  event(n, {}),
]
const tasks = (from: number, count: number, fails = 0): ProcessEvent[] => Array.from({ length: count }, (_, i) => task(from + i, fails)).flat()

const world = () => {
  const files = new MemoryFileStore()
  let now = MONDAY
  const env: CliEnv = { pipelineDir: '/p', eventsRoot: '/p/events', files, out: () => {}, err: () => {}, now: () => now }
  const toasts: string[] = []
  const build = (events: ProcessEvent[], finishedTotal: number | null = null, warnings = true, caseName = 'app') =>
    NoticeBuilder.run(env, { caseName, events, config: { ...DEFAULT_CONFIG, warnings }, finishedTotal })
  const start = async (caseName = 'app'): Promise<string | undefined> => {
    const said = toasts.length
    const host = {
      read: async (p: string) => (await files.read(p)) ?? Promise.reject(new Error('missing')),
      write: (p: string, d: string) => files.write(p, d),
      toast: (t: string) => toasts.push(t),
    }
    await new SessionNotice(host, '/p', async () => now).show(caseName)
    return toasts[said]
  }
  return { files, build, start, at: (t: number) => { now = t } }
}

const labelOf = (events: ProcessEvent[]): string => MistakeMiner.mine(TraceBuilder.build(events, 'task'))[0]!.label

describe('the repeated mistake line', () => {
  test('first sight stores a baseline and says nothing; 3 more are said once, with the weekday of the baseline', async () => {
    const w = world()
    const log = [...task(1, 1), ...task(2, 1)]
    await w.build(log)
    expect(await w.start()).toBeUndefined()
    log.push(...task(3, 2))
    await w.build(log)
    expect(await w.start()).toBeUndefined()
    log.push(...task(4, 1))
    w.at(MONDAY + 48 * HOUR)
    await w.build(log)
    expect(await w.start()).toBe(`Tracemill: "${labelOf(log)}" happened 3 more times since Monday.  /process-view`)
    expect(await w.start()).toBeUndefined()
    // counted from the line just shown, on Wednesday
    log.push(...task(5, 2))
    await w.build(log)
    expect(await w.start()).toBeUndefined()
    log.push(...task(6, 1))
    w.at(MONDAY + 96 * HOUR)
    await w.build(log)
    expect(await w.start()).toContain('happened 3 more times since Wednesday.')
  })

  test('a line not shown yet is brought up to date, not lost', async () => {
    const w = world()
    const log = [...task(1, 1), ...task(2, 1)]
    await w.build(log)
    log.push(...task(3, 3))
    await w.build(log)
    log.push(...task(4, 1))
    await w.build(log)
    expect(await w.start()).toContain('happened 4 more times')
  })

  test('warnings off: nothing is written', async () => {
    const w = world()
    await w.build([...task(1, 1), ...task(2, 1)], 5, false)
    expect(await w.files.read('/p/notices/app.json')).toBeNull()
  })

  test('a damaged notice file says nothing', async () => {
    const w = world()
    await w.files.write('/p/notices/app.json', '{"v":1,')
    expect(await w.start()).toBeUndefined()
  })
})

describe('the 0 times line', () => {
  const guard = async (w: ReturnType<typeof world>, log: ProcessEvent[], mode: 'on' | 'watch' = 'on') => {
    const signature = MistakeMiner.mine(TraceBuilder.build(log, 'task'))[0]!.signature
    await w.files.write(GuardFile.path('/p', 'app'), GuardFile.text([{ mode, rule: { v: 1, id: 'repeat-guard', title: 't', on: { tools: ['Bash'] }, condition: { kind: 'repeat', times: 2 }, action: 'hint', message: 'm', fromMistakes: [signature] } }]))
  }

  test('after 10 more finished tasks without it, once', async () => {
    const w = world()
    const log = [...tasks(1, 4, 1), ...tasks(5, 2)]
    await guard(w, log)
    w.at(log[log.length - 1]!.ts + 1)
    await w.build(log)
    log.push(...tasks(1002, 9))
    await w.build(log)
    expect(await w.start()).toBeUndefined()
    log.push(...tasks(1011, 1))
    await w.build(log)
    expect(await w.start()).toBe(`Tracemill: "${labelOf(log)}" 0 times in your last 10 tasks, was 4 in 6.  /process-view`)
    log.push(...tasks(1012, 2))
    await w.build(log)
    expect(await w.start()).toBeUndefined()
  })

  test('not while it still happens, and not for a guard that only watches', async () => {
    for (const mode of ['on', 'watch'] as const) {
      const w = world()
      const log = tasks(1, 4, 1)
      await guard(w, log, mode)
      w.at(log[log.length - 1]!.ts + 1)
      await w.build(log)
      log.push(...tasks(1002, 10), ...(mode === 'on' ? task(1012, 1) : []))
      await w.build(log)
      expect((await w.start()) ?? '').not.toContain('0 times')
    }
  })
})

describe('the score line', () => {
  test('once ever, when the count is first seen to pass 20', async () => {
    const w = world()
    await w.build(task(1), 19)
    await w.build(task(1), 19, true, 'other')
    expect(await w.start()).toBeUndefined()
    await w.build(task(1), 20)
    await w.build(task(1), 20, true, 'other')
    expect(await w.start()).toBe('Tracemill: 20 tasks finished, so your score is no longer an early estimate.  /process-view')
    expect(await w.start('other')).toBeUndefined()
    await w.build(task(1), 25)
    expect(await w.start()).toBeUndefined()
  })

  test('someone who was never below 20 is not told', async () => {
    const w = world()
    await w.build(task(1), 500)
    expect(await w.start()).toBeUndefined()
    expect(NoticeFile.parse(await w.files.read('/p/notices/app.json'))?.pending).toBeNull()
  })
})
