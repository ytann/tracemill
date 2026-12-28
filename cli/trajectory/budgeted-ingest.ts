import { EventLine } from '../../hooks/process/event'
import type { FileStore } from '../../hooks/process/file-store'
import type { Ingestor, IngestReport } from './ingestor'
import { StatusFile } from './status-file'

export interface IngestStatus {
  state: 'running' | 'done' | 'failed'
  pid: number
  startedAt: number
  updatedAt: number
  filesDone: number
  filesTotal: number
  message: string
}

export type IngestOutcome =
  | { kind: 'done'; report: IngestReport; ms: number }
  | { kind: 'background'; status: IngestStatus }

export interface BudgetedIngestOptions {
  ingestor: Ingestor
  statusPath: string
  budgetMs: number
  probeMs: number
  now: () => number
  spawnRest: () => number
  files: FileStore
  print: (line: string) => void
}

const PROGRESS_INTERVAL_MS = 1000
const MESSAGE_MAX = 300

/** Runs ingest with a foreground time budget, handing off to a detached child when over budget. */
export class BudgetedIngest {
  constructor(private readonly o: BudgetedIngestOptions) {}

  async run(): Promise<IngestOutcome> {
    const startedAt = this.o.now()
    let filesDone = 0
    let filesTotal = 0
    let lastPrintAt: number | null = null

    const file = new StatusFile(this.o.files, this.o.statusPath)
    const statusOf = (state: IngestStatus['state'], pid: number, message: string): IngestStatus => ({
      state,
      pid,
      startedAt,
      updatedAt: this.o.now(),
      filesDone,
      filesTotal,
      message,
    })
    const writeStatus = async (state: IngestStatus['state'], pid: number, message: string): Promise<IngestStatus> => {
      const status = statusOf(state, pid, message)
      await file.write(JSON.stringify(status))
      return status
    }

    const maybePrint = (done: number, total: number): void => {
      const now = this.o.now()
      if (lastPrintAt !== null && now - lastPrintAt < PROGRESS_INTERVAL_MS) return
      lastPrintAt = now
      const pct = total > 0 ? Math.round((done / total) * 100) : 100
      this.o.print(`ingest: ${done} of ${total} files (${pct}%)`)
    }

    const shouldStop = (): boolean => {
      const elapsed = this.o.now() - startedAt
      if (elapsed >= this.o.budgetMs) return true
      if (elapsed < this.o.probeMs) return false
      if (filesDone === 0) return true
      if (filesTotal > 0 && elapsed / (filesDone / filesTotal) > this.o.budgetMs) return true
      return false
    }

    await writeStatus('running', process.pid, 'starting')

    try {
      const report = await this.o.ingestor.ingestAll(
        (done, total) => {
          filesDone = done
          filesTotal = total
          file.progress(JSON.stringify(statusOf('running', process.pid, 'running')))
          maybePrint(done, total)
        },
        { shouldStop },
      )

      if (report.stopped) {
        filesTotal = report.files
        const elapsed = this.o.now() - startedAt
        const projectedMs = filesDone > 0 && filesTotal > 0
          ? elapsed / (filesDone / filesTotal)
          : this.o.budgetMs * 2
        const estSec = Math.max(1, Math.round(projectedMs / 1000))
        const childPid = this.o.spawnRest()
        const status = statusOf('running', childPid, 'continuing in background')
        // a quick child may have written its own mark already: that one is newer
        const now = await this.o.files.read(this.o.statusPath)
        if (now === null || (JSON.parse(now) as IngestStatus).pid !== childPid) await file.write(JSON.stringify(status))
        this.o.print(
          `first import is large: about ${estSec} s in all; it continues in the background (${filesDone} of ${filesTotal} files so far). Run "bun cli/main.ts ingest" to see progress.`,
        )
        return { kind: 'background', status }
      }

      filesDone = report.files
      filesTotal = report.files
      await writeStatus('done', process.pid, 'done')
      return { kind: 'done', report, ms: this.o.now() - startedAt }
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error)
      await writeStatus('failed', process.pid, EventLine.cut(raw, MESSAGE_MAX))
      throw error
    }
  }
}
