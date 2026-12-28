import { join } from 'node:path'

import { EventLine } from '../../hooks/process/event'
import { BudgetedIngest, type IngestStatus } from '../trajectory/budgeted-ingest'
import { IngestorFactory } from '../trajectory/ingestor-factory'
import { FailureReporter } from '../monitoring/failure-reporter'
import { StatusFile } from '../trajectory/status-file'
import { SqliteTrajectoryStore } from '../trajectory/sqlite-trajectory-store'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'

const DEFAULT_BUDGET_MS = 30_000
const DEFAULT_PROBE_MS = 3_000
const PROGRESS_INTERVAL_MS = 1000
const MESSAGE_MAX = 300

export interface IngestCommandDeps {
  spawnRest?: () => number
  isAlive?: (pid: number) => boolean
  budgetMs?: number
  probeMs?: number
}

/** `ingest [--wait] [--root <eventsRoot>]`: imports event logs with the 30 s background handoff rule. */
export class IngestCommand {
  static async run(args: string[], env: CliEnv, deps: IngestCommandDeps = {}): Promise<number> {
    const wait = args.includes('--wait')
    const parsed = new CliArgs(args.filter((a) => a !== '--wait'))
    const rootFlag = parsed.flag('--root')
    const eventsRoot = rootFlag ?? env.eventsRoot
    const statusPath = join(env.pipelineDir, 'ingest-status.json')
    const dbPath = join(env.pipelineDir, 'trajectories.db')
    const isAlive = deps.isAlive ?? IngestCommand.defaultIsAlive
    const reporter = new FailureReporter(env.pipelineDir, env.now)

    const existing = await IngestCommand.readStatus(env, statusPath)
    if (existing && existing.state === 'running' && existing.pid > 0 && !IngestCommand.handedOver(existing.pid) && isAlive(existing.pid)) {
      env.out(`an import is already running (${existing.filesDone} of ${existing.filesTotal} files)`)
      return 0
    }

    if (rootFlag !== undefined && (await env.files.list(rootFlag)).length === 0) {
      env.err(`No logs in ${rootFlag}.`)
      return 1
    }
    const store = new SqliteTrajectoryStore()
    try {
      store.open(dbPath)
      const ingestor = IngestorFactory.create({ files: env.files, eventsRoot, pipelineDir: env.pipelineDir }, store)

      if (wait) {
        const startedAt = env.now()
        let filesDone = 0
        let filesTotal = 0
        let lastPrintAt: number | null = null
        const file = new StatusFile(env.files, statusPath)
        const text = (state: IngestStatus['state'], message: string): string =>
          JSON.stringify({ state, pid: process.pid, startedAt, updatedAt: env.now(), filesDone, filesTotal, message } satisfies IngestStatus)
        const write = (state: IngestStatus['state'], message: string): Promise<void> => file.write(text(state, message))
        await write('running', 'running')
        try {
          const report = await ingestor.ingestAll((done, total) => {
            filesDone = done
            filesTotal = total
            file.progress(text('running', 'running'))
            const now = env.now()
            if (lastPrintAt === null || now - lastPrintAt >= PROGRESS_INTERVAL_MS || done === total) {
              lastPrintAt = now
              const pct = total > 0 ? Math.round((done / total) * 100) : 100
              env.out(`ingest: ${done} of ${total} files (${pct}%)`)
            }
          })
          filesDone = report.files
          filesTotal = report.files
          await write('done', 'done')
          await reporter.clear('ingest')
          return 0
        } catch (error) {
          const msg = EventLine.cut(error instanceof Error ? error.message : String(error), MESSAGE_MAX)
          await write('failed', msg)
          await reporter.report('ingest', error)
          env.err(msg)
          return 1
        }
      }

      const spawnRest = deps.spawnRest ?? (() => {
        const mainPath = join(import.meta.dir, '..', 'main.ts')
        const cmd = ['bun', mainPath, 'ingest', '--wait', ...(rootFlag ? ['--root', rootFlag] : [])]
        const proc = Bun.spawn(cmd, {
          detached: true,
          stdio: ['ignore', 'ignore', 'ignore'],
          env: process.env,
        })
        proc.unref()
        return proc.pid
      })

      const outcome = await new BudgetedIngest({
        ingestor,
        statusPath,
        budgetMs: deps.budgetMs ?? DEFAULT_BUDGET_MS,
        probeMs: deps.probeMs ?? DEFAULT_PROBE_MS,
        now: env.now,
        spawnRest,
        files: env.files,
        print: (line) => env.out(line),
      }).run()
      if (outcome.kind === 'done') await reporter.clear('ingest')
      return 0
    } catch (error) {
      await reporter.report('ingest', error)
      env.err(EventLine.cut(error instanceof Error ? error.message : String(error), MESSAGE_MAX))
      return 1
    } finally {
      store.close()
    }
  }

  private static async readStatus(env: CliEnv, path: string): Promise<IngestStatus | null> {
    try {
      const raw = await env.files.read(path)
      if (!raw) return null
      const parsed = JSON.parse(raw) as Partial<IngestStatus>
      if (typeof parsed !== 'object' || parsed === null || typeof parsed.state !== 'string') return null
      return {
        state: parsed.state as IngestStatus['state'],
        pid: typeof parsed.pid === 'number' ? parsed.pid : 0,
        startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : 0,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
        filesDone: typeof parsed.filesDone === 'number' ? parsed.filesDone : 0,
        filesTotal: typeof parsed.filesTotal === 'number' ? parsed.filesTotal : 0,
        message: typeof parsed.message === 'string' ? parsed.message : '',
      }
    } catch {
      return null
    }
  }

  /** the mark this process was started to go on from: set by the import that started it, or already with this process's own number */
  private static handedOver(pid: number): boolean {
    return pid === process.pid || pid === process.ppid
  }

  private static defaultIsAlive(pid: number): boolean {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
}
