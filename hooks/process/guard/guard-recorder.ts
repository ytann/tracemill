import { ErrorKinds, type ErrorKind } from '../error-kind'
import type { FileStore } from '../file-store'
import { GuardFile, type LiveGuard } from './guard-file'
import type { GuardFire } from './live-guards'

/** adds a line per fired rule to the session's own file: names and outcomes only, never a path or a command */
export class GuardRecorder {
  private last: Promise<void> = Promise.resolve()

  constructor(private readonly files: FileStore & { flush?(): Promise<void> }, private readonly pipelineDir: string, private readonly caseName: string, private readonly session: string) {}

  async add(ts: number, tool: string, fired: LiveGuard[], ok: boolean | null, error?: ErrorKind): Promise<void> {
    if (fired.length === 0) return
    const kind = ok === false && error !== undefined && ErrorKinds.known(error) ? { error } : {}
    const lines = fired.map((g) => JSON.stringify({ v: 1, ts, rule: g.rule.id, mode: g.mode, action: g.rule.action, tool, ok, ...kind } satisfies GuardFire))
    // one after the other, so an older text never lands on a newer one
    const write = this.last.then(() => this.write(`${GuardFile.firesDir(this.pipelineDir, this.caseName)}/${this.session.replace(/[^A-Za-z0-9._-]/g, '_')}.jsonl`, `${lines.join('\n')}\n`))
    this.last = write.catch(() => undefined)
    await write
  }

  private async write(path: string, text: string): Promise<void> {
    await this.files.append(path, text)
    await this.files.flush?.()
  }
}
