import type { FileStore } from '../../hooks/process/file-store'
import type { LiveGuard } from '../../hooks/process/guard/guard-file'
import type { GuardCall } from '../../hooks/process/guard/guard-history'

/** what one hook process leaves for the next */
export type AgyNote =
  | { t: 'ran'; calls: GuardCall[] }
  | { t: 'pending'; id: string; tool: string; fired: LiveGuard[] }
  | { t: 'done'; id: string }
  | { t: 'hint'; text: string }
  | { t: 'said' }

/** the notes of one agy conversation, one line each. Only added to, so two hooks at once lose nothing */
export class AgyGuardLog {
  private readonly path: string

  constructor(private readonly files: FileStore, pipelineDir: string, caseName: string, conversation: string) {
    this.path = `${pipelineDir}/agy-guard/${caseName}/${conversation.replace(/[^A-Za-z0-9_-]/g, '-')}.jsonl`
  }

  async read(): Promise<AgyNote[]> {
    return ((await this.files.read(this.path)) ?? '').split('\n').flatMap((line) => {
      try {
        return line === '' ? [] : [JSON.parse(line) as AgyNote]
      } catch {
        // a line cut off by a crash
        return []
      }
    })
  }

  add(note: AgyNote): Promise<void> {
    return this.files.append(this.path, `${JSON.stringify(note)}\n`)
  }
}
