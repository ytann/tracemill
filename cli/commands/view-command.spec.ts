import { describe, expect, spyOn, test } from 'bun:test'

import { DEFAULT_CONFIG } from '../../hooks/process/config'
import type { ProcessEvent } from '../../hooks/process/event'
import { EventStore } from '../../hooks/process/event-store'
import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import { OldTabScan } from '../evidence/old-tab-scan'
import { ReportBuilder } from '../report/report-builder'
import type { CliEnv } from './cli-env'
import { ViewCommand } from './view-command'

async function harness(events: ProcessEvent[] = []) {
  const out: string[] = []
  const err: string[] = []
  const files = new MemoryFileStore()
  const env: CliEnv = {
    pipelineDir: '/pipe',
    eventsRoot: '/pipe/events',
    files,
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    now: () => Date.UTC(2026, 11, 20, 12, 0, 0),
  }
  if (events.length > 0) {
    await new EventStore({ files, root: env.eventsRoot, config: DEFAULT_CONFIG, warn: () => {} }).append('demo', 's1', events)
  }
  return { env, out, err, files }
}

const sampleEvent: ProcessEvent = {
  v: 1,
  id: 's1:1',
  ts: Date.UTC(2026, 11, 18, 9, 0, 0),
  run_id: 'demo:r1',
  session_id: 's1',
  task_id: 't1',
  case: 'demo',
  stage: 'Build',
  event_type: 'tool_call',
  raw_tool: 'Read',
  command_head: '',
  command_sub: '',
  file_paths: ['src/app.ts'],
  actor: { kind: 'main', model: 'claude-sonnet-5-5' },
  intent: 'read app',
  outcome: { status: 'ok' },
  tokens: { input: 10, output: 20, cache_read: 0, cache_write: 0 },
  duration_ms: 500,
  commit_sha: '',
  source: 'live',
  approximate: false,
}

describe('ViewCommand v0.9 switchover and --legacy', () => {
  test('default builds the v0.9 ReportBuilder HTML', async () => {
    const { env, files, out } = await harness([sampleEvent])
    expect(await ViewCommand.run(['demo'], env)).toBe(0)
    const html = await files.read('/pipe/viewer/demo.html')
    expect(html).toContain('<title>Tracemill Report</title>')
    expect(OldTabScan.find(html ?? '')).toEqual([])
    expect(out[0]).toBe('wrote /pipe/viewer/demo.html')
    expect(out[1]).toBe('1 events')
    const md = await files.read('/pipe/viewer/demo.md')
    expect(md).toStartWith('# Process report: demo')
  })

  test('works out the report data once for the page and the report beside it', async () => {
    const h = await harness([sampleEvent])
    const collect = spyOn(ReportBuilder, 'collect')
    try {
      expect(await ViewCommand.run(['demo'], h.env)).toBe(0)
      expect(collect).toHaveBeenCalledTimes(1)
      expect(await h.files.read('/pipe/viewer/demo.md')).toContain('demo')
    } finally {
      collect.mockRestore()
    }
  })

  test('--legacy still builds the 0.8 ViewerBuilder HTML', async () => {
    const { env, files, out } = await harness([sampleEvent])
    expect(await ViewCommand.run(['demo', '--legacy'], env)).toBe(0)
    const html = await files.read('/pipe/viewer/demo.html')
    expect(html).toContain('Process tracking')
    expect(html).not.toContain('<title>Tracemill Report</title>')
    expect(out[0]).toBe('wrote /pipe/viewer/demo.html')
  })
})
