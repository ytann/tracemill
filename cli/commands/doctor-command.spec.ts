import { afterEach, describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { DEFAULT_CONFIG } from '../../hooks/process/config'
import { EventLine, SCHEMA_VERSION, type ProcessEvent } from '../../hooks/process/event'
import { FailureReporter } from '../monitoring/failure-reporter'
import { NoticeText } from '../monitoring/notice-text'
import { JudgeRubric } from '../judge/judge-rubric'
import { SqliteJudgeStore } from '../judge/sqlite-judge-store'
import { NodeFileStore } from '../node-file-store'
import { ForwardMigrator } from '../trajectory/forward-migrator'
import { MigrateCommand } from './migrate-command'
import type { CliEnv } from './cli-env'
import { DoctorCommand, type DoctorDeps } from './doctor-command'

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0)
const DAY = 24 * 60 * 60 * 1000
const temps: string[] = []

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
  delete process.env.TEST_TRACEMILL_SECRET_KEY
})

function makeHome(): {
  home: string
  claudeDir: string
  pipelineDir: string
  eventsRoot: string
  pluginManifest: string
  dbPath: string
  configPath: string
} {
  const home = mkdtempSync(join(tmpdir(), 'tm-doctor-'))
  temps.push(home)
  const claudeDir = join(home, '.claude')
  const pipelineDir = join(claudeDir, 'pipeline')
  const eventsRoot = join(pipelineDir, 'events')
  const pluginManifest = join(claudeDir, 'pipeline-plugin', '.claude-plugin', 'plugin.json')
  return {
    home,
    claudeDir,
    pipelineDir,
    eventsRoot,
    pluginManifest,
    dbPath: join(pipelineDir, 'trajectories.db'),
    configPath: join(pipelineDir, 'process-config.json'),
  }
}

function makeEnv(pipelineDir: string, eventsRoot: string): { env: CliEnv; out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  return {
    env: {
      pipelineDir,
      eventsRoot,
      out: (s) => out.push(s),
      err: (s) => err.push(s),
      files: new NodeFileStore(),
      now: () => NOW,
    },
    out,
    err,
  }
}

function makeEvent(id: string, ts: number, intent = ''): ProcessEvent {
  return {
    v: SCHEMA_VERSION,
    id,
    ts,
    run_id: 'r1',
    session_id: 's1',
    task_id: 't1',
    case: 'demo',
    stage: 'build',
    event_type: 'tool_call',
    raw_tool: 'Bash',
    command_head: 'bun',
    command_sub: 'test',
    file_paths: [],
    actor: { kind: 'main' },
    intent,
    outcome: { status: 'ok' },
    tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
    duration_ms: 0,
    commit_sha: '',
    source: 'live',
    approximate: false,
  }
}

function writeJsonl(eventsRoot: string, caseName: string, fileName: string, lines: string[]): string {
  const caseDir = join(eventsRoot, caseName)
  mkdirSync(caseDir, { recursive: true, mode: 0o700 })
  chmodSync(caseDir, 0o700)
  const p = join(caseDir, fileName)
  writeFileSync(p, lines.join('\n') + '\n', { mode: 0o600 })
  chmodSync(p, 0o600)
  return p
}

function secureDirs(fx: ReturnType<typeof makeHome>): void {
  mkdirSync(fx.pipelineDir, { recursive: true, mode: 0o700 })
  chmodSync(fx.pipelineDir, 0o700)
  mkdirSync(fx.eventsRoot, { recursive: true, mode: 0o700 })
  chmodSync(fx.eventsRoot, 0o700)
}

function writePlugin(fx: ReturnType<typeof makeHome>): void {
  mkdirSync(join(fx.claudeDir, 'pipeline-plugin', '.claude-plugin'), { recursive: true, mode: 0o700 })
  writeFileSync(fx.pluginManifest, JSON.stringify({ name: 'pipeline', version: '0.8.0' }), { mode: 0o600 })
}

async function seedHealthy(fx: ReturnType<typeof makeHome>, events?: ProcessEvent[]): Promise<void> {
  secureDirs(fx)
  writePlugin(fx)
  const list = events ?? [makeEvent('e1', NOW - DAY), makeEvent('e2', NOW - 60_000)]
  writeJsonl(
    fx.eventsRoot,
    'demo',
    's1.jsonl',
    list.map((e) => EventLine.serialize(e, DEFAULT_CONFIG.intentMax)),
  )
  const { env } = makeEnv(fx.pipelineDir, fx.eventsRoot)
  const code = await MigrateCommand.run([], env)
  expect(code).toBe(0)
  chmodSync(fx.pipelineDir, 0o700)
  chmodSync(fx.eventsRoot, 0o700)
}

function deps(fx: ReturnType<typeof makeHome>, extra: Partial<DoctorDeps> = {}): DoctorDeps {
  return {
    version: '0.8.0',
    bunVersion: '1.2.3',
    pluginPaths: [fx.pluginManifest],
    freeBytes: async () => 10 * 1024 * 1024 * 1024,
    ...extra,
  }
}

describe('DoctorCommand', () => {
  test('healthy setup exits 0 and prints all checklist lines', async () => {
    const fx = makeHome()
    await seedHealthy(fx)
    const { env, out, err } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run([], env, deps(fx))

    expect(code).toBe(0)
    expect(err).toEqual([])
    const text = out.join('\n')
    expect(text).toContain('[ok]')
    expect(text).toContain('version: 0.8.0')
    expect(text).toContain('bun: 1.2.3')
    expect(text).toContain('plugin:')
    expect(text).toContain('events-7d: 2')
    expect(text).toContain(`database: present (schema v${ForwardMigrator.latest()})`)
    expect(text).toContain('counts: match')
    expect(text).toContain('judge: off (not asked yet)')
    expect(text).toContain('modes: OK (0600/0700)')
    expect(text).toContain('disk:')
    expect(text).toContain('newest-event: 2026-12-20T11:59:00.000Z')
    expect(text).toContain('warnings: none')
  })

  test('--json returns structured JSON with ok and all checks', async () => {
    const fx = makeHome()
    await seedHealthy(fx)
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run(['--json'], env, deps(fx))

    expect(code).toBe(0)
    const parsed = JSON.parse(out.join('\n')) as { ok: boolean; checks: { id: string; status: string; detail: string }[] }
    expect(parsed.ok).toBe(true)
    const ids = parsed.checks.map((c) => c.id)
    expect(ids).toEqual([
      'version',
      'bun',
      'plugin',
      'events-7d',
      'database',
      'counts',
      'judge',
      'modes',
      'disk',
      'newest-event',
      'warnings',
    ])
    expect(parsed.checks.every((c) => c.status === 'ok')).toBe(true)
  })

  test('empty HOME exits 1 with plain lines and fix hints', async () => {
    const fx = makeHome()
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run([], env, deps(fx))

    expect(code).toBe(1)
    const text = out.join('\n')
    expect(text).toContain('[fail] plugin:')
    expect(text).toContain('[fail] events-7d:')
    expect(text).toContain('[fail] database: missing')
    expect(text).toContain('fix:')
    expect(text).toContain('migrate')
  })

  test('events older than 7 days fail events-7d while reporting newest-event timestamp', async () => {
    const fx = makeHome()
    await seedHealthy(fx, [makeEvent('e-old', NOW - 10 * DAY)])
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run(['--json'], env, deps(fx))

    expect(code).toBe(1)
    const parsed = JSON.parse(out.join('\n')) as { ok: boolean; checks: { id: string; status: string; detail: string }[] }
    expect(parsed.ok).toBe(false)
    const ev = parsed.checks.find((c) => c.id === 'events-7d')!
    const newest = parsed.checks.find((c) => c.id === 'newest-event')!
    expect(ev.status).toBe('fail')
    expect(ev.detail).toContain('0')
    expect(newest.detail).toBe(new Date(NOW - 10 * DAY).toISOString())
  })

  test('count mismatch between logs and database fails counts check', async () => {
    const fx = makeHome()
    await seedHealthy(fx)
    writeJsonl(fx.eventsRoot, 'demo', 's2.jsonl', [EventLine.serialize(makeEvent('e3', NOW - 1000), DEFAULT_CONFIG.intentMax)])
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run(['--json'], env, deps(fx))

    expect(code).toBe(1)
    const parsed = JSON.parse(out.join('\n')) as { checks: { id: string; status: string; detail: string }[] }
    const counts = parsed.checks.find((c) => c.id === 'counts')!
    expect(counts.status).toBe('fail')
    expect(counts.detail).toContain('mismatch')
  })

  test('outdated database schema fails with migrate hint', async () => {
    const fx = makeHome()
    await seedHealthy(fx)
    const db = new Database(fx.dbPath)
    db.run('PRAGMA user_version = 1')
    db.close()
    chmodSync(fx.dbPath, 0o600)
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run([], env, deps(fx))

    expect(code).toBe(1)
    const text = out.join('\n')
    expect(text).toContain('[fail] database:')
    expect(text).toContain('v1')
    expect(text).toContain('migrate')
  })

  test('damaged database fails with restore hint', async () => {
    const fx = makeHome()
    secureDirs(fx)
    writePlugin(fx)
    writeJsonl(fx.eventsRoot, 'demo', 's1.jsonl', [EventLine.serialize(makeEvent('e1', NOW - 1000), DEFAULT_CONFIG.intentMax)])
    writeFileSync(fx.dbPath, 'not a sqlite db '.repeat(10), { mode: 0o600 })
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run([], env, deps(fx))

    expect(code).toBe(1)
    const text = out.join('\n')
    expect(text).toContain('[fail] database:')
    expect(text).toContain('restore')
  })

  test('newer database schema fails without altering the database file', async () => {
    const fx = makeHome()
    secureDirs(fx)
    writePlugin(fx)
    writeJsonl(fx.eventsRoot, 'demo', 's1.jsonl', [EventLine.serialize(makeEvent('e1', NOW - 1000), DEFAULT_CONFIG.intentMax)])
    const db = new Database(fx.dbPath, { create: true })
    db.run('PRAGMA user_version = 999')
    db.close()
    chmodSync(fx.dbPath, 0o600)
    const before = readFileSync(fx.dbPath)
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run([], env, deps(fx))

    expect(code).toBe(1)
    expect(out.join('\n')).toContain('newer Tracemill')
    expect(readFileSync(fx.dbPath).equals(before)).toBe(true)
  })

  test('loose file or directory modes fail modes check', async () => {
    const fx = makeHome()
    await seedHealthy(fx)
    writeFileSync(fx.configPath, JSON.stringify({ warnings: true }), { mode: 0o644 })
    chmodSync(fx.configPath, 0o644)
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run(['--json'], env, deps(fx))

    expect(code).toBe(1)
    const parsed = JSON.parse(out.join('\n')) as { checks: { id: string; status: string; detail: string }[] }
    const modes = parsed.checks.find((c) => c.id === 'modes')!
    expect(modes.status).toBe('fail')
    expect(modes.detail).toContain('process-config.json')
  })

  test('low disk space fails disk check', async () => {
    const fx = makeHome()
    await seedHealthy(fx)
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run(['--json'], env, deps(fx, { freeBytes: async () => 10 * 1024 * 1024 }))

    expect(code).toBe(1)
    const parsed = JSON.parse(out.join('\n')) as { checks: { id: string; status: string; detail: string }[] }
    const disk = parsed.checks.find((c) => c.id === 'disk')!
    expect(disk.status).toBe('fail')
    expect(disk.detail).toContain('low')
  })

  test('warnings catch invalid config, invalid judge-samples and malformed event lines without echoing content', async () => {
    const fx = makeHome()
    await seedHealthy(fx)
    writeFileSync(fx.configPath, '{bad-json-SECRET_CFG', { mode: 0o600 })
    writeFileSync(join(fx.pipelineDir, 'judge-samples.json'), '{bad-samples-SECRET_SMP', { mode: 0o600 })
    writeFileSync(join(fx.pipelineDir, 'task-marks.json'), '{bad-marks-SECRET_SMP', { mode: 0o600 })
    writeJsonl(fx.eventsRoot, 'demo', 's1.jsonl', [
      EventLine.serialize(makeEvent('e1', NOW - DAY), DEFAULT_CONFIG.intentMax),
      EventLine.serialize(makeEvent('e2', NOW - 60_000), DEFAULT_CONFIG.intentMax),
      'MALFORMED_LINE_SECRET_PROMPT',
    ])
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run(['--json'], env, deps(fx))

    expect(code).toBe(1)
    const raw = out.join('\n')
    expect(raw).not.toContain('SECRET_CFG')
    expect(raw).not.toContain('SECRET_SMP')
    expect(raw).not.toContain('SECRET_PROMPT')
    const parsed = JSON.parse(raw) as { checks: { id: string; status: string; detail: string }[] }
    const warnings = parsed.checks.find((c) => c.id === 'warnings')!
    expect(warnings.status).toBe('fail')
    expect(warnings.detail).toContain('process-config.json')
    expect(warnings.detail).toContain('judge-samples.json')
    expect(warnings.detail).toContain('task-marks.json')
    expect(warnings.detail).toContain('malformed')
  })

  test('never prints prompt text, secret env values, or URL credentials in plain or --json output', async () => {
    const fx = makeHome()
    process.env.TEST_TRACEMILL_SECRET_KEY = 'sk-super-secret-value-99999'
    await seedHealthy(fx, [makeEvent('e1', NOW - 1000, 'TOP_SECRET_PROMPT_TEXT_XYZ')])
    writeFileSync(
      fx.configPath,
      JSON.stringify({
        judge: {
          kind: 'hosted',
          model: 'gpt-4o-mini',
          keyEnv: 'TEST_TRACEMILL_SECRET_KEY',
          url: 'https://user:pass-secret@api.example.com/v1?token=query-secret',
        },
      }),
      { mode: 0o600 },
    )
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)
    const codePlain = await DoctorCommand.run([], env, deps(fx))
    const plain = out.join('\n')

    const j = makeEnv(fx.pipelineDir, fx.eventsRoot)
    const codeJson = await DoctorCommand.run(['--json'], j.env, deps(fx))
    const json = j.out.join('\n')

    expect(codePlain).toBe(1)
    expect(codeJson).toBe(1)
    for (const output of [plain, json]) {
      expect(output).toContain('TEST_TRACEMILL_SECRET_KEY')
      expect(output).toContain('invalid url')
      expect(output).not.toContain('TOP_SECRET_PROMPT_TEXT_XYZ')
      expect(output).not.toContain('sk-super-secret-value-99999')
      expect(output).not.toContain('pass-secret')
      expect(output).not.toContain('query-secret')
    }

    writeFileSync(
      fx.configPath,
      JSON.stringify({
        judge: {
          kind: 'hosted',
          model: 'gpt-4o-mini',
          keyEnv: 'TEST_TRACEMILL_SECRET_KEY',
          url: 'https://api.example.com/v1',
        },
      }),
      { mode: 0o600 },
    )
    const okRun = makeEnv(fx.pipelineDir, fx.eventsRoot)
    expect(await DoctorCommand.run(['--json'], okRun.env, deps(fx))).toBe(0)
    expect(okRun.out.join('\n')).toContain('https://api.example.com/v1')
    expect(okRun.out.join('\n')).not.toContain('sk-super-secret-value-99999')
  })

  test('reports last judge test score when present in database', async () => {
    const fx = makeHome()
    await seedHealthy(fx)
    writeFileSync(fx.configPath, JSON.stringify({ judge: { kind: 'claude' } }), { mode: 0o600 })
    const judgeStore = new SqliteJudgeStore()
    judgeStore.open(fx.dbPath)
    judgeStore.saveJudge({
      id: 'claude-haiku',
      kind: 'claude',
      name: 'Claude Haiku',
      licence: 'proprietary',
      runs_where: 'Anthropic via claude -p',
      rubric_version: JudgeRubric.VERSION,
    })
    judgeStore.recordTest('claude-haiku', JudgeRubric.VERSION, 24, 30)
    judgeStore.close()
    chmodSync(fx.dbPath, 0o600)

    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)
    const code = await DoctorCommand.run([], env, deps(fx))

    expect(code).toBe(0)
    expect(out.join('\n')).toContain('24/30')
  })

  test('hosted judge missing model or keyEnv fails judge check', async () => {
    const fx = makeHome()
    await seedHealthy(fx)
    writeFileSync(fx.configPath, JSON.stringify({ judge: { kind: 'hosted' } }), { mode: 0o600 })
    const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run(['--json'], env, deps(fx))

    expect(code).toBe(1)
    const parsed = JSON.parse(out.join('\n')) as { checks: { id: string; status: string; detail: string }[] }
    const judge = parsed.checks.find((c) => c.id === 'judge')!
    expect(judge.status).toBe('fail')
    expect(judge.detail).toContain('model')
  })

  test('jev without a saved yes fails the judge check and names the command', async () => {
    const fx = makeHome()
    await seedHealthy(fx)
    for (const [judge, status] of [[{ kind: 'jev' }, 'fail'], [{ kind: 'jev', sendConsent: 'jev' }, 'ok']] as const) {
      writeFileSync(fx.configPath, JSON.stringify({ judge }), { mode: 0o600 })
      const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)
      await DoctorCommand.run(['--json'], env, deps(fx))
      const check = (JSON.parse(out.join('\n')) as { checks: { id: string; status: string; fix?: string }[] }).checks.find((c) => c.id === 'judge')!
      expect(check.status).toBe(status)
      if (status === 'fail') expect(check.fix).toContain('config judge jev --confirm-send-data')
    }
  })

  test('unknown argument exits 2 with usage message', async () => {
    const fx = makeHome()
    const { env, err } = makeEnv(fx.pipelineDir, fx.eventsRoot)

    const code = await DoctorCommand.run(['bogus'], env, deps(fx))

    expect(code).toBe(2)
    expect(err.join('\n')).toContain('usage: doctor')
  })
})

test('a notice shows one notice line in text and in --json', async () => {
  const fx = makeHome()
  await seedHealthy(fx)
  await new FailureReporter(fx.pipelineDir, () => NOW).report('ingest', new Error('disk full'))
  const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

  expect(await DoctorCommand.run([], env, deps(fx))).toBe(0)
  const lines = out.filter((l) => l.includes('The last import failed'))
  expect(lines).toEqual([`[fail] notice: ${NoticeText.line({ source: 'ingest', at: NOW, message: 'disk full' })}`])

  out.length = 0
  expect(await DoctorCommand.run(['--json'], env, deps(fx))).toBe(0)
  const parsed = JSON.parse(out.join('\n')) as { notices: { source: string; at: number; message: string }[] }
  expect(parsed.notices).toEqual([{ source: 'ingest', at: NOW, message: 'disk full' }])
})

test('no notice prints no notice line and --json has an empty notices list', async () => {
  const fx = makeHome()
  await seedHealthy(fx)
  const { env, out } = makeEnv(fx.pipelineDir, fx.eventsRoot)

  expect(await DoctorCommand.run([], env, deps(fx))).toBe(0)
  expect(out.join('\n')).not.toContain('notice:')

  out.length = 0
  expect(await DoctorCommand.run(['--json'], env, deps(fx))).toBe(0)
  expect(JSON.parse(out.join('\n')).notices).toEqual([])
})

test('doctor: an agy-only install is named as the agy plugin, not the Claude Code one', async () => {
  const h = makeHome()
  mkdirSync(join(h.pluginManifest, '..'), { recursive: true })
  writeFileSync(h.pluginManifest, '{"name":"pipeline"}')
  const agy = join(h.claudeDir, 'pipeline-plugin', 'agy-plugin')
  mkdirSync(agy, { recursive: true })
  writeFileSync(join(agy, 'hooks.json'), '{}')
  mkdirSync(h.eventsRoot, { recursive: true })
  const run = async (): Promise<string> => {
    const { env, out } = makeEnv(h.pipelineDir, h.eventsRoot)
    await DoctorCommand.run([], env)
    return out.join('\n')
  }
  expect(await run()).toContain('plugin: agy plugin installed')
  mkdirSync(join(h.claudeDir, 'plugins'), { recursive: true })
  writeFileSync(join(h.claudeDir, 'plugins', 'installed_plugins.json'), '{"plugins":{"pipeline@pipeline":[]}}')
  expect(await run()).toContain('plugin: found')
})
