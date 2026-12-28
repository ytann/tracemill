import { afterAll, beforeAll, expect, test } from 'bun:test'
import { chmodSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, existsSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { NodeFileStore } from './node-file-store'
import { DEFAULT_CONFIG } from '../hooks/process/config'
import { EventStore } from '../hooks/process/event-store'
import { SCHEMA_VERSION } from '../hooks/process/event'
import type { ProcessEvent } from '../hooks/process/event'

let root = ''

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'node-file-store-'))
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

test('node file store: missing files read as null, 0 and []', async () => {
  const store = new NodeFileStore()
  const missing = join(root, 'nothing', 'x.jsonl')
  expect(await store.read(missing)).toBeNull()
  expect(await store.readFrom(missing, 0)).toBeNull()
  expect(await store.readGz(missing)).toBeNull()
  expect(await store.size(missing)).toBe(0)
  expect(await store.list(join(root, 'nothing'))).toEqual([])
})

test('node file store: append creates folders and reads back', async () => {
  const store = new NodeFileStore()
  const path = join(root, 'a', 'b', 's1.jsonl')
  await store.append(path, 'one\n')
  await store.append(path, 'two\n')
  expect(await store.read(path)).toBe('one\ntwo\n')
  expect(await store.size(path)).toBe(8)
  expect(await store.readFrom(path, 4)).toBe('two\n')
  expect(await store.list(join(root, 'a', 'b'))).toEqual(['s1.jsonl'])
})

test('node file store: write, rename, remove', async () => {
  const store = new NodeFileStore()
  const from = join(root, 'ops', 'from.txt')
  const to = join(root, 'ops', 'to.txt')
  await store.write(from, 'hello')
  await store.rename(from, to)
  expect(await store.read(from)).toBeNull()
  expect(await store.read(to)).toBe('hello')
  await store.remove(to)
  expect(await store.read(to)).toBeNull()
  await store.remove(to)
})

test('node file store: gzip writes the target, removes the source, readGz reads it back', async () => {
  const store = new NodeFileStore()
  const from = join(root, 'gz', 's2.1.jsonl')
  await store.write(from, 'packed text\n')
  await store.gzip(from, `${from}.gz`)
  expect(existsSync(from)).toBe(false)
  expect(existsSync(`${from}.gz`)).toBe(true)
  expect(await store.readGz(`${from}.gz`)).toBe('packed text\n')
  expect(await store.readGz(join(root, 'gz', 'none.gz'))).toBeNull()
})

test('node file store: rotation through EventStore keeps every event readable', async () => {
  const warnings: string[] = []
  const store = new EventStore({
    files: new NodeFileStore(),
    root: join(root, 'events'),
    config: { ...DEFAULT_CONFIG, rotation: { maxBytes: 200, keep: 5 } },
    warn: (m) => warnings.push(m),
  })
  const all: ProcessEvent[] = []
  for (let i = 0; i < 6; i++) {
    const batch = [event(i)]
    all.push(...batch)
    await store.append('case1', 's3', batch)
  }
  const names = await new NodeFileStore().list(join(root, 'events', 'case1'))
  expect(names.some((n) => n.endsWith('.jsonl.gz'))).toBe(true)
  const read = await store.readCase('case1')
  expect(read.map((e) => e.id).sort()).toEqual(all.map((e) => e.id).sort())
  expect(warnings).toEqual([])
})

function event(i: number): ProcessEvent {
  return {
    v: SCHEMA_VERSION,
    id: `s3:e${i}`,
    ts: 1000 + i,
    run_id: 'case1:run-1',
    session_id: 's3',
    task_id: 'T-1',
    case: 'case1',
    stage: 'Requirements',
    event_type: 'tool_call',
    raw_tool: 'Read',
    command_head: '',
    command_sub: '',
    file_paths: ['/x/y.ts'],
    actor: { kind: 'main' },
    intent: 'read a file',
    outcome: { status: 'ok' },
    tokens: { input: 1, output: 2, cache_read: 0, cache_write: 0 },
    duration_ms: 5,
    commit_sha: '',
    source: 'live',
    approximate: false,
  }
}

test('node file store: what it creates is for its owner only, and an open older file is closed', async () => {
  const store = new NodeFileStore()
  const mode = (path: string) => statSync(path).mode & 0o777
  const dir = join(root, 'private')
  await store.append(join(dir, 'a.jsonl'), 'x\n')
  await store.write(join(dir, 'b.html'), 'x')
  await store.gzip(join(dir, 'a.jsonl'), join(dir, 'a.gz'))
  writeFileSync(join(dir, 'old.html'), 'x')
  chmodSync(join(dir, 'old.html'), 0o664)
  await store.write(join(dir, 'old.html'), 'y')
  expect([dir, join(dir, 'a.gz'), join(dir, 'b.html'), join(dir, 'old.html')].map(mode)).toEqual([0o700, 0o600, 0o600, 0o600])
})

test('node file store: a write is swapped in whole: a link stays a link, nothing is left beside it, a failed one keeps the old text', async () => {
  const store = new NodeFileStore()
  const dir = join(root, 'swap')
  await store.write(join(dir, 'real.json'), 'old')
  symlinkSync(join(dir, 'real.json'), join(dir, 'link.json'))
  await store.write(join(dir, 'link.json'), 'new')
  expect(lstatSync(join(dir, 'link.json')).isSymbolicLink()).toBe(true)
  expect(readFileSync(join(dir, 'real.json'), 'utf8')).toBe('new')
  await Promise.all(Array.from({ length: 20 }, (_, i) => store.write(join(dir, 'real.json'), `text ${i}`)))
  expect(readFileSync(join(dir, 'real.json'), 'utf8')).toMatch(/^text \d+$/)
  expect(readdirSync(dir).sort()).toEqual(['link.json', 'real.json'])
  chmodSync(join(dir, 'real.json'), 0o400)
  await expect(store.write(join(dir, 'real.json'), 'no')).rejects.toThrow()
  expect(readFileSync(join(dir, 'real.json'), 'utf8')).toMatch(/^text/)
})

test('node file store: writes at the same moment do not fail each other, through a link too', async () => {
  const store = new NodeFileStore()
  const dir = join(root, 'race')
  await store.write(join(dir, 'sub', 'real.json'), 'old')
  symlinkSync(join('sub', 'real.json'), join(dir, 'link.json'))
  symlinkSync('link.json', join(dir, 'twice.json'))
  symlinkSync('sub', join(dir, 'folder'))
  symlinkSync(join('..', 'link.json'), join(dir, 'sub', 'up.json'))
  const paths = ['sub/real.json', 'link.json', 'twice.json', 'folder/real.json', 'folder/up.json'].map((p) => join(dir, p))
  for (let round = 0; round < 40; round++) await Promise.all(Array.from({ length: 25 }, (_, i) => store.write(paths[i % paths.length]!, `text ${i}`)))
  expect(readFileSync(join(dir, 'sub', 'real.json'), 'utf8')).toMatch(/^text \d+$/)
  expect(readdirSync(dir).sort()).toEqual(['folder', 'link.json', 'sub', 'twice.json'])
  expect(readdirSync(join(dir, 'sub')).sort()).toEqual(['real.json', 'up.json'])
  for (const p of ['link.json', 'twice.json', 'sub/up.json']) expect(lstatSync(join(dir, p)).isSymbolicLink()).toBe(true)
})

test('node file store: a log line that was cut short stays alone, other files are only added to, a file is no folder', async () => {
  const store = new NodeFileStore()
  const log = join(root, 'cut.jsonl')
  writeFileSync(log, '{"a":1}\n{"b":')
  await store.append(log, '{"c":3}\n')
  await store.append(log, '{"d":4}\n')
  expect(readFileSync(log, 'utf8')).toBe('{"a":1}\n{"b":\n{"c":3}\n{"d":4}\n')
  const mine = join(root, 'mine.md')
  writeFileSync(mine, '# Mine')
  await store.append(mine, ' more')
  expect(readFileSync(mine, 'utf8')).toBe('# Mine more')
  expect(await store.list(mine)).toEqual([])
  writeFileSync(join(root, 'bad.jsonl.gz'), 'not gzip')
  await expect(store.readGz(join(root, 'bad.jsonl.gz'))).rejects.toThrow('bad.jsonl.gz cannot be read')
})
