import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { ConfigLoader } from '../../hooks/process/config'
import { EventStore } from '../../hooks/process/event-store'
import { Harness } from '../../hooks/process/harness'
import { NodeFileStore } from '../node-file-store'
import { AgyHookCommand, type AgyHookDeps } from './agy-hook-command'
import type { CliEnv } from './cli-env'

const temps: string[] = []
const makeTemp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'tm-agy-hook-'))
  temps.push(dir)
  return dir
}

const makeEnv = (pipelineDir: string): { env: CliEnv; out: string[]; err: string[] } => {
  const out: string[] = []
  const err: string[] = []
  return {
    out,
    err,
    env: {
      pipelineDir,
      eventsRoot: join(pipelineDir, 'events'),
      out: (s) => out.push(s),
      err: (s) => err.push(s),
      files: new NodeFileStore(),
      now: () => Date.parse('2026-12-22T00:00:00Z'),
      sessionNames: async () => ({}),
      sessionBranches: async () => ({}),
      readLine: async () => null,
    },
  }
}

const makeDeps = (stdin: string): { deps: AgyHookDeps; spawned: string[][] } => {
  const spawned: string[][] = []
  return {
    spawned,
    deps: {
      stdin: async () => stdin,
      spawnDetached: (args) => {
        spawned.push(args)
      },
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

/** a made-up agy session: <root>/brain/<id>/.system_generated/logs/transcript.jsonl; returns that file */
const makeSession = (root: string, id: string): string => {
  const logs = join(root, 'brain', id, '.system_generated', 'logs')
  mkdirSync(logs, { recursive: true })
  const file = join(logs, 'transcript.jsonl')
  writeFileSync(file, sampleTranscript)
  return file
}

/** the stop payload agy sends; transcriptPath is the full log, the sibling transcript.jsonl is what gets read */
const payload = (transcriptPath: string, workspacePaths: string[] = ['/home/me/my-app'], cwd = '/home/me/my-app'): string =>
  JSON.stringify({ conversationId: 'conv-1', transcriptPath, workspacePaths, cwd })

const fullPath = (file: string): string => join(dirname(file), 'transcript_full.jsonl')

const storeEvents = async (root: string, name: string) => new EventStore({ files: new NodeFileStore(), root, config: ConfigLoader.merge(null) }).readCase(name)

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('AgyHookCommand: the hook (no arguments)', () => {
  test('a good payload prints {} and spawns the record step on the sibling transcript.jsonl under the workspace case', async () => {
    const dir = makeTemp()
    const file = makeSession(dir, 'conv-1')
    const { env, out, err } = makeEnv(dir)
    const { deps, spawned } = makeDeps(payload(fullPath(file)))
    expect(await AgyHookCommand.run([], env, deps)).toBe(0)
    expect(out).toEqual(['{}'])
    expect(err).toEqual([])
    expect(spawned).toEqual([['agy-hook', '--record', file, '--case', 'my-app']])
  })

  test('garbage or empty stdin still prints {}, returns 0 and spawns nothing', async () => {
    for (const stdin of ['not json at all', '', '[1,2]', 'null']) {
      const dir = makeTemp()
      const { env, out } = makeEnv(dir)
      const { deps, spawned } = makeDeps(stdin)
      expect(await AgyHookCommand.run([], env, deps)).toBe(0)
      expect(out).toEqual(['{}'])
      expect(spawned).toEqual([])
    }
  })

  test('a missing transcriptPath or a missing transcript prints {} and spawns nothing', async () => {
    const dir = makeTemp()
    const { env, out } = makeEnv(dir)
    const noPath = makeDeps(JSON.stringify({ conversationId: 'x', workspacePaths: ['/home/me/my-app'] }))
    expect(await AgyHookCommand.run([], env, noPath.deps)).toBe(0)
    expect(noPath.spawned).toEqual([])
    const gone = makeDeps(payload(join(dir, 'brain', 'nope', '.system_generated', 'logs', 'transcript_full.jsonl')))
    expect(await AgyHookCommand.run([], env, gone.deps)).toBe(0)
    expect(gone.spawned).toEqual([])
    expect(out).toEqual(['{}', '{}'])
  })

  test('no workspace falls back to the cwd, and then to the case agy', async () => {
    const dir = makeTemp()
    const file = makeSession(dir, 'conv-2')
    const { env } = makeEnv(dir)
    const fromCwd = makeDeps(payload(fullPath(file), [], '/srv/other-project'))
    await AgyHookCommand.run([], env, fromCwd.deps)
    expect(fromCwd.spawned).toEqual([['agy-hook', '--record', file, '--case', 'other-project']])
    const none = makeDeps(JSON.stringify({ transcriptPath: fullPath(file) }))
    await AgyHookCommand.run([], env, none.deps)
    expect(none.spawned).toEqual([['agy-hook', '--record', file, '--case', 'agy']])
  })
})

describe('AgyHookCommand: the record step', () => {
  test('imports the one file with harness agy and writes the viewer page', async () => {
    const dir = makeTemp()
    const file = makeSession(dir, 'conv-3')
    const { env, out, err } = makeEnv(dir)
    expect(await AgyHookCommand.run(['--record', file, '--case', 'my-app'], env, makeDeps('').deps)).toBe(0)
    expect(out).toEqual([])
    expect(err).toEqual([])
    const events = await storeEvents(env.eventsRoot, 'my-app')
    expect(events.length).toBe(3)
    expect(events.every((e) => Harness.of(e) === 'agy')).toBe(true)
    expect(existsSync(join(dir, 'viewer')) && readdirSync(join(dir, 'viewer'))).toContain('my-app.html')
  })

  test('running the record step twice adds no events', async () => {
    const dir = makeTemp()
    const file = makeSession(dir, 'conv-4')
    const { env } = makeEnv(dir)
    await AgyHookCommand.run(['--record', file, '--case', 'my-app'], env, makeDeps('').deps)
    await AgyHookCommand.run(['--record', file, '--case', 'my-app'], env, makeDeps('').deps)
    expect((await storeEvents(env.eventsRoot, 'my-app')).length).toBe(3)
  })

  test('a fresh lock held by someone else makes the step wait, then it runs', async () => {
    const dir = makeTemp()
    const file = makeSession(dir, 'conv-5')
    const lock = join(dir, 'agy-record.lock')
    writeFileSync(lock, '4242')
    setTimeout(() => rmSync(lock, { force: true }), 700)
    const { env } = makeEnv(dir)
    const started = Date.now()
    expect(await AgyHookCommand.run(['--record', file, '--case', 'my-app'], env, makeDeps('').deps)).toBe(0)
    expect(Date.now() - started).toBeGreaterThanOrEqual(500)
    expect(existsSync(lock)).toBe(false)
  })

  test('a stale lock, older than 5 minutes, is removed and the step runs at once', async () => {
    const dir = makeTemp()
    const file = makeSession(dir, 'conv-6')
    const lock = join(dir, 'agy-record.lock')
    writeFileSync(lock, '4242')
    const old = new Date(Date.now() - 10 * 60_000)
    utimesSync(lock, old, old)
    const { env } = makeEnv(dir)
    expect(await AgyHookCommand.run(['--record', file, '--case', 'my-app'], env, makeDeps('').deps)).toBe(0)
    expect(existsSync(lock)).toBe(false)
  })

  test('errors go to agy-hook.log, not to the terminal', async () => {
    const dir = makeTemp()
    const { env, out, err } = makeEnv(dir)
    const missing = join(dir, 'brain', 'gone', '.system_generated', 'logs', 'transcript.jsonl')
    expect(await AgyHookCommand.run(['--record', missing, '--case', 'my-app'], env, makeDeps('').deps)).toBe(1)
    expect(out).toEqual([])
    expect(err).toEqual([])
    expect(readFileSync(join(dir, 'agy-hook.log'), 'utf8')).toContain('cannot read')
  })
})

test('agy-hook: a turn of a lab run is not recorded into the user\'s logs', async () => {
  const dir = makeTemp()
  writeFileSync(join(dir, 'transcript.jsonl'), sampleTranscript)
  const { env, out } = makeEnv(join(dir, 'pipeline'))
  const { deps, spawned } = makeDeps(JSON.stringify({ transcriptPath: join(dir, 'transcript_full.jsonl'), workspacePaths: ['/work/app'] }))
  for (const lab of ['none', '/x/rules-a.json']) {
    process.env.TRACEMILL_LAB = lab
    try {
      expect(await AgyHookCommand.run([], env, deps)).toBe(0)
    } finally {
      delete process.env.TRACEMILL_LAB
    }
  }
  expect(spawned).toEqual([])
  expect(out).toEqual(['{}', '{}'])
})

test('agy-hook: the judge\'s own agy calls are not recorded as sessions', async () => {
  const dir = makeTemp()
  writeFileSync(join(dir, 'transcript.jsonl'), sampleTranscript)
  const { env } = makeEnv(join(dir, 'pipeline'))
  const at = (workspace: string) => makeDeps(JSON.stringify({ transcriptPath: join(dir, 'transcript_full.jsonl'), workspacePaths: [workspace] }))
  const named = at('/tmp/tracemill-judge-agy')
  await AgyHookCommand.run([], env, named.deps)
  const marked = at('/work/app')
  process.env.TRACEMILL_JUDGE = '1'
  try {
    await AgyHookCommand.run([], env, marked.deps)
  } finally {
    delete process.env.TRACEMILL_JUDGE
  }
  expect([...named.spawned, ...marked.spawned]).toEqual([])
})
