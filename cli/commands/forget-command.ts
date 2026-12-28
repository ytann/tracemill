import { Database } from 'bun:sqlite'
import { existsSync } from 'node:fs'
import { lstat, readdir, readFile, realpath, rm } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'

import { FileTaskMarkStore } from '../judge/file-task-mark-store'
import { JudgeText } from '../judge/judge-text'
import { NodeFileStore } from '../node-file-store'
import { TokenGoalStore } from '../tokens/token-goal-store'
import { CaseEraser } from '../trajectory/case-eraser'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'

export interface ForgetPlan {
  caseName: string
  eventFolder: string
  eventFiles: number
  eventBytes: number
  counts: Record<string, number>
  reports: string[]
  keptMarks: number
  /** files with the user's marks on whole tasks that keep text of this project */
  taskMarks: { path: string; marks: number | null }[]
  /** what the user said about this project's goals for the token figure; it goes with the project */
  tokenGoals: string | null
  backups: string[]
  settings: string[]
}

const USAGE = 'usage: forget <case> [--yes] [--root <eventsRoot>]'
const NO_PROJECT = 'no such project'
const DB_DAMAGED = 'Nothing deleted: the database cannot be read. Build it again from the logs with: restore'
const DB_BUSY = 'the database is busy; try again in a minute'

function isHostileName(name: string): boolean {
  if (!name || name.startsWith('-')) return true
  if (name === '.' || name === '..' || name.includes('..')) return true
  return /[/\\\0\r\n]/.test(name)
}

function isBusyError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error)
  return /SQLITE_BUSY|database is locked|busy/i.test(msg)
}

function sanitizeCaseFolder(caseName: string): string {
  return caseName.replace(/[^A-Za-z0-9._-]/g, '_')
}

/** Shows what will be deleted for a project; deletes DB rows then files only with --yes. */
export class ForgetCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const yes = args.includes('--yes')
    const a = new CliArgs(args.filter((x) => x !== '--yes'))
    const [caseName] = a.positional
    if (a.positional.length > 1) {
      env.err(USAGE)
      return 2
    }
    if (caseName === undefined || isHostileName(caseName)) {
      env.err(NO_PROJECT)
      return 2
    }

    const eventsRoot = a.flag('--root') ?? env.eventsRoot
    const folderName = sanitizeCaseFolder(caseName)
    const eventFolder = await ForgetCommand.resolveSafeFolder(eventsRoot, folderName)
    if (!eventFolder) {
      env.err(NO_PROJECT)
      return 2
    }

    const { files: eventFiles, bytes: eventBytes } = await ForgetCommand.measureFolder(eventFolder)
    const reports = await ForgetCommand.findReports(env.pipelineDir, folderName)
    const backups = await ForgetCommand.findBackups(env.pipelineDir, folderName)
    const fileMarks = await ForgetCommand.countFileMarks(env.pipelineDir, caseName, folderName)

    const dbPath = join(env.pipelineDir, 'trajectories.db')
    const hasDb = existsSync(dbPath)
    let counts: Record<string, number> = {}
    let dbMarks = 0

    if (hasDb && !yes) {
      let db: Database | null = null
      try {
        db = new Database(dbPath, { readonly: true })
        const plan = new CaseEraser(db, { eventsRoot }).plan(caseName)
        counts = plan.counts
        dbMarks = plan.keptMarks
      } catch (e) {
        if (isBusyError(e)) {
          env.err(DB_BUSY)
          return 1
        }
        env.err(`${DB_DAMAGED} (${e instanceof Error ? e.message : String(e)})`)
        return 1
      } finally {
        db?.close()
      }
    }

    const plan: ForgetPlan = {
      caseName,
      eventFolder,
      eventFiles,
      eventBytes,
      counts,
      reports,
      keptMarks: fileMarks + dbMarks,
      taskMarks: await ForgetCommand.taskMarks(env.pipelineDir, caseName, folderName),
      tokenGoals: [TokenGoalStore.pathFor(env.pipelineDir, caseName)].find((p) => existsSync(p)) ?? null,
      backups,
      settings: [join(env.pipelineDir, 'guards', `${folderName}.json`), join(env.pipelineDir, 'proofs', `${folderName}.jsonl`), join(env.pipelineDir, 'lists', `${folderName}.jsonl`)].filter((p) => existsSync(p)),
    }

    if (!yes) {
      ForgetCommand.printPlan(plan, env)
      env.out('nothing deleted; run again with --yes to delete this')
      return 2
    }

    // With --yes: open read-write and delete DB rows FIRST before touching event folder.
    if (hasDb) {
      let db: Database | null = null
      try {
        db = new Database(dbPath)
        db.run('PRAGMA busy_timeout = 0')
        const erased = new CaseEraser(db, { eventsRoot }).erase(caseName)
        plan.counts = erased.counts
        plan.keptMarks = fileMarks + erased.keptMarks
      } catch (e) {
        if (isBusyError(e)) {
          env.err(DB_BUSY)
          return 1
        }
        env.err(`${DB_DAMAGED} (${e instanceof Error ? e.message : String(e)})`)
        return 1
      } finally {
        db?.close()
      }
    }

    ForgetCommand.printPlan(plan, env)

    try {
      // rm recursive removes symlinks without following targets outside eventsRoot.
      await rm(eventFolder, { recursive: true, force: true })
    } catch (e) {
      env.err(`database rows were removed, but event folder removal failed (the next ingest will re-import it): ${e instanceof Error ? e.message : String(e)}`)
      return 1
    }

    for (const reportPath of plan.reports) {
      await rm(reportPath, { recursive: true, force: true }).catch(() => undefined)
    }

    if (plan.tokenGoals !== null) {
      try {
        await rm(plan.tokenGoals, { force: true })
      } catch (e) {
        env.err(`the logs were deleted, but ${plan.tokenGoals} was not; delete it by hand: ${e instanceof Error ? e.message : String(e)}`)
        return 1
      }
    }

    // the pending session-start line, and what agy's rules noted: the notes hold file paths
    await rm(join(env.pipelineDir, 'notices', `${folderName}.json`), { force: true }).catch(() => undefined)
    await rm(join(env.pipelineDir, 'agy-guard', folderName), { recursive: true, force: true }).catch(() => undefined)

    env.out('deleted')
    return 0
  }

  private static printPlan(plan: ForgetPlan, env: CliEnv): void {
    env.out(`event folder: ${plan.eventFolder} (${plan.eventFiles} files, ${plan.eventBytes} bytes)`)
    const rowEntries = Object.entries(plan.counts)
    env.out(rowEntries.length === 0
      ? 'database rows: none'
      : `database rows: ${rowEntries.map(([t, n]) => `${t} ${n}`).join(', ')}`)
    env.out(plan.reports.length === 0
      ? 'reports: none'
      : `reports: ${plan.reports.join(', ')}`)
    if (plan.tokenGoals !== null) env.out(`goals you named and tasks you left out: ${plan.tokenGoals}`)
    env.out(`kept: ${plan.keptMarks} marked steps (yours, reused across projects)`)
    for (const f of plan.taskMarks) {
      env.out(f.marks === null
        ? `kept: ${f.path} (your marks on tasks; it cannot be read, so it may still hold text of this project)`
        : `kept: ${f.marks} marked ${f.marks === 1 ? 'task' : 'tasks'} in ${f.path}. It still holds text of this project: the start of your requests, commands and file paths. Delete it by hand if you want that gone; this deletes your marks of every project`)
    }
    if (plan.backups.length > 0) {
      env.out(`backups that still hold this project: ${plan.backups.join(', ')}`)
      env.out('backups are not changed; delete them by hand if you want them gone')
    }
    if (plan.settings.length > 0) env.out(`kept: ${plan.settings.join(', ')} (your guards, their test results and your locked list; delete them by hand if you want them gone)`)
    env.out('Your coding agent keeps its own transcripts of this project. A later backfill (Claude Code) or import-agy (agy) reads them again.')
    env.out('browser local storage (saved groups, theme choice) stays in the browser')
  }

  private static async resolveSafeFolder(eventsRoot: string, folderName: string): Promise<string | null> {
    let realRoot: string
    try {
      realRoot = await realpath(eventsRoot)
    } catch {
      return null
    }
    const candidate = resolve(eventsRoot, folderName)
    let st
    try {
      st = await lstat(candidate)
    } catch {
      return null
    }
    if (st.isSymbolicLink() || !st.isDirectory()) return null
    let realCandidate: string
    try {
      realCandidate = await realpath(candidate)
    } catch {
      return null
    }
    if (!realCandidate.startsWith(realRoot + sep)) return null
    return candidate
  }

  private static async measureFolder(dir: string): Promise<{ files: number; bytes: number }> {
    let files = 0
    let bytes = 0
    let entries: string[]
    try {
      entries = await readdir(dir)
    } catch {
      return { files, bytes }
    }
    for (const entry of entries) {
      const full = join(dir, entry)
      const st = await lstat(full)
      if (st.isSymbolicLink()) {
        files++
      } else if (st.isDirectory()) {
        const sub = await ForgetCommand.measureFolder(full)
        files += sub.files
        bytes += sub.bytes
      } else if (st.isFile()) {
        files++
        bytes += st.size
      }
    }
    return { files, bytes }
  }

  private static async findReports(pipelineDir: string, folderName: string): Promise<string[]> {
    const candidates = [
      join(pipelineDir, 'viewer', `${folderName}.html`),
      join(pipelineDir, 'viewer', `${folderName}.md`),
      join(pipelineDir, 'viewer', `${folderName}-report.html`),
      join(pipelineDir, 'viewer', `${folderName}-report.md`),
      join(pipelineDir, 'reports', folderName),
      // the status line's file ranks: they hold file names
      join(pipelineDir, 'hotspot-ranks', `${folderName}.json`),
    ]
    return candidates.filter((p) => existsSync(p))
  }

  private static async findBackups(pipelineDir: string, folderName: string): Promise<string[]> {
    const backupsDir = join(pipelineDir, 'backups')
    let entries: string[]
    try {
      entries = await readdir(backupsDir)
    } catch {
      return []
    }
    const found: string[] = []
    for (const name of entries.sort()) {
      if (!name.startsWith('events-')) continue
      const target = join(backupsDir, name, folderName)
      if (existsSync(target)) found.push(join(backupsDir, name))
    }
    return found
  }

  /** task-marks.json and its backup, each only when it holds this project or cannot be read */
  private static async taskMarks(pipelineDir: string, caseName: string, folderName: string): Promise<ForgetPlan['taskMarks']> {
    const names = new Set([caseName, folderName, JudgeText.clean(caseName)])
    const out: ForgetPlan['taskMarks'] = []
    for (const path of [FileTaskMarkStore.pathFor(pipelineDir), `${FileTaskMarkStore.pathFor(pipelineDir)}.bak`]) {
      if (!existsSync(path)) continue
      try {
        const marks = (await new FileTaskMarkStore(new NodeFileStore(), path).load()).filter((m) => names.has(m.project)).length
        if (marks > 0) out.push({ path, marks })
      } catch {
        out.push({ path, marks: null })
      }
    }
    return out
  }

  private static async countFileMarks(pipelineDir: string, caseName: string, folderName: string): Promise<number> {
    try {
      const raw = await readFile(join(pipelineDir, 'judge-samples.json'), 'utf8')
      const parsed = JSON.parse(raw) as { samples?: unknown }
      if (!Array.isArray(parsed.samples)) return 0
      return parsed.samples.filter((s) => {
        if (typeof s !== 'object' || s === null) return false
        const project = (s as Record<string, unknown>).project
        return project === caseName || project === folderName
      }).length
    } catch {
      return 0
    }
  }
}
