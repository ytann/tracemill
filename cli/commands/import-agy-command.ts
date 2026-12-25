import { Database } from 'bun:sqlite'
import { existsSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { EventEnricher } from '../../hooks/process/event-enricher'
import { EventStore } from '../../hooks/process/event-store'
import { Harness } from '../../hooks/process/harness'
import { PromptTagger } from '../../hooks/process/prompt-tagger'
import { AgyAdapter } from '../import/agy-adapter'
import { CaseData } from './case-data'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'
import { MigrateCommand } from './migrate-command'
import { ReportCommand } from './report-command'
import { ViewCommand } from './view-command'

const USAGE = [
  'usage:',
  '  import-agy <transcript.jsonl> --case <name> [--root <eventsRoot>] [--build]',
  '  import-agy --recent <days> [--max <n>] [--agy-dir <path>] [--root <eventsRoot>] [--build] [--view]',
].join('\n')
const CASE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/
const DAY = 86_400_000
const DEFAULT_MAX = 20
const MAX_BYTES = 100 * 1024 * 1024

interface ConversationMeta {
  caseName: string
  lastModifiedMs: number
}

interface FoundSession {
  id: string
  file: string
  caseName: string
  mtimeMs: number
}

/** Imports Antigravity (`agy`) CLI transcript.jsonl logs into a Tracemill case. Read-only on agy files. */
export class ImportAgyCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const build = args.includes('--build')
    const view = args.includes('--view')
    const filtered = args.filter((arg) => arg !== '--build' && arg !== '--view')
    const a = new CliArgs(filtered)
    if (a.flag('--recent') !== undefined || filtered.includes('--recent')) {
      return ImportAgyCommand.runRecent(a, env, build, view)
    }
    return ImportAgyCommand.runSingle(a, env, build)
  }

  private static async runSingle(a: CliArgs, env: CliEnv, build: boolean): Promise<number> {
    const [file] = a.positional
    const name = a.flag('--case')
    if (file === undefined || a.positional.length !== 1 || name === undefined || !CASE.test(name)) {
      env.err(USAGE)
      return 2
    }
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const root = a.flag('--root') ?? env.eventsRoot
    const sessionId = ImportAgyCommand.sessionIdFromPath(file)
    const res = await ImportAgyCommand.importFile(file, name, sessionId, root, config, env)
    if (res.error !== null) {
      env.err(res.error)
      return 1
    }
    if (res.total === 0) {
      env.err(`no events found in ${file}: ${res.skipped} lines skipped`)
      return 1
    }
    env.out(`imported ${res.imported} events from ${res.sessions} sessions into ${name}; ${res.skipped} lines skipped`)
    if (res.already > 0) env.out(`${res.already} events were already there`)
    if (build) return ImportAgyCommand.buildReports([name], root, env)
    env.out(`next: bun cli/main.ts migrate --root ${root} && bun cli/main.ts report ${name} --root ${root}`)
    env.out('tip: add --build to run migrate and report automatically, or switch judge with: bun cli/main.ts config judge agy')
    return 0
  }

  private static async runRecent(a: CliArgs, env: CliEnv, build: boolean, view: boolean): Promise<number> {
    const recentRaw = a.flag('--recent')
    const days = Number(recentRaw)
    const max = Number(a.flag('--max') ?? DEFAULT_MAX)
    if (a.positional.length !== 0 || recentRaw === undefined || !Number.isFinite(days) || days <= 0 || !Number.isInteger(max) || max < 1) {
      env.err(USAGE)
      return 2
    }
    const agyDir = a.flag('--agy-dir') ?? join(homedir(), '.gemini', 'antigravity-cli')
    const brainDir = join(agyDir, 'brain')
    if (!existsSync(brainDir)) {
      env.out(`no agy sessions found at ${brainDir}`)
      return 0
    }
    const cutoff = env.now() - days * DAY
    const meta = ImportAgyCommand.readSummaries(join(agyDir, 'conversation_summaries.db'))
    const recent = await ImportAgyCommand.discoverSessions(brainDir, meta, cutoff)
    const found = recent.slice(0, max)
    if (found.length === 0) {
      env.out(`no agy sessions from the last ${recentRaw} days`)
      return 0
    }
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const root = a.flag('--root') ?? env.eventsRoot
    const byCase = new Map<string, { imported: number; already: number; skipped: number; sessions: number }>()
    for (const s of found) {
      const res = await ImportAgyCommand.importFile(s.file, s.caseName, s.id, root, config, env)
      if (res.error !== null) {
        env.err(`skipped ${s.id}: ${res.error}`)
        continue
      }
      const prev = byCase.get(s.caseName) ?? { imported: 0, already: 0, skipped: 0, sessions: 0 }
      byCase.set(s.caseName, {
        imported: prev.imported + res.imported,
        already: prev.already + res.already,
        skipped: prev.skipped + res.skipped,
        sessions: prev.sessions + (res.total > 0 ? 1 : 0),
      })
    }
    if (byCase.size === 0) return 1
    const left = recent.length - found.length
    let topCase = ''
    let topCount = -1
    for (const [name, s] of byCase) {
      env.out(`${name}: ${s.sessions} agy sessions, ${s.imported} new events${s.already > 0 ? ` (${s.already} already there)` : ''}`)
      const score = s.imported + s.already
      if (score > topCount) {
        topCase = name
        topCount = score
      }
    }
    if (left > 0) env.out(`${left} older ${left === 1 ? 'session' : 'sessions'} from the last ${recentRaw} days ${left === 1 ? 'was' : 'were'} left out (the limit is ${max}). To include them, add: --max ${recent.length}`)
    if (topCase) {
      if (view) await ImportAgyCommand.viewCases([...byCase.keys()], topCase, root, env)
      if (build) return ImportAgyCommand.buildReports([...byCase.keys()], root, env)
      env.out(`next: bun cli/main.ts migrate --root ${root} && bun cli/main.ts report ${topCase} --root ${root}`)
      env.out('tip: add --build to run migrate and report automatically, or switch judge with: bun cli/main.ts config judge agy')
    }
    return 0
  }

  /** builds the page of every case, then prints the page of the top case (the one with the most events) */
  private static async viewCases(cases: string[], top: string, root: string, env: CliEnv): Promise<void> {
    // the pages are the output here; the view's own lines are not wanted
    const quiet: CliEnv = { ...env, out: () => {} }
    for (const name of cases) await ViewCommand.run([name, '--root', root], quiet)
    // case names are checked to be file-safe, so the page is named by the case
    env.out(`page: ${join(env.pipelineDir, 'viewer', `${top}.html`)}`)
  }

  private static async buildReports(cases: string[], root: string, env: CliEnv): Promise<number> {
    const migrateCode = await MigrateCommand.run(['--root', root], env)
    if (migrateCode !== 0) return migrateCode
    let code = 0
    for (const name of cases) code = (await ReportCommand.run([name, '--root', root], env)) || code
    return code
  }

  private static async importFile(
    file: string,
    caseName: string,
    sessionId: string,
    root: string,
    config: Awaited<ReturnType<typeof CaseData.config>>['config'],
    env: CliEnv,
  ): Promise<{ imported: number; already: number; skipped: number; sessions: number; total: number; error: string | null }> {
    let text: string | null
    try {
      if ((await env.files.size(file)) > MAX_BYTES) {
        return { imported: 0, already: 0, skipped: 0, sessions: 0, total: 0, error: `${file} is over 100 MiB` }
      }
      text = await env.files.read(file)
    } catch {
      text = null
    }
    if (text === null) {
      return { imported: 0, already: 0, skipped: 0, sessions: 0, total: 0, error: `cannot read ${file}` }
    }
    const adapted = new AgyAdapter(new PromptTagger(config.tagger), sessionId).read(text)
    let total = 0
    for (const list of adapted.sessions.values()) total += list.length
    if (total === 0) {
      return { imported: 0, already: 0, skipped: adapted.skipped, sessions: 0, total: 0, error: null }
    }
    const warnings: string[] = []
    const store = new EventStore({ files: env.files, root, config, warn: (m) => warnings.push(m) })
    const stored = await store.readCase(caseName)
    const existing = new Set(stored.map((e) => e.id))
    const own = new Set(stored.filter((e) => Harness.of(e) === Harness.DEFAULT).map((e) => e.session_id))
    const taken = [...adapted.sessions.keys()].filter((id) => own.has(id))
    if (taken.length > 0) {
      return { imported: 0, already: 0, skipped: adapted.skipped, sessions: 0, total, error: `refused: ${taken.join(', ')} is a session recorded by Claude Code` }
    }
    let imported = 0
    let already = 0
    let sessions = 0
    for (const [sid, raw] of adapted.sessions) {
      const enricher = new EventEnricher({ caseName, manifest: null, stages: { stageAt: () => '' }, source: 'backfill', approximate: false })
      const enriched = enricher.completeAll(raw)
      const fresh = enriched.filter((e) => !existing.has(e.id))
      already += enriched.length - fresh.length
      if (fresh.length === 0) continue
      await store.append(caseName, sid, fresh)
      imported += fresh.length
      sessions++
    }
    if (warnings.length > 0) {
      return { imported, already, skipped: adapted.skipped, sessions, total, error: warnings.join('; ') }
    }
    return { imported, already, skipped: adapted.skipped, sessions, total, error: null }
  }

  /** the session id of a transcript.jsonl path: the folder above .system_generated */
  static sessionIdFromPath(file: string): string {
    const marker = '/.system_generated/logs/'
    const normalized = file.replace(/\\/g, '/')
    const idx = normalized.indexOf(marker)
    if (idx > 0) return basename(normalized.slice(0, idx))
    return basename(normalized).replace(/\.jsonl$/i, '') || 'session'
  }

  private static readSummaries(dbPath: string): Map<string, ConversationMeta> {
    const map = new Map<string, ConversationMeta>()
    if (!existsSync(dbPath)) return map
    let db: Database | null = null
    try {
      db = new Database(dbPath, { readonly: true })
      const rows = db.query('SELECT conversation_id, workspace_uris, last_modified_time FROM conversation_summaries').all() as Array<{
        conversation_id?: unknown
        workspace_uris?: unknown
        last_modified_time?: unknown
      }>
      for (const row of rows) {
        if (typeof row.conversation_id !== 'string') continue
        const caseName = ImportAgyCommand.caseName(row.workspace_uris)
        const ms = typeof row.last_modified_time === 'string' ? Date.parse(row.last_modified_time) : 0
        map.set(row.conversation_id, { caseName, lastModifiedMs: Number.isFinite(ms) ? ms : 0 })
      }
    } catch {
      // Missing/locked summaries DB is non-fatal; fall back to mtime and 'agy' case name.
    } finally {
      try { db?.close() } catch { /* ignore */ }
    }
    return map
  }

  /** the case name for a workspace: its folder name, from a plain path, a file URI or a JSON list; agy when there is none */
  static caseName(raw: unknown): string {
    if (typeof raw !== 'string' || raw.trim() === '') return 'agy'
    let first = raw.trim()
    try {
      const parsed: unknown = JSON.parse(first)
      if (Array.isArray(parsed) && typeof parsed[0] === 'string') first = parsed[0]
    } catch {
      first = first.split(',')[0]?.trim() ?? first
    }
    let path = first
    if (first.startsWith('file://')) {
      try { path = fileURLToPath(first) } catch { path = first.slice('file://'.length) }
    }
    const base = basename(path.replace(/\/+$/, '')).replace(/[^A-Za-z0-9._-]/g, '_')
    return CASE.test(base) ? base : 'agy'
  }

  private static async discoverSessions(
    brainDir: string,
    meta: Map<string, ConversationMeta>,
    cutoff: number,
  ): Promise<FoundSession[]> {
    const entries = await readdir(brainDir)
    const found: FoundSession[] = []
    for (const id of entries) {
      const file = join(brainDir, id, '.system_generated', 'logs', 'transcript.jsonl')
      if (!existsSync(file)) continue
      let mtimeMs = 0
      try {
        mtimeMs = (await stat(file)).mtimeMs
      } catch {
        continue
      }
      const info = meta.get(id)
      const effectiveMs = Math.max(mtimeMs, info?.lastModifiedMs ?? 0)
      if (effectiveMs < cutoff) continue
      if (info?.caseName.startsWith('tracemill-judge')) continue
      found.push({
        id,
        file,
        caseName: info?.caseName ?? 'agy',
        mtimeMs: effectiveMs,
      })
    }
    return found.sort((a, b) => b.mtimeMs - a.mtimeMs)
  }
}
