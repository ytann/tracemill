import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import { FactsFile } from '../report/facts/facts-file'
import { FactFixture } from '../report/fixtures/fact-fixture'
import type { CliEnv } from './cli-env'
import { FactsCommand } from './facts-command'

// builds the whole demo report: about 2 s here, over 5 s on a busy CI machine. The speed tests are elsewhere
setDefaultTimeout(30_000)

function env(files: MemoryFileStore): { env: CliEnv; out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  return {
    env: { pipelineDir: '/tmp/tm-pipe', eventsRoot: '/tmp/tm-events', out: (s) => out.push(s), err: (s) => err.push(s), files, now: () => Date.UTC(2026, 11, 20) },
    out,
    err,
  }
}

describe('FactsCommand', () => {
  test('--demo prints the facts of the made-up case as facts.json text', async () => {
    const { env: e, out } = env(new MemoryFileStore())
    expect(await FactsCommand.run(['--demo'], e)).toBe(0)
    const parsed = JSON.parse(out.join('\n'))
    expect(parsed.schema).toBe('tracemill.facts')
    expect(parsed.facts.map((f: { id: string }) => f.id)).toContain('time.loopShare')
  })

  test('--diff lists each changed figure, and says when nothing changed', async () => {
    const files = new MemoryFileStore()
    const a = FactFixture.data().facts!
    const b = { ...a, facts: a.facts.map((f) => (f.id === 'tasks.all' ? { ...f, value: 27 } : f)) }
    await files.write('/a.json', FactsFile.text(a))
    await files.write('/b.json', FactsFile.text(b))
    const one = env(files)
    expect(await FactsCommand.run(['--diff', '/a.json', '/b.json'], one.env)).toBe(0)
    expect(one.out).toEqual(['tasks.all: 26 → 27'])
    const two = env(files)
    expect(await FactsCommand.run(['--diff', '/a.json', '/a.json'], two.env)).toBe(0)
    expect(two.out).toEqual(['no differences'])
  })

  test('a file that is not facts.json is refused with the schema error', async () => {
    const files = new MemoryFileStore()
    await files.write('/a.json', '{"schema":"other"}')
    const { env: e, err } = env(files)
    expect(await FactsCommand.run(['--diff', '/a.json', '/a.json'], e)).toBe(1)
    expect(err[0]).toContain('/a.json is not a facts file')
  })

  test('no case and no flag prints usage and exits 2', async () => {
    const { env: e, err } = env(new MemoryFileStore())
    expect(await FactsCommand.run([], e)).toBe(2)
    expect(err[0]).toContain('usage: facts')
  })
})
