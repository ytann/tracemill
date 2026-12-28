import { expect, test } from 'claude-code/testing'

import { ConfigLoader } from './config'
import type { ProcessConfig } from './config'
import type { ProcessEvent } from './event'
import { EventStore } from './event-store'
import { MemoryFileStore } from './fixtures/memory-file-store'

const ROOT = '/root'
const config = ConfigLoader.merge({ rotation: { maxBytes: 500, keep: 2 } })

function event(over: Partial<ProcessEvent> = {}): ProcessEvent {
  return {
    v: 1,
    id: 's1:tu-1',
    ts: 1000,
    run_id: 'r1',
    session_id: 's1',
    task_id: 't1',
    case: 'demo-app',
    stage: 'Backend',
    event_type: 'tool_call',
    raw_tool: 'Bash',
    command_head: 'pytest',
    command_sub: '',
    file_paths: [],
    actor: { kind: 'main' },
    intent: 'run tests',
    outcome: { status: 'ok' },
    tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
    duration_ms: 0,
    commit_sha: '',
    source: 'live',
    approximate: false,
    ...over,
  }
}

function store(files: MemoryFileStore, warnings: string[] = [], cfg: ProcessConfig = config): EventStore {
  return new EventStore({ files, root: ROOT, config: cfg, warn: (m) => warnings.push(m) })
}

test('two sessions of one case write separate files and read back sorted by ts', async () => {
  const files = new MemoryFileStore()
  const s = store(files, [], ConfigLoader.merge({}))
  await s.append('expense', 's1', [event({ id: 's1:a', ts: 3000, session_id: 's1' })])
  await s.append('expense', 's2', [event({ id: 's2:b', ts: 1000, session_id: 's2' })])
  await s.append('expense', 's1', [event({ id: 's1:c', ts: 2000, session_id: 's1' })])
  expect((await files.list(`${ROOT}/expense`)).sort().join(',')).toBe('s1.jsonl,s2.jsonl')
  const events = await s.readCase('expense')
  expect(events.map((e) => e.id).join(',')).toBe('s2:b,s1:c,s1:a')
})

test('same event id from hook and transcript merges field by field', async () => {
  const files = new MemoryFileStore()
  const s = store(files, [], ConfigLoader.merge({}))
  const hook = event({ id: 's1:tu-1', tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 }, intent: '' })
  const transcript = event({
    id: 's1:tu-1',
    source: 'backfill',
    tokens: { input: 100, output: 0, cache_read: 0, cache_write: 0 },
    intent: 'x',
  })
  await s.append('expense', 's1', [hook])
  await s.append('expense', 's1', [transcript], true)
  const events = await s.readCase('expense')
  expect(events.length).toBe(1)
  expect(events[0].tokens.input).toBe(100)
  expect(events[0].intent).toBe('x')
  expect(events[0].source).toBe('live')
})

test('rotation keeps the last keep segments and reads them back in order', async () => {
  const files = new MemoryFileStore()
  const s = store(files)
  for (let i = 1; i <= 8; i++) {
    await s.append('expense', 's1', [event({ id: `s1:e${i}`, ts: i * 1000, intent: 'x'.repeat(200) })])
  }
  const names = (await files.list(`${ROOT}/expense`)).sort()
  expect(names.join(',')).toBe('s1.6.jsonl.gz,s1.7.jsonl.gz,s1.jsonl')
  const events = await s.readCase('expense')
  expect(events.map((e) => e.id).join(',')).toBe('s1:e6,s1:e7,s1:e8')
})

test('failing writes warn once and never reject', async () => {
  const files = new MemoryFileStore()
  const warnings: string[] = []
  const s = store(files, warnings)
  files.fail(true)
  await s.append('expense', 's1', [event()])
  await s.append('expense', 's1', [event()])
  await s.append('expense', 's1', [event()])
  expect(warnings.length).toBe(1)
  expect(warnings[0].startsWith('event log write failed: ')).toBe(true)
})

test('torn last line is skipped, unknown future fields survive, unsafe case names are sanitised', async () => {
  const files = new MemoryFileStore()
  const s = store(files)
  const good = JSON.stringify({ ...event({ id: 's1:ok' }), future: 'kept' })
  await files.write(`${ROOT}/a_b_c/s1.jsonl`, `${good}\n{"id":"s1:torn","ts":`)
  const events = await s.readCase('a/b c')
  expect(events.length).toBe(1)
  expect(events[0].id).toBe('s1:ok')
  expect((events[0] as unknown as Record<string, unknown>).future).toBe('kept')
  await s.append('a/b c', 's2', [event({ id: 's2:x', session_id: 's2' })])
  expect(await files.read(`${ROOT}/a_b_c/s2.jsonl`)).not.toBe(null)
})

test('a log near the limit goes on in a next part, and all parts read back', async () => {
  const files = new MemoryFileStore()
  const s = new EventStore({ files, root: ROOT, config: ConfigLoader.merge({}), warn: () => undefined, partBytes: 2000 })
  for (let i = 0; i < 12; i++) await s.append('expense', 's1', [event({ id: `s1:e${i}`, ts: i })])
  const names = (await files.list(`${ROOT}/expense`)).sort()
  expect(names.length).toBeGreaterThan(2)
  expect(names.every((n) => /^s1(\.part\d+)?\.jsonl$/.test(n))).toBe(true)
  for (const n of names) expect(await files.size(`${ROOT}/expense/${n}`)).toBeLessThanOrEqual(2000)
  expect((await s.readCase('expense')).length).toBe(12)
})

test('one large batch is spread over parts, and a full log from before is left as it is', async () => {
  const files = new MemoryFileStore()
  const old = 'x'.repeat(3000)
  await files.write(`${ROOT}/expense/s1.jsonl`, old)
  const s = new EventStore({ files, root: ROOT, config: ConfigLoader.merge({}), warn: () => undefined, partBytes: 2000 })
  await s.append('expense', 's1', Array.from({ length: 12 }, (_, i) => event({ id: `s1:e${i}`, ts: i })))
  expect(await files.read(`${ROOT}/expense/s1.jsonl`)).toBe(old)
  for (const n of await files.list(`${ROOT}/expense`)) if (n !== 's1.jsonl') expect(await files.size(`${ROOT}/expense/${n}`)).toBeLessThanOrEqual(2000)
  expect((await s.readCase('expense')).length).toBe(12)
})

test('damaged lines are said with their number; a last line still being written is not', async () => {
  const files = new MemoryFileStore()
  const warnings: string[] = []
  await files.write(`${ROOT}/demo/s1.jsonl`, '{"v":1,"id"\nnot json\n{"v":1,"to')
  expect(await store(files, warnings).readCase('demo')).toEqual([])
  expect(warnings).toEqual(['2 damaged lines in the logs of demo: skipped, so counts can be too low'])
})

test('a project name of dots does not lead out of the logs folder', async () => {
  const files = new MemoryFileStore()
  await files.write('/secret.jsonl', `${JSON.stringify(event())}\n`)
  for (const name of ['.', '..', '...']) expect(await store(files).readCase(name)).toEqual([])
})
