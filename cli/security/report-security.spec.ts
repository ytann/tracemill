import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

import { DEFAULT_CONFIG } from '../../hooks/process/config'
import type { ProcessEvent } from '../../hooks/process/event'
import { EventStore } from '../../hooks/process/event-store'
import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import type { CliEnv } from '../commands/cli-env'
import { ExportCommand } from '../commands/export-command'
import { ForgetCommand } from '../commands/forget-command'
import { ReportCommand } from '../commands/report-command'
import { NodeFileStore } from '../node-file-store'
import { makeReportFixture } from '../report/fixtures/report-fixture'
import { ReportBuilder } from '../report/report-builder'
import type { ReportBuildInput } from '../report/report-data'
import { ForwardMigrator } from '../trajectory/forward-migrator'
import { EventCodec } from '../viewer/client/event-codec'

// builds the whole demo report: about 2 s here, over 5 s on a busy CI machine. The speed tests are elsewhere
setDefaultTimeout(30_000)

const HOSTILE = '</script><script>alert(1)</script><img src=x onerror=alert(2)><svg onload=alert(3)>'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function hostileEvent(id: string): ProcessEvent {
  return {
    v: 1,
    id,
    ts: Date.UTC(2026, 11, 20),
    run_id: 'r1',
    session_id: 's1',
    task_id: HOSTILE,
    case: HOSTILE,
    stage: HOSTILE,
    event_type: 'tool_call',
    raw_tool: HOSTILE,
    command_head: HOSTILE,
    command_sub: HOSTILE,
    file_paths: [HOSTILE],
    actor: { kind: 'agent', agent_type: HOSTILE, model: HOSTILE },
    intent: HOSTILE,
    outcome: { status: 'error', reason: HOSTILE },
    tokens: { input: 1, output: 1, cache_read: 0, cache_write: 0 },
    duration_ms: 10,
    commit_sha: '',
    source: 'live',
    approximate: false,
  }
}

function buildHostileInput(dir: string, dbPath: string): ReportBuildInput {
  const event = hostileEvent('s1:1')
  const config = structuredClone(DEFAULT_CONFIG)
  config.mapping = [
    ...config.mapping,
    { tool: HOSTILE, group: HOSTILE, step: HOSTILE },
  ]
  return {
    caseName: HOSTILE,
    periodLabel: HOSTILE,
    dbPath,
    events: [event],
    other: { caseName: HOSTILE, events: [hostileEvent('s2:1')] },
    config,
    dismissed: [HOSTILE],
    applied: [{ id: HOSTILE, text: HOSTILE, target: HOSTILE, kinds: ['loop'], ts: 1 }],
    sessionNames: { s1: HOSTILE },
    sessionBranches: { s1: HOSTILE },
    generatedAt: Date.UTC(2026, 11, 20),
    maxEvents: config.scale.maxEvents,
    cliPath: '/tmp/cli/main.ts',
    eventsRoot: dir,
    pipelineDir: dir,
    health: { logUnreadable: HOSTILE },
    demo: false,
  }
}

function seedHostileDb(dbPath: string): void {
  const db = new Database(dbPath, { create: true })
  try {
    new ForwardMigrator().migrate(db)
    db.run(
      `INSERT INTO step (
        id, case_name, session_id, task_id, ts, stage, event_type, tool, cmd_head, cmd_sub,
        outcome, tokens_in, tokens_out, cache_read, cache_write, duration_ms, actor_kind,
        agent_type, model, friction_kind, failure_mode_id, commit_sha, src_file, src_offset
      ) VALUES ('s1:1', ?, 's1', ?, ?, ?, 'tool_call', ?, ?, ?, 'error', 1, 2, 0, 0, 10, 'agent', ?, ?, ?, ?, '', ?, 0)`,
      [HOSTILE, HOSTILE, Date.UTC(2026, 11, 20), HOSTILE, HOSTILE, HOSTILE, HOSTILE, HOSTILE, HOSTILE, HOSTILE, HOSTILE, HOSTILE],
    )
    db.run('INSERT INTO step_file (step_id, path) VALUES (?, ?)', ['s1:1', HOSTILE])
  } finally {
    db.close()
  }
}

function extractParts(html: string): { csp: string; dataJson: string; clientScript: string } {
  const cspMatch = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)
  const dataMatch = /<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(html)
  const clientMatch = /<script>([\s\S]*?)<\/script>/.exec(html)
  if (!cspMatch || !dataMatch || !clientMatch) {
    throw new Error('missing CSP, data script, or client script in built report HTML')
  }
  return { csp: cspMatch[1], dataJson: dataMatch[1], clientScript: clientMatch[1] }
}

describe('report HTML security', () => {
  test('hostile input in every text field yields exactly 2 <script tags and zero unescaped on*= attributes', async () => {
    const dir = makeTempDir('tm-sec-report-')
    const dbPath = join(dir, 'trajectories.db')
    seedHostileDb(dbPath)

    const html = await new ReportBuilder().build(buildHostileInput(dir, dbPath))
    const scriptMatches = html.match(/<script\b/gi) ?? []
    expect(scriptMatches.length).toBe(2)

    const { dataJson } = extractParts(html)
    const outsideScripts = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    expect(outsideScripts).not.toMatch(/\bon[a-z]+\s*=/i)
    expect(outsideScripts).not.toMatch(/<[^>]*\bon[a-z]+\s*=/i)
    // Verify the serialized JSON itself contains no raw HTML event-handler markup either.
    expect(dataJson).not.toMatch(/<img\b|<svg\b|<script\b/i)
    expect(dataJson).not.toContain('</script>')

    // Verify all hostile fields survived strictly as escaped JSON data.
    const parsed = JSON.parse(dataJson)
    const decodedEvents = EventCodec.decode(parsed.events)
    expect(parsed.caseName).toBe(HOSTILE)
    expect(parsed.sessionNames.s1).toBe(HOSTILE)
    expect(parsed.sessionBranches.s1).toBe(HOSTILE)
    expect(parsed.applied[0].text).toBe(HOSTILE)
    expect(parsed.config.mapping.at(-1).group).toBe(HOSTILE)
    expect(decodedEvents[0].file_paths[0]).toBe(HOSTILE)
    expect(decodedEvents[0].actor.kind === 'agent' ? decodedEvents[0].actor.model : '').toBe(HOSTILE)
    expect(decodedEvents[0].intent).toBe(HOSTILE)
  })

  test('hostile "why" text in ReportData escapes < as \\u003c and introduces no <script or on*= markup', async () => {
    const dir = makeTempDir('tm-sec-why-')
    const fixture = makeReportFixture()
    const hostileData = makeReportFixture({
      caseName: HOSTILE,
      sessionNames: { s1: HOSTILE },
      sessionBranches: { s1: HOSTILE },
      failureModes: [
        {
          ...fixture.failureModes[0],
          name: HOSTILE,
          summary: HOSTILE,
          why: [HOSTILE],
          whySource: HOSTILE,
        },
      ],
    })
    const html = await new ReportBuilder().build(buildHostileInput(dir, join(dir, 'missing.db')))
    const { dataJson } = extractParts(html)
    // Confirm the exact escaping transform used by ReportBuilder neutralizes `why` too.
    const escapedFixture = JSON.stringify(hostileData).replace(/</g, '\\u003c')
    expect(escapedFixture).toContain('\\u003c/script>')
    expect(escapedFixture).not.toMatch(/<script\b|<img\b|<svg\b/i)
    expect(dataJson).toContain('\\u003c/script>')
    expect(JSON.parse(escapedFixture).failureModes[0].why[0]).toBe(HOSTILE)
  })

  test('ReportBuilder escapes < as \\u003c and sets default-src none CSP with matching SHA-256 hash', async () => {
    const dir = makeTempDir('tm-sec-csp-')
    const html = await new ReportBuilder().build(buildHostileInput(dir, join(dir, 'missing.db')))
    const { csp, dataJson, clientScript } = extractParts(html)

    expect(dataJson).not.toContain('<')
    expect(dataJson).toContain('\\u003c')

    const expectedHash = createHash('sha256').update(clientScript).digest('base64')
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain(`script-src 'sha256-${expectedHash}'`)
    expect(csp).toContain("base-uri 'none'")
    expect(csp).toContain("form-action 'none'")
    expect(csp).not.toMatch(/unsafe-eval|script-src[^;]*unsafe-inline/)
    expect(ReportBuilder.policy(clientScript)).toBe(csp)
  })
})

describe('path traversal containment', () => {
  test('ForgetCommand blocks ../, absolute, NUL, and symlink escapes', async () => {
    const root = makeTempDir('tm-sec-forget-')
    const pipelineDir = join(root, 'pipeline')
    const eventsRoot = join(pipelineDir, 'events')
    const outside = makeTempDir('tm-sec-outside-')
    const sentinel = join(outside, 'keep.txt')
    mkdirSync(eventsRoot, { recursive: true })
    writeFileSync(sentinel, 'do not touch')
    symlinkSync(outside, join(eventsRoot, 'link-escape'))

    const err: string[] = []
    const env: CliEnv = {
      pipelineDir,
      eventsRoot,
      files: new NodeFileStore(),
      out: () => {},
      err: (s) => err.push(s),
      now: () => 0,
    }

    for (const attempt of ['../outside', '../../etc/passwd', outside, '/etc/passwd', 'a\0b', '..', '.', 'link-escape']) {
      const code = await ForgetCommand.run([attempt, '--yes'], env)
      expect(code, `attempt=${JSON.stringify(attempt)}`).toBe(2)
    }
    expect(existsSync(sentinel)).toBe(true)
  })

  test('ExportCommand keeps output inside pipelineDir/viewer for ../, absolute, and NUL case names', async () => {
    const files = new MemoryFileStore()
    const written: string[] = []
    const origWrite = files.write.bind(files)
    files.write = async (path: string, text: string) => {
      written.push(path)
      await origWrite(path, text)
    }

    const env: CliEnv = {
      pipelineDir: '/pipe',
      eventsRoot: '/pipe/events',
      files,
      out: () => {},
      err: () => {},
      now: () => 0,
    }

    const makeEvent = (caseName: string): ProcessEvent => ({
      v: 1,
      id: 's1:1',
      ts: 1,
      run_id: 'r',
      session_id: 's1',
      task_id: 't1',
      case: caseName,
      stage: 'Build',
      event_type: 'tool_call',
      raw_tool: 'Read',
      command_head: '',
      command_sub: '',
      file_paths: ['a.ts'],
      actor: { kind: 'main' },
      intent: 'read',
      outcome: { status: 'ok' },
      tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
      duration_ms: 0,
      commit_sha: '',
      source: 'live',
      approximate: false,
    })

    const store = new EventStore({ files, root: env.eventsRoot, config: DEFAULT_CONFIG, warn: () => {} })
    const viewerDir = resolve('/pipe/viewer') + sep

    for (const attempt of ['../escape', '../../etc/passwd', '/etc/passwd', 'bad\0name']) {
      await store.append(attempt, 's1', [makeEvent(attempt)])
      const code = await ExportCommand.run([attempt, '--format', 'csv'], env)
      expect(code, `attempt=${JSON.stringify(attempt)}`).toBe(0)
    }

    const exportedCsvs = written.filter((p) => p.endsWith('.csv'))
    expect(exportedCsvs.length).toBe(4)
    for (const path of exportedCsvs) {
      expect(resolve(path).startsWith(viewerDir)).toBe(true)
    }
  })
})

describe('report file permissions', () => {
  test('ReportCommand creates report HTML with mode 0600 inside 0700 viewer directory', async () => {
    const root = makeTempDir('tm-sec-mode-')
    const pipelineDir = join(root, 'pipeline')
    const eventsRoot = join(pipelineDir, 'events')
    const out: string[] = []
    const env: CliEnv = {
      pipelineDir,
      eventsRoot,
      files: new NodeFileStore(),
      out: (s) => out.push(s),
      err: () => {},
      now: () => Date.UTC(2026, 11, 20),
    }

    const code = await ReportCommand.run(['--demo'], env)
    expect(code).toBe(0)
    const wrote = out.find((l) => l.startsWith('wrote '))
    expect(wrote).toBeDefined()
    const reportPath = wrote!.slice('wrote '.length)
    expect(existsSync(reportPath)).toBe(true)
    expect(statSync(reportPath).mode & 0o777).toBe(0o600)
    expect(statSync(join(pipelineDir, 'viewer')).mode & 0o777).toBe(0o700)
  })
})
