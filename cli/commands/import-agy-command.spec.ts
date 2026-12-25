import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { NodeFileStore } from '../node-file-store'
import type { CliEnv } from './cli-env'
import { ImportAgyCommand } from './import-agy-command'

const temps: string[] = []
const makeTemp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'tm-import-agy-'))
  temps.push(dir)
  return dir
}

const makeEnv = (root: string, now = Date.parse('2026-12-22T00:00:00Z')): { env: CliEnv; out: string[]; err: string[] } => {
  const out: string[] = []
  const err: string[] = []
  return {
    out,
    err,
    env: {
      pipelineDir: root,
      eventsRoot: join(root, 'events'),
      out: (s) => out.push(s),
      err: (s) => err.push(s),
      files: new NodeFileStore(),
      now: () => now,
      sessionNames: async () => new Map(),
      sessionBranches: async () => new Map(),
      readLine: async () => null,
    },
  }
}

const sampleTranscript = [
  JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-21T12:00:00Z', content: '<USER_REQUEST>add test</USER_REQUEST>' }),
  JSON.stringify({
    step_index: 1,
    type: 'PLANNER_RESPONSE',
    created_at: '2026-12-21T12:00:03Z',
    model: 'gemini-helium-high',
    input_tokens: 100,
    output_tokens: 40,
    tool_calls: [{ name: 'read_file', args: { Path: '/repo/a.ts' } }],
  }),
  JSON.stringify({ step_index: 2, type: 'GENERIC', status: 'DONE', created_at: '2026-12-21T12:00:04Z', content: 'ok' }),
].join('\n')

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('ImportAgyCommand', () => {
  test('imports a single transcript.jsonl and is idempotent on rerun', async () => {
    const dir = makeTemp()
    const transcriptDir = join(dir, 'brain', 'conv-1', '.system_generated', 'logs')
    mkdirSync(transcriptDir, { recursive: true })
    const file = join(transcriptDir, 'transcript.jsonl')
    writeFileSync(file, sampleTranscript)

    const { env, out, err } = makeEnv(dir)
    expect(await ImportAgyCommand.run([file, '--case', 'my-app'], env)).toBe(0)
    expect(err).toEqual([])
    expect(out[0]).toContain('imported 3 events from 1 sessions into my-app')

    out.length = 0
    expect(await ImportAgyCommand.run([file, '--case', 'my-app'], env)).toBe(0)
    expect(out[0]).toContain('imported 0 events from 0 sessions into my-app')
    expect(out[1]).toContain('3 events were already there')
  })

  test('discovers recent agy sessions with --recent', async () => {
    const dir = makeTemp()
    const agyDir = join(dir, 'agy')
    const transcriptDir = join(agyDir, 'brain', 'conv-recent', '.system_generated', 'logs')
    mkdirSync(transcriptDir, { recursive: true })
    writeFileSync(join(transcriptDir, 'transcript.jsonl'), sampleTranscript)

    const { env, out, err } = makeEnv(dir)
    expect(await ImportAgyCommand.run(['--recent', '7', '--agy-dir', agyDir], env)).toBe(0)
    expect(err).toEqual([])
    expect(out[0]).toContain('agy: 1 agy sessions, 3 new events')
    expect(out[1]).toContain('next: bun cli/main.ts migrate --root')
    expect(out[1]).toContain('bun cli/main.ts report agy')
  })

  test('--view builds the page of the case with the most events and prints its path', async () => {
    const dir = makeTemp()
    const agyDir = join(dir, 'agy')
    const transcriptDir = join(agyDir, 'brain', 'conv-view', '.system_generated', 'logs')
    mkdirSync(transcriptDir, { recursive: true })
    writeFileSync(join(transcriptDir, 'transcript.jsonl'), sampleTranscript)

    const { env, out, err } = makeEnv(dir)
    expect(await ImportAgyCommand.run(['--recent', '7', '--agy-dir', agyDir, '--view'], env)).toBe(0)
    expect(err).toEqual([])
    expect(out).toContain(`page: ${join(dir, 'viewer', 'agy.html')}`)
    expect(existsSync(join(dir, 'viewer', 'agy.html'))).toBe(true)
  })

  test('caseName takes a plain path or a file URI, and falls back to agy', () => {
    expect(ImportAgyCommand.caseName('/home/me/my-app')).toBe('my-app')
    expect(ImportAgyCommand.caseName('/home/me/my-app/')).toBe('my-app')
    expect(ImportAgyCommand.caseName('file:///home/me/my-app')).toBe('my-app')
    expect(ImportAgyCommand.caseName('file:///home/me/my%20app')).toBe('my_app')
    expect(ImportAgyCommand.caseName(JSON.stringify(['/home/me/shop', '/home/me/other']))).toBe('shop')
    expect(ImportAgyCommand.caseName(undefined)).toBe('agy')
    expect(ImportAgyCommand.caseName('')).toBe('agy')
  })

  test('rejects invalid usage cleanly', async () => {
    const dir = makeTemp()
    const { env, err } = makeEnv(dir)
    expect(await ImportAgyCommand.run([], env)).toBe(2)
    expect(err[0]).toContain('usage:')
  })
})

/** an agy folder with one session per workspace, newest last */
const agyWith = (dir: string, workspaces: string[]): string => {
  const agyDir = join(dir, 'agy')
  mkdirSync(agyDir, { recursive: true })
  const db = new Database(join(agyDir, 'conversation_summaries.db'))
  db.run('CREATE TABLE conversation_summaries (conversation_id TEXT, workspace_uris TEXT, last_modified_time TEXT)')
  workspaces.forEach((w, i) => {
    const logs = join(agyDir, 'brain', `conv-${i}`, '.system_generated', 'logs')
    mkdirSync(logs, { recursive: true })
    writeFileSync(join(logs, 'transcript.jsonl'), sampleTranscript)
    db.run('INSERT INTO conversation_summaries VALUES (?, ?, ?)', [`conv-${i}`, w, '2026-12-21T12:00:00Z'])
  })
  db.close()
  return agyDir
}

describe('ImportAgyCommand --recent', () => {
  test('says how many older sessions --max left out, and how to include them', async () => {
    const dir = makeTemp()
    const agyDir = agyWith(dir, ['/w/a', '/w/a', '/w/a'])
    const { env, out } = makeEnv(dir)
    expect(await ImportAgyCommand.run(['--recent', '7', '--agy-dir', agyDir, '--max', '1'], env)).toBe(0)
    expect(out.join('\n')).toContain('2 older sessions from the last 7 days were left out (the limit is 1). To include them, add: --max 3')
  })

  test('says nothing about a limit that left nothing out', async () => {
    const dir = makeTemp()
    const agyDir = agyWith(dir, ['/w/a'])
    const { env, out } = makeEnv(dir)
    expect(await ImportAgyCommand.run(['--recent', '7', '--agy-dir', agyDir], env)).toBe(0)
    expect(out.join('\n')).not.toContain('left out')
  })

  test('--build writes the report of every project, not only the one with most events', async () => {
    const dir = makeTemp()
    const agyDir = agyWith(dir, ['/w/alpha', '/w/alpha', '/w/beta'])
    const { env, out } = makeEnv(dir)
    expect(await ImportAgyCommand.run(['--recent', '7', '--agy-dir', agyDir, '--build'], env)).toBe(0)
    const wrote = out.filter((l) => l.startsWith('wrote ')).join('\n')
    expect(wrote).toContain('alpha')
    expect(wrote).toContain('beta')
  })
})
