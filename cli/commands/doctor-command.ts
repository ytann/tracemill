import { Database } from 'bun:sqlite'
import { existsSync } from 'node:fs'
import { lstat, readFile, readdir, statfs } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

import type { ProcessConfig } from '../../hooks/process/config'
import { EventLine } from '../../hooks/process/event'
import { JudgeSettingsReader, type JudgeSettings } from '../../hooks/process/settings/judge-settings'
import { ConfigFile } from '../config-file'
import { FileJudgeSampleStore } from '../judge/file-judge-sample-store'
import { FileTaskMarkStore } from '../judge/file-task-mark-store'
import { JudgeRubric } from '../judge/judge-rubric'
import { FailureReporter } from '../monitoring/failure-reporter'
import type { Notice } from '../monitoring/notice'
import { NoticeText } from '../monitoring/notice-text'
import { CountChecker } from '../trajectory/count-checker'
import { ForwardMigrator } from '../trajectory/forward-migrator'
import { SqliteTrajectoryStore } from '../trajectory/sqlite-trajectory-store'
import { CliArgs } from './cli-args'
import { RestoreCommand } from './restore-command'
import type { CliEnv } from './cli-env'

export type DoctorStatus = 'ok' | 'fail' | 'skip'

export interface DoctorCheck {
  id: string
  label: string
  status: DoctorStatus
  detail: string
  fix?: string
}

export interface DoctorReport {
  ok: boolean
  checks: DoctorCheck[]
  notices: Notice[]
}

export interface DoctorDeps {
  version?: string
  bunVersion?: string
  pluginPaths?: string[]
  freeBytes?: (path: string) => Promise<number | null>
}

interface EventScan {
  recentEvents: number
  newestTs: number | null
  malformedLines: number
  unreadableFiles: number
}

interface DbInspection {
  exists: boolean
  valid: boolean
  schemaVersion: number | null
  check: DoctorCheck
}

const USAGE = 'usage: doctor [--root <eventsRoot>] [--json]'
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
const MIN_FREE_BYTES = 100 * 1024 * 1024
const MAX_MODE_ENTRIES = 5000
const GZ_SUFFIX = '.jsonl.gz'
const BACKFILL_SUFFIX = '.backfill.jsonl'

/** `doctor [--root <eventsRoot>] [--json]`: plain health checklist; never prints prompts or secrets */
export class DoctorCommand {
  static async run(args: string[], env: CliEnv, deps: DoctorDeps = {}): Promise<number> {
    const json = args.includes('--json')
    const filtered = args.filter((a) => a !== '--json')
    const parsed = new CliArgs(filtered)
    const rootOverride = parsed.flag('--root')
    const allowedTokens = rootOverride !== undefined ? 2 : 0
    if (parsed.positional.length > 0 || filtered.length !== allowedTokens) {
      env.err(USAGE)
      return 2
    }

    const effectiveEnv: CliEnv = rootOverride !== undefined ? { ...env, eventsRoot: rootOverride } : env
    const report = await DoctorCommand.inspect(effectiveEnv, deps)

    if (json) {
      env.out(JSON.stringify(report, null, 2))
    } else {
      env.out('Tracemill doctor')
      for (const c of report.checks) {
        const tag = `[${c.status}]`.padEnd(6)
        env.out(`${tag} ${c.id}: ${c.detail}`)
        if (c.status === 'fail' && c.fix) env.out(`       fix: ${c.fix}`)
      }
      for (const n of report.notices) env.out(`[fail] notice: ${NoticeText.line(n)}`)
    }
    return report.ok ? 0 : 1
  }

  static async inspect(env: CliEnv, deps: DoctorDeps = {}): Promise<DoctorReport> {
    const dbPath = join(env.pipelineDir, 'trajectories.db')
    const configPath = join(env.pipelineDir, 'process-config.json')
    const { config, warning: configWarning } = await ConfigFile.load(env.files, configPath)
    const rawJudge = await DoctorCommand.readRawJudge(env, configPath)
    const scan = await DoctorCommand.scanEvents(env)
    const db = DoctorCommand.checkDatabase(dbPath)
    const counts = await DoctorCommand.checkCounts(env, dbPath, db, config)
    const judge = DoctorCommand.checkJudge(dbPath, db, rawJudge)
    const warnings = await DoctorCommand.checkWarnings(env, configWarning, scan)

    const checks: DoctorCheck[] = [
      await DoctorCommand.checkVersion(deps),
      DoctorCommand.checkBun(deps),
      await DoctorCommand.checkPlugin(env, deps),
      DoctorCommand.checkRecentEvents(scan, env.eventsRoot),
      db.check,
      counts,
      judge,
      await DoctorCommand.checkModes(env, dbPath),
      await DoctorCommand.checkDisk(env.pipelineDir, deps),
      DoctorCommand.checkNewestEvent(scan),
      warnings,
    ]

    return {
      ok: checks.every((c) => c.status !== 'fail'),
      checks,
      notices: await FailureReporter.read(env.pipelineDir),
    }
  }

  private static async checkVersion(deps: DoctorDeps): Promise<DoctorCheck> {
    if (deps.version) return { id: 'version', label: 'Tracemill version', status: 'ok', detail: deps.version }
    try {
      const pkgPath = join(import.meta.dir, '..', '..', 'package.json')
      const pkg = JSON.parse(await readFile(pkgPath, 'utf8')) as { version?: unknown }
      if (typeof pkg.version === 'string' && pkg.version.length > 0) {
        return { id: 'version', label: 'Tracemill version', status: 'ok', detail: pkg.version }
      }
    } catch { /* reported below */ }
    return { id: 'version', label: 'Tracemill version', status: 'fail', detail: 'unknown', fix: 'reinstall tracemill' }
  }

  private static checkBun(deps: DoctorDeps): DoctorCheck {
    const version = deps.bunVersion ?? (typeof Bun !== 'undefined' ? Bun.version : '')
    if (version.length > 0) return { id: 'bun', label: 'Bun version', status: 'ok', detail: version }
    return { id: 'bun', label: 'Bun version', status: 'fail', detail: 'missing', fix: 'install bun from https://bun.sh' }
  }

  private static async checkPlugin(env: CliEnv, deps: DoctorDeps): Promise<DoctorCheck> {
    if (deps.pluginPaths !== undefined) {
      for (const p of deps.pluginPaths) {
        if (existsSync(p)) return { id: 'plugin', label: 'Claude Code plugin config', status: 'ok', detail: `found (${p})` }
      }
      return {
        id: 'plugin',
        label: 'Claude Code plugin config',
        status: 'fail',
        detail: 'not found',
        fix: 'run npx tracemill to install the Claude Code plugin',
      }
    }

    const claudeDir = dirname(env.pipelineDir)
    const installedPlugins = join(claudeDir, 'plugins', 'installed_plugins.json')
    // `install agy` copies the same program folder, so the folder alone does not say which agent uses it
    if (existsSync(join(claudeDir, 'pipeline-plugin', 'agy-plugin', 'hooks.json')) && !(existsSync(installedPlugins) && (await readFile(installedPlugins, 'utf8')).includes('"pipeline'))) {
      return { id: 'plugin', label: 'agy plugin', status: 'ok', detail: 'agy plugin installed' }
    }
    const candidates: string[] = []
    if (process.env.CLAUDE_PROCESS_VIEW_HOME) {
      candidates.push(join(process.env.CLAUDE_PROCESS_VIEW_HOME, '.claude-plugin', 'plugin.json'))
    }
    candidates.push(join(claudeDir, 'pipeline-plugin', '.claude-plugin', 'plugin.json'))

    for (const p of candidates) {
      if (existsSync(p)) return { id: 'plugin', label: 'Claude Code plugin config', status: 'ok', detail: `found (${p})` }
    }

    if (existsSync(installedPlugins)) {
      try {
        const text = await readFile(installedPlugins, 'utf8')
        if (text.includes('"pipeline')) {
          return { id: 'plugin', label: 'Claude Code plugin config', status: 'ok', detail: `registered (${installedPlugins})` }
        }
      } catch { /* fall through */ }
    }

    const settingsPath = join(claudeDir, 'settings.json')
    if (existsSync(settingsPath)) {
      try {
        const parsed = JSON.parse(await readFile(settingsPath, 'utf8')) as { enabledPlugins?: Record<string, unknown> }
        const enabled = parsed.enabledPlugins
        if (enabled && typeof enabled === 'object' && Object.keys(enabled).some((k) => k.startsWith('pipeline'))) {
          return { id: 'plugin', label: 'Claude Code plugin config', status: 'ok', detail: `enabled (${settingsPath})` }
        }
      } catch { /* fall through */ }
    }

    return {
      id: 'plugin',
      label: 'Claude Code plugin config',
      status: 'fail',
      detail: 'not found',
      fix: 'run npx tracemill to install the Claude Code plugin',
    }
  }

  private static async scanEvents(env: CliEnv): Promise<EventScan> {
    const cutoff = env.now() - SEVEN_DAYS_MS
    const recentIds = new Set<string>()
    let newestTs: number | null = null
    let malformedLines = 0
    let unreadableFiles = 0

    let cases: string[] = []
    try {
      cases = await env.files.list(env.eventsRoot)
    } catch {
      return { recentEvents: 0, newestTs: null, malformedLines: 0, unreadableFiles: 1 }
    }

    for (const caseName of cases) {
      if (caseName.includes('/') || caseName.includes('\n')) continue
      const caseDir = join(env.eventsRoot, caseName)
      let names: string[]
      try {
        names = (await env.files.list(caseDir)).sort()
      } catch {
        unreadableFiles++
        continue
      }
      for (const name of names) {
        if (name.includes('/') || name.includes('\n')) continue
        const isGz = name.endsWith(GZ_SUFFIX)
        const isJsonl = name.endsWith(BACKFILL_SUFFIX) || name.endsWith('.jsonl')
        if (!isGz && !isJsonl) continue
        let text: string | null
        try {
          const filePath = join(caseDir, name)
          text = isGz ? await env.files.readGz(filePath) : await env.files.read(filePath)
        } catch {
          unreadableFiles++
          continue
        }
        if (text === null) continue
        for (const line of text.split('\n')) {
          if (line.trim() === '') continue
          const ev = EventLine.parse(line)
          if (ev === null) {
            malformedLines++
            continue
          }
          if (ev.ts >= cutoff) recentIds.add(ev.id)
          if (newestTs === null || ev.ts > newestTs) newestTs = ev.ts
        }
      }
    }

    return { recentEvents: recentIds.size, newestTs, malformedLines, unreadableFiles }
  }

  private static checkRecentEvents(scan: EventScan, eventsRoot: string): DoctorCheck {
    if (RestoreCommand.stopped(eventsRoot)) {
      return { id: 'events-7d', label: 'Recorder events (last 7 days)', status: 'fail', detail: 'a restore was stopped half way: your logs are set aside, not lost', fix: 'run restore, which puts them back' }
    }
    if (scan.recentEvents > 0) {
      return {
        id: 'events-7d',
        label: 'Recorder events (last 7 days)',
        status: 'ok',
        detail: `${scan.recentEvents} events in the last 7 days`,
      }
    }
    return {
      id: 'events-7d',
      label: 'Recorder events (last 7 days)',
      status: 'fail',
      detail: '0 events in the last 7 days',
      fix: 'start a new agent session to record events, or run backfill --recent 30',
    }
  }

  private static checkDatabase(dbPath: string): DbInspection {
    if (!existsSync(dbPath)) {
      return {
        exists: false,
        valid: false,
        schemaVersion: null,
        check: {
          id: 'database',
          label: 'Trajectory database',
          status: 'fail',
          detail: 'missing',
          fix: 'run bun cli/main.ts migrate',
        },
      }
    }
    const latest = ForwardMigrator.latest()
    let db: Database | null = null
    try {
      db = new Database(dbPath, { readonly: true })
      const version = (db.query('PRAGMA user_version').get() as { user_version: number }).user_version
      if (version > latest) {
        return {
          exists: true,
          valid: false,
          schemaVersion: version,
          check: {
            id: 'database',
            label: 'Trajectory database',
            status: 'fail',
            detail: `from a newer Tracemill (schema v${version}, expected v${latest})`,
            fix: 'update Tracemill (npx tracemill@latest update)',
          },
        }
      }
      if (version < latest) {
        return {
          exists: true,
          valid: false,
          schemaVersion: version,
          check: {
            id: 'database',
            label: 'Trajectory database',
            status: 'fail',
            detail: `outdated (schema v${version}, expected v${latest})`,
            fix: 'run bun cli/main.ts migrate',
          },
        }
      }
      // Verify the core table is readable without modifying the database.
      db.query('SELECT COUNT(*) AS n FROM step').get()
      return {
        exists: true,
        valid: true,
        schemaVersion: version,
        check: {
          id: 'database',
          label: 'Trajectory database',
          status: 'ok',
          detail: `present (schema v${version})`,
        },
      }
    } catch {
      return {
        exists: true,
        valid: false,
        schemaVersion: null,
        check: {
          id: 'database',
          label: 'Trajectory database',
          status: 'fail',
          detail: 'damaged or unreadable',
          fix: 'run bun cli/main.ts restore',
        },
      }
    } finally {
      db?.close()
    }
  }

  private static async checkCounts(env: CliEnv, dbPath: string, db: DbInspection, config: ProcessConfig): Promise<DoctorCheck> {
    if (!db.exists || !db.valid) {
      return {
        id: 'counts',
        label: 'Log/database counts',
        status: 'skip',
        detail: db.exists ? 'skipped (database needs repair or migration)' : 'skipped (no database yet)',
      }
    }
    const store = new SqliteTrajectoryStore()
    try {
      store.open(dbPath, { readonly: true })
      const c = await new CountChecker(env.files, env.eventsRoot, config).check(store)
      if (c.ok) {
        return {
          id: 'counts',
          label: 'Log/database counts',
          status: 'ok',
          detail: `match (${c.sourceEvents} events in ${c.sourceSessions} sessions)`,
        }
      }
      return {
        id: 'counts',
        label: 'Log/database counts',
        status: 'fail',
        detail: `mismatch (logs ${c.sourceEvents} events/${c.sourceSessions} sessions, db ${c.dbSteps} steps/${c.dbSessions} sessions)`,
        fix: 'run bun cli/main.ts migrate (or restore if still mismatched)',
      }
    } catch {
      return {
        id: 'counts',
        label: 'Log/database counts',
        status: 'fail',
        detail: 'could not compare counts',
        fix: 'run bun cli/main.ts restore',
      }
    } finally {
      store.close()
    }
  }

  private static async readRawJudge(env: CliEnv, configPath: string): Promise<Record<string, unknown> | null> {
    try {
      const text = await env.files.read(configPath)
      if (text === null) return null
      const parsed: unknown = JSON.parse(text)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
      const judge = (parsed as Record<string, unknown>).judge
      if (typeof judge !== 'object' || judge === null || Array.isArray(judge)) return null
      return judge as Record<string, unknown>
    } catch {
      return null
    }
  }

  private static safeUrlDisplay(raw: string): string {
    try {
      const u = new URL(raw)
      return `${u.protocol}//${u.host}${u.pathname}`
    } catch {
      return 'configured'
    }
  }

  private static checkJudge(dbPath: string, db: DbInspection, rawJudge: Record<string, unknown> | null): DoctorCheck {
    const settings: JudgeSettings = JudgeSettingsReader.from(rawJudge ?? undefined)
    const parts: string[] = [settings.kind === null ? 'off (not asked yet)' : settings.kind]
    if (settings.model) parts.push(`model=${settings.model}`)
    if (settings.keyEnv) parts.push(`keyEnv=${settings.keyEnv}`)
    if (settings.url) parts.push(`url=${DoctorCommand.safeUrlDisplay(settings.url)}`)

    if (settings.kind === 'hosted') {
      if (!settings.model) {
        return {
          id: 'judge',
          label: 'Judge setting',
          status: 'fail',
          detail: `${parts.join(', ')} (missing model)`,
          fix: 'run bun cli/main.ts config judge.model <model>',
        }
      }
      if (!settings.keyEnv) {
        return {
          id: 'judge',
          label: 'Judge setting',
          status: 'fail',
          detail: `${parts.join(', ')} (missing keyEnv)`,
          fix: 'run bun cli/main.ts config judge.keyEnv <ENV_VAR_NAME>',
        }
      }
    }
    if (settings.kind === 'jev' && settings.sendConsent !== 'jev') {
      return {
        id: 'judge',
        label: 'Judge setting',
        status: 'fail',
        detail: `${parts.join(', ')} (not allowed yet, so nothing is judged)`,
        fix: 'run bun cli/main.ts config judge jev --confirm-send-data',
      }
    }
    if (settings.kind === 'endpoint' && !settings.url) {
      return {
        id: 'judge',
        label: 'Judge setting',
        status: 'fail',
        detail: `${parts.join(', ')} (missing or invalid url)`,
        fix: 'run bun cli/main.ts config judge.url <https://...>',
      }
    }
    if (rawJudge && typeof rawJudge.url === 'string' && settings.url === null) {
      return {
        id: 'judge',
        label: 'Judge setting',
        status: 'fail',
        detail: `${parts.join(', ')} (invalid url)`,
        fix: 'check judge.url in process-config.json',
      }
    }

    if (settings.kind === null || settings.kind === 'off') return { id: 'judge', label: 'Judge setting', status: 'ok', detail: parts.join(', ') }

    const lastTest = DoctorCommand.readLastJudgeTest(dbPath, db, settings.kind)
    parts.push(lastTest)
    return { id: 'judge', label: 'Judge setting', status: 'ok', detail: parts.join(', ') }
  }

  private static readLastJudgeTest(dbPath: string, db: DbInspection, kind: string): string {
    if (!db.exists || !db.valid || (db.schemaVersion ?? 0) < 7) return 'last test: unavailable'
    let conn: Database | null = null
    try {
      conn = new Database(dbPath, { readonly: true })
      const row = conn.query(
        'SELECT rubric_version, tested_right, tested_of FROM judge WHERE kind = ? AND tested_right IS NOT NULL AND tested_of IS NOT NULL ORDER BY rowid DESC LIMIT 1',
      ).get(kind) as { rubric_version: number; tested_right: number; tested_of: number } | null
      if (!row) return 'last test: not tested yet'
      const v = JudgeRubric.VERSION
      const note = row.rubric_version !== v ? ` (rubric v${row.rubric_version}, current v${v})` : ` (rubric v${v})`
      return `last test: ${row.tested_right}/${row.tested_of} right${note}`
    } catch {
      return 'last test: unavailable'
    } finally {
      conn?.close()
    }
  }

  private static async checkModes(env: CliEnv, dbPath: string): Promise<DoctorCheck> {
    if (process.platform === 'win32') {
      return { id: 'modes', label: 'File permissions', status: 'skip', detail: 'not checked on Windows' }
    }
    if (!existsSync(env.pipelineDir)) {
      return { id: 'modes', label: 'File permissions', status: 'skip', detail: 'no data folder yet' }
    }

    const bad: string[] = []
    let checked = 0

    const inspectPath = async (p: string): Promise<boolean> => {
      if (checked >= MAX_MODE_ENTRIES) return false
      try {
        const st = await lstat(p)
        if (st.isSymbolicLink()) return true
        checked++
        const mode = st.mode & 0o777
        if ((mode & 0o077) !== 0) {
          const rel = relative(env.pipelineDir, p) || '.'
          bad.push(`${rel} (${mode.toString(8).padStart(4, '0')})`)
        }
        return true
      } catch {
        return true
      }
    }

    const targets = [
      env.pipelineDir,
      env.eventsRoot,
      dbPath,
      `${dbPath}-wal`,
      `${dbPath}-shm`,
      join(env.pipelineDir, 'process-config.json'),
      join(env.pipelineDir, 'judge-samples.json'),
      FileTaskMarkStore.pathFor(env.pipelineDir),
    ]
    for (const t of targets) {
      if (existsSync(t)) await inspectPath(t)
    }

    if (existsSync(env.eventsRoot)) {
      try {
        for (const caseName of await readdir(env.eventsRoot)) {
          if (checked >= MAX_MODE_ENTRIES) break
          const caseDir = join(env.eventsRoot, caseName)
          await inspectPath(caseDir)
          try {
            const st = await lstat(caseDir)
            if (!st.isDirectory() || st.isSymbolicLink()) continue
            for (const entry of await readdir(caseDir)) {
              if (!(await inspectPath(join(caseDir, entry)))) break
            }
          } catch { /* skip unreadable subdir */ }
        }
      } catch { /* skip unreadable eventsRoot */ }
    }

    if (bad.length === 0) {
      const suffix = checked >= MAX_MODE_ENTRIES ? ` (first ${checked} checked)` : ''
      return { id: 'modes', label: 'File permissions', status: 'ok', detail: `OK (0600/0700)${suffix}` }
    }
    const sample = bad.slice(0, 3).join(', ')
    const extra = bad.length > 3 ? ` (+${bad.length - 3} more)` : ''
    return {
      id: 'modes',
      label: 'File permissions',
      status: 'fail',
      detail: `too open: ${sample}${extra}`,
      fix: `chmod 700 ${env.pipelineDir} and set files to 0600`,
    }
  }

  private static async checkDisk(pipelineDir: string, deps: DoctorDeps): Promise<DoctorCheck> {
    let target = pipelineDir
    while (!existsSync(target)) {
      const parent = dirname(target)
      if (parent === target) break
      target = parent
    }

    let free: number | null = null
    try {
      if (deps.freeBytes) {
        free = await deps.freeBytes(target)
      } else {
        const s = await statfs(target)
        free = Number(s.bavail) * Number(s.bsize)
      }
    } catch {
      free = null
    }

    if (free === null || !Number.isFinite(free)) {
      return { id: 'disk', label: 'Disk space', status: 'skip', detail: 'unavailable' }
    }
    const formatted = DoctorCommand.formatBytes(free)
    if (free < MIN_FREE_BYTES) {
      return {
        id: 'disk',
        label: 'Disk space',
        status: 'fail',
        detail: `low (${formatted} free)`,
        fix: 'free disk space (at least 100 MB recommended)',
      }
    }
    return { id: 'disk', label: 'Disk space', status: 'ok', detail: `${formatted} free` }
  }

  private static checkNewestEvent(scan: EventScan): DoctorCheck {
    if (scan.newestTs === null) {
      return {
        id: 'newest-event',
        label: 'Newest event',
        status: 'fail',
        detail: 'none',
        fix: 'start an agent session, or run backfill --recent 30 (import-agy --recent 30 for agy)',
      }
    }
    return {
      id: 'newest-event',
      label: 'Newest event',
      status: 'ok',
      detail: new Date(scan.newestTs).toISOString(),
    }
  }

  private static async checkWarnings(env: CliEnv, configWarning: string | null, scan: EventScan): Promise<DoctorCheck> {
    const notices: string[] = []
    if (configWarning !== null) notices.push('process-config.json is invalid (using defaults)')

    const samplesPath = join(env.pipelineDir, 'judge-samples.json')
    if (existsSync(samplesPath)) {
      try {
        await new FileJudgeSampleStore(env.files, samplesPath).load()
      } catch {
        notices.push('judge-samples.json is invalid')
      }
    }

    try {
      await new FileTaskMarkStore(env.files, FileTaskMarkStore.pathFor(env.pipelineDir)).load()
    } catch {
      notices.push('task-marks.json is invalid')
    }

    if (scan.malformedLines > 0) {
      notices.push(`${scan.malformedLines} malformed event line${scan.malformedLines === 1 ? '' : 's'} skipped`)
    }
    if (scan.unreadableFiles > 0) {
      notices.push(`${scan.unreadableFiles} unreadable event file${scan.unreadableFiles === 1 ? '' : 's'}`)
    }

    if (notices.length === 0) {
      return { id: 'warnings', label: 'Recorder warnings', status: 'ok', detail: 'none' }
    }
    return {
      id: 'warnings',
      label: 'Recorder warnings',
      status: 'fail',
      detail: notices.join('; '),
      fix: 'fix or remove invalid config/sample files; malformed log lines are ignored on read',
    }
  }

  private static formatBytes(bytes: number): string {
    const gb = 1024 * 1024 * 1024
    const mb = 1024 * 1024
    if (bytes >= gb) return `${(bytes / gb).toFixed(1)} GB`
    return `${(bytes / mb).toFixed(1)} MB`
  }
}
