import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { BunPrerequisite } from '../bin/bun-prerequisite.mjs'
import { InstallFolder } from '../bin/install-folder.mjs'
import type { FileStore } from '../hooks/process/file-store'
import { EventLine, type ProcessEvent } from '../hooks/process/event'
import type { CliEnv } from './commands/cli-env'
import { MigrateCommand } from './commands/migrate-command'
import { ReportCommand } from './commands/report-command'
import { NodeFileStore } from './node-file-store'
import type { Ingestor } from './trajectory/ingestor'
import { SqliteTrajectoryStore } from './trajectory/sqlite-trajectory-store'

// builds the whole demo report: about 2 s here, over 5 s on a busy CI machine. The speed tests are elsewhere
setDefaultTimeout(30_000)

const REPO_ROOT = resolve(import.meta.dir, '..')
const RUN_INSTALL = process.env.TRACEMILL_INSTALL === '1'

/** Parses the tarball filename printed by `npm pack`. */
function parseTarballName(stdout: string): string {
  const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const tgz = lines.findLast((l) => l.endsWith('.tgz'))
  if (!tgz) throw new Error(`npm pack did not print a .tgz filename: ${stdout}`)
  return tgz
}

/** Builds a minimal valid ProcessEvent matching the 0.8.0 JSONL event shape. */
function makeSampleEvent(caseName: string, sessionId: string, index: number, tsBase = 1_700_000_000_000): ProcessEvent {
  return {
    v: 1,
    id: `${sessionId}:${index}`,
    ts: tsBase + index * 1500,
    run_id: 'r1',
    session_id: sessionId,
    task_id: `t-${caseName}`,
    case: caseName,
    stage: 'build',
    event_type: 'tool_call',
    raw_tool: 'Bash',
    command_head: 'bun',
    command_sub: 'test',
    file_paths: [],
    actor: { kind: 'main' },
    intent: '',
    outcome: { status: 'ok' },
    tokens: { input: 1, output: 1, cache_read: 0, cache_write: 0 },
    duration_ms: 5,
    commit_sha: '',
    source: 'live',
    approximate: false,
  }
}

/** Seeds 3 cases, 200 valid events, and 2 malformed lines into `eventsRoot`. */
function seedSampleLogs(eventsRoot: string): { totalEvents: number; cases: string[]; malformed: number } {
  const spec: Array<[string, string, number]> = [
    ['case-0', 's0', 80],
    ['case-1', 's1', 70],
    ['case-2', 's2', 50],
  ]
  for (const [caseName, sessionId, count] of spec) {
    const dir = join(eventsRoot, caseName)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const lines = Array.from({ length: count }, (_, i) => EventLine.serialize(makeSampleEvent(caseName, sessionId, i)) + '\n')
    if (caseName === 'case-0') lines.splice(5, 0, 'not json\n')
    if (caseName === 'case-1') lines.splice(9, 0, '{"broken":\n')
    writeFileSync(join(dir, `${sessionId}.jsonl`), lines.join(''), { mode: 0o600 })
  }
  return { totalEvents: 200, cases: ['case-0', 'case-1', 'case-2'], malformed: 2 }
}

/** Resolves the absolute path to the Node.js binary on the current host. */
function findNodeBin(): string {
  const res = spawnSync('node', ['-p', 'process.execPath'], { encoding: 'utf8' })
  const bin = res.stdout?.trim()
  if (res.status !== 0 || !bin) throw new Error('node binary not found on PATH')
  return bin
}

/** Creates an executable fake `claude` shim that logs invocations to `logPath`. */
function writeClaudeShim(binDir: string, logPath: string, nodeBin: string): string {
  mkdirSync(binDir, { recursive: true })
  const script = join(binDir, 'claude-shim.cjs')
  writeFileSync(
    script,
    `const fs = require('node:fs');
const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--version') {
  console.log('claude-shim 0.0.0');
  process.exit(0);
}
fs.appendFileSync(${JSON.stringify(logPath)}, JSON.stringify(args) + '\\n');
process.exit(0);
`,
    { mode: 0o644 },
  )
  const shim = join(binDir, 'claude')
  writeFileSync(shim, `#!/bin/sh\nexec "${nodeBin}" "${script}" "$@"\n`, { mode: 0o755 })
  chmodSync(shim, 0o755)
  return shim
}

/** Recursively collects source files under `dir`, skipping test/spec files. */
function collectShippedFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'fixtures') collectShippedFiles(full, out)
    } else if (
      entry.isFile()
      && !entry.name.endsWith('.spec.ts')
      && !entry.name.endsWith('.test.ts')
      && entry.name !== 'status-line-fake.ts'
    ) {
      out.push(full)
    }
  }
  return out
}

function readStepIds(dbPath: string): string[] {
  const store = new SqliteTrajectoryStore()
  store.open(dbPath, { readonly: true })
  const ids = store.stepIds()
  store.close()
  return ids
}

function runCmd(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string } = {}): SpawnSyncReturns<string> {
  return spawnSync(cmd, args, {
    encoding: 'utf8',
    cwd: opts.cwd,
    env: opts.env,
    input: opts.input,
    timeout: 60_000,
  })
}

function makeCliEnv(pipelineDir: string, eventsRoot: string, files: FileStore = new NodeFileStore()): { env: CliEnv; out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  const env: CliEnv = {
    pipelineDir,
    eventsRoot,
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    files,
    now: () => Date.UTC(2026, 11, 20, 12, 0, 0),
  }
  return { env, out, err }
}

describe('install-paths helpers (always run)', () => {
  test('parseTarballName extracts the last .tgz line from npm pack output', () => {
    const out = ['npm notice', 'npm notice Tarball Contents', 'tracemill-0.8.0.tgz', ''].join('\n')
    expect(parseTarballName(out)).toBe('tracemill-0.8.0.tgz')
    expect(() => parseTarballName('no tarball here')).toThrow(/did not print a \.tgz/)
  })

  test('makeSampleEvent serializes and round-trips through EventLine', () => {
    const ev = makeSampleEvent('demo', 's-1', 0)
    const raw = EventLine.serialize(ev)
    const parsed = JSON.parse(raw) as ProcessEvent
    expect(parsed.id).toBe('s-1:0')
    expect(parsed.case).toBe('demo')
    expect(parsed.source).toBe('live')
  })

  test('seedSampleLogs writes 3 cases, 200 events, and 2 malformed lines', () => {
    const root = mkdtempSync(join(tmpdir(), 'tm-seed-helper-'))
    try {
      const seeded = seedSampleLogs(join(root, 'events'))
      expect(seeded.totalEvents).toBe(200)
      expect(seeded.cases).toEqual(['case-0', 'case-1', 'case-2'])
      expect(seeded.malformed).toBe(2)
      const case0 = readFileSync(join(root, 'events', 'case-0', 's0.jsonl'), 'utf8').trim().split('\n')
      expect(case0.length).toBe(81) // 80 valid + 1 malformed
      expect(statSync(join(root, 'events', 'case-0')).mode & 0o077).toBe(0)
      expect(statSync(join(root, 'events', 'case-0', 's0.jsonl')).mode & 0o077).toBe(0)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('BunPrerequisite prints a plain message naming bun and https://bun.sh when missing', async () => {
    const messages: string[] = []
    const run = (cmd: string) => ({ status: cmd === 'bun' ? null : 1 })
    const ok = await new BunPrerequisite(run, (m: string) => messages.push(m), async () => false, 'linux').ensure()
    expect(ok).toBe(false)
    const text = messages.join('\n')
    expect(text).toContain('bun')
    expect(text).toContain('https://bun.sh')
    expect(text).toContain('Recording works without bun')
  })

  test('hooks/register.tsx missing-bun message names bun and https://bun.sh', () => {
    const src = readFileSync(join(REPO_ROOT, 'hooks', 'register.tsx'), 'utf8')
    expect(src).toContain('The viewer needs bun. Install it from https://bun.sh')
  })

  test('InstallFolder refuses to replace a non-tracemill directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tm-guard-'))
    try {
      writeFileSync(join(dir, 'notes.txt'), 'keep me')
      expect(new InstallFolder(dir).mayReplace()).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('ReportCommand propagates disk-full (ENOSPC) write errors instead of claiming success', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tm-report-enospc-'))
    try {
      const diskFull = new Error('ENOSPC: no space left on device, write') as NodeJS.ErrnoException
      diskFull.code = 'ENOSPC'
      const base = new NodeFileStore()
      const failingStore: FileStore = {
        read: (p) => base.read(p),
        readFrom: (p, o) => base.readFrom(p, o),
        append: (p, t) => base.append(p, t),
        write: async () => { throw diskFull },
        size: (p) => base.size(p),
        list: (d) => base.list(d),
        rename: (a, b) => base.rename(a, b),
        remove: (p) => base.remove(p),
        gzip: (a, b) => base.gzip(a, b),
        readGz: (p) => base.readGz(p),
      }
      const { env, out } = makeCliEnv(join(root, 'pipeline'), join(root, 'pipeline', 'events'), failingStore)
      await expect(ReportCommand.run(['--demo', '--out', join(root, 'report.html')], env)).rejects.toThrow(/ENOSPC/)
      expect(out.join('\n')).not.toContain('wrote ')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('interrupted migrate recovers cleanly on rerun with exact counts', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tm-migrate-interrupt-'))
    try {
      const pipelineDir = join(root, 'pipeline')
      const eventsRoot = join(pipelineDir, 'events')
      seedSampleLogs(eventsRoot)

      const first = makeCliEnv(pipelineDir, eventsRoot)
      const crashingIngestor: Ingestor = {
        ingestAll: async () => {
          throw new Error('simulated crash mid-ingest')
        },
      }
      const crashCode = await MigrateCommand.run([], first.env, { ingestor: crashingIngestor })
      expect(crashCode).toBe(1)
      expect(first.err.join('\n')).toContain('simulated crash mid-ingest')

      // Rerun migrate cleanly without fault injection.
      const second = makeCliEnv(pipelineDir, eventsRoot)
      second.env.now = () => Date.UTC(2026, 11, 20, 12, 1, 0)
      const okCode = await MigrateCommand.run([], second.env)
      expect(okCode).toBe(0)
      expect(second.out.join('\n')).toContain('counts: source 200 events in 3 sessions, database 200 steps in 3 sessions')
      expect(readStepIds(join(pipelineDir, 'trajectories.db')).length).toBe(200)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('shipped code has no hard-coded /home paths', () => {
    const files = [
      ...collectShippedFiles(join(REPO_ROOT, 'bin')),
      ...collectShippedFiles(join(REPO_ROOT, 'hooks')),
      ...collectShippedFiles(join(REPO_ROOT, 'cli')),
    ]
    const offenders = files.filter((f) => readFileSync(f, 'utf8').includes('/home/'))
    expect(offenders).toEqual([])
  })
})

describe.skipIf(!RUN_INSTALL)('install, upgrade, and uninstall paths (TRACEMILL_INSTALL=1)', () => {
  let workDir = ''
  let tarballPath = ''
  let unpackedDir = ''
  let fakeHome = ''
  let pluginHome = ''
  let shimBinDir = ''
  let claudeLogPath = ''
  let pipelineDir = ''
  let eventsRoot = ''
  let dbPath = ''
  let stepIdsBeforeRestore: string[] = []
  let baseEnv: NodeJS.ProcessEnv = {}
  let nodeBin = 'node'

  beforeAll(() => {
    workDir = mkdtempSync(join(tmpdir(), 'tm-install-e2e-'))
    const packDir = join(workDir, 'pack')
    unpackedDir = join(workDir, 'unpacked')
    fakeHome = join(workDir, 'home')
    pluginHome = join(fakeHome, '.claude', 'pipeline-plugin')
    shimBinDir = join(workDir, 'shim-bin')
    claudeLogPath = join(workDir, 'claude-calls.log')
    pipelineDir = join(fakeHome, '.claude', 'pipeline')
    eventsRoot = join(pipelineDir, 'events')
    dbPath = join(pipelineDir, 'trajectories.db')

    mkdirSync(packDir, { recursive: true })
    mkdirSync(unpackedDir, { recursive: true })
    mkdirSync(fakeHome, { recursive: true, mode: 0o700 })

    const pack = runCmd('npm', ['pack', '--pack-destination', packDir], { cwd: REPO_ROOT })
    if (pack.status !== 0) throw new Error(`npm pack failed: ${pack.stderr || pack.stdout}`)
    tarballPath = join(packDir, parseTarballName(pack.stdout))

    const untar = runCmd('tar', ['-xzf', tarballPath, '-C', unpackedDir, '--strip-components=1'])
    if (untar.status !== 0) throw new Error(`tar extract failed: ${untar.stderr || untar.stdout}`)

    nodeBin = findNodeBin()
    writeClaudeShim(shimBinDir, claudeLogPath, nodeBin)
    baseEnv = {
      ...process.env,
      HOME: fakeHome,
      USERPROFILE: fakeHome,
      CLAUDE_PROCESS_VIEW_HOME: pluginHome,
      PATH: `${shimBinDir}:${process.env.PATH ?? ''}`,
    }
  })

  afterAll(() => {
    if (workDir && existsSync(workDir)) {
      // Ensure any read-only dir test does not block cleanup.
      try { chmodSync(join(workDir, 'ro-home', '.claude', 'pipeline'), 0o700) } catch { /* ignore */ }
      try { chmodSync(join(workDir, 'ro-home'), 0o700) } catch { /* ignore */ }
      rmSync(workDir, { recursive: true, force: true })
    }
  })

  test('fresh install via bin/install.mjs from unpacked tarball', () => {
    const res = runCmd('node', [join(unpackedDir, 'bin', 'install.mjs'), 'install'], {
      cwd: unpackedDir,
      env: baseEnv,
      input: '',
    })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('installed.')
    expect(existsSync(join(pluginHome, '.claude-plugin', 'plugin.json'))).toBe(true)
    expect(existsSync(join(pluginHome, 'cli', 'main.ts'))).toBe(true)

    const calls = readFileSync(claudeLogPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[])
    expect(calls.some((c) => c[0] === 'plugin' && c[1] === 'marketplace' && c[2] === 'add' && c[3] === pluginHome)).toBe(true)
    expect(calls.some((c) => c[0] === 'plugin' && c[1] === 'install' && c[2] === 'pipeline@pipeline')).toBe(true)
  })

  test('install warns plainly when bun is missing from PATH', () => {
    const noBunHome = join(workDir, 'nobun-home')
    const noBunPlugin = join(noBunHome, '.claude', 'pipeline-plugin')
    mkdirSync(noBunHome, { recursive: true })
    const res = runCmd(nodeBin, [join(unpackedDir, 'bin', 'install.mjs'), 'install'], {
      cwd: unpackedDir,
      env: {
        HOME: noBunHome,
        CLAUDE_PROCESS_VIEW_HOME: noBunPlugin,
        PATH: `${shimBinDir}:/usr/bin:/bin`,
      },
      input: '',
    })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('bun')
    expect(res.stdout).toContain('https://bun.sh')
    expect(res.stdout).toContain('Recording works without bun')
  })

  test('migrate on sample 0.8.0 logs creates backup and matches counts', () => {
    seedSampleLogs(eventsRoot)
    const res = runCmd('bun', [join(unpackedDir, 'cli', 'main.ts'), 'migrate'], {
      cwd: unpackedDir,
      env: baseEnv,
    })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('backup: ')
    expect(res.stdout).toContain('counts: source 200 events in 3 sessions, database 200 steps in 3 sessions')
    expect(res.stdout).toContain('malformed: 2')
    expect(existsSync(dbPath)).toBe(true)
    const backups = readdirSync(join(pipelineDir, 'backups'))
    expect(backups.length).toBeGreaterThanOrEqual(1)
    expect(statSync(join(pipelineDir, 'backups')).mode & 0o077).toBe(0)
    expect(statSync(dbPath).mode & 0o077).toBe(0)
    stepIdsBeforeRestore = readStepIds(dbPath)
    expect(stepIdsBeforeRestore.length).toBe(200)
  })

  test('restore rebuilds database with identical step IDs after DB removal', () => {
    rmSync(dbPath, { force: true })
    rmSync(`${dbPath}-wal`, { force: true })
    rmSync(`${dbPath}-shm`, { force: true })
    const res = runCmd('bun', [join(unpackedDir, 'cli', 'main.ts'), 'restore'], {
      cwd: unpackedDir,
      env: baseEnv,
    })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('counts: source 200 events in 3 sessions, database 200 steps in 3 sessions')
    expect(readStepIds(dbPath)).toEqual(stepIdsBeforeRestore)
  })

  test('forget previews on dry run and deletes only target case with --yes', () => {
    const preview = runCmd('bun', [join(unpackedDir, 'cli', 'main.ts'), 'forget', 'case-0'], {
      cwd: unpackedDir,
      env: baseEnv,
    })
    expect(preview.status).toBe(2)
    expect(preview.stdout).toContain('nothing deleted; run again with --yes to delete this')
    expect(existsSync(join(eventsRoot, 'case-0'))).toBe(true)

    const del = runCmd('bun', [join(unpackedDir, 'cli', 'main.ts'), 'forget', 'case-0', '--yes'], {
      cwd: unpackedDir,
      env: baseEnv,
    })
    expect(del.status).toBe(0)
    expect(del.stdout).toContain('deleted')
    expect(existsSync(join(eventsRoot, 'case-0'))).toBe(false)
    expect(existsSync(join(eventsRoot, 'case-1'))).toBe(true)
    expect(existsSync(join(eventsRoot, 'case-2'))).toBe(true)
    expect(readStepIds(dbPath).length).toBe(120) // 70 + 50 remaining
  })

  test('uninstall removes plugin folder and leaves ~/.claude/pipeline/ untouched', () => {
    const beforeFiles = readdirSync(pipelineDir).sort()
    const beforeEvents = readdirSync(eventsRoot).sort()
    const res = runCmd('node', [join(unpackedDir, 'bin', 'install.mjs'), 'uninstall'], {
      cwd: unpackedDir,
      env: baseEnv,
    })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('~/.claude/pipeline are untouched')
    expect(existsSync(pluginHome)).toBe(false)
    expect(existsSync(pipelineDir)).toBe(true)
    expect(readdirSync(pipelineDir).sort()).toEqual(beforeFiles)
    expect(readdirSync(eventsRoot).sort()).toEqual(beforeEvents)
    expect(existsSync(dbPath)).toBe(true)

    const calls = readFileSync(claudeLogPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[])
    expect(calls.some((c) => c[0] === 'plugin' && c[1] === 'uninstall' && c[2] === 'pipeline@pipeline')).toBe(true)
    expect(calls.some((c) => c[0] === 'plugin' && c[1] === 'marketplace' && c[2] === 'remove' && c[3] === 'pipeline')).toBe(true)
  })

  test('read-only HOME pipeline directory causes migrate to fail cleanly', () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) {
      // Root bypasses POSIX read-only directory permissions.
      return
    }
    const roHome = join(workDir, 'ro-home')
    const roPipeline = join(roHome, '.claude', 'pipeline')
    const roEvents = join(roPipeline, 'events')
    seedSampleLogs(roEvents)
    chmodSync(roPipeline, 0o500)
    const res = runCmd('bun', [join(unpackedDir, 'cli', 'main.ts'), 'migrate'], {
      cwd: unpackedDir,
      env: { ...baseEnv, HOME: roHome },
    })
    chmodSync(roPipeline, 0o700)
    expect(res.status).toBe(1)
    expect(existsSync(join(roPipeline, 'trajectories.db'))).toBe(false)
  })
})
