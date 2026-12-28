import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { DemoCommand } from '../demo/demo-command'
import { ReportCommand } from './report-command'
import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import type { CliEnv } from './cli-env'

// builds the whole demo report: about 2 s here, over 5 s on a busy CI machine. The speed tests are elsewhere
setDefaultTimeout(30_000)

function env(files: MemoryFileStore): { env: CliEnv; out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  return {
    env: {
      pipelineDir: '/tmp/tm-pipe',
      eventsRoot: '/tmp/tm-events',
      out: (s) => out.push(s),
      err: (s) => err.push(s),
      files,
      now: () => Date.UTC(2026, 11, 20),
    },
    out,
    err,
  }
}

describe('ReportCommand', () => {
  test('--demo writes a self-contained five-tab report HTML', async () => {
    const files = new MemoryFileStore()
    const { env: e, out } = env(files)
    const code = await ReportCommand.run(['--demo', '--out', '/tmp/r.html'], e)
    expect(code).toBe(0)
    expect(out.some((l) => l.includes('wrote /tmp/r.html'))).toBe(true)
    const html = await files.read('/tmp/r.html')
    expect(html).not.toBeNull()
    expect(html!).toContain('Tracemill Report')
  })

  test('--demo writes facts.json beside the page, the same bytes on a second run at another clock time', async () => {
    const first = new MemoryFileStore()
    await ReportCommand.run(['--demo', '--out', '/tmp/r.html'], env(first).env)
    const second = new MemoryFileStore()
    const later = env(second).env
    await ReportCommand.run(['--demo', '--out', '/tmp/r.html'], { ...later, now: () => Date.UTC(2027, 0, 5) })
    const facts = await first.read('/tmp/r.facts.json')
    expect(JSON.parse(facts!).schema).toBe('tracemill.facts')
    expect(await second.read('/tmp/r.facts.json')).toBe(facts)
    expect(await second.read('/tmp/r.html')).toBe(await first.read('/tmp/r.html'))
  })

  test('--demo shows the same token uses as the demo command', async () => {
    const uses = async (run: (e: CliEnv) => Promise<number>): Promise<unknown> => {
      const files = new MemoryFileStore()
      expect(await run(env(files).env)).toBe(0)
      return JSON.parse(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec((await files.read('/tmp/r.html'))!)![1]!).tokenEfficiency
    }
    const demo = await uses((e) => DemoCommand.run(['--out', '/tmp/r.html'], e))
    expect(demo).toBeDefined()
    expect(await uses((e) => ReportCommand.run(['--demo', '--out', '/tmp/r.html'], e))).toEqual(demo)
  })

  test('missing database without --demo exits 1 with plain message', async () => {
    const files = new MemoryFileStore()
    const { env: e, err } = env(files)
    const code = await ReportCommand.run(['demo-shop', '--db', '/tmp/no-such.db'], e)
    expect(code).toBe(1)
    expect(err.join('\n')).toContain('migrate')
  })
})
