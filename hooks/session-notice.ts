import { NoticeFile } from './process/notices/notice-file'

/** What the line needs from the engine; register.tsx builds it from `$` calls. */
export interface NoticeHost {
  read(path: string): Promise<unknown>
  write(path: string, data: string): Promise<unknown>
  toast(text: string): unknown
}

/** Shows the line the last build left for this project, once, on screen only: the model never reads it. */
export class SessionNotice {
  constructor(private readonly host: NoticeHost, private readonly pipelineDir: string, private readonly now: () => Promise<number>) {}

  async show(caseName: string): Promise<void> {
    const path = NoticeFile.path(this.pipelineDir, caseName)
    const notices = NoticeFile.parse(await this.text(path))
    if (notices === null || notices.pending === null || notices.shownAt !== null) return
    const told = NoticeFile.scoreTold(this.pipelineDir)
    // another project may have said it already
    if (notices.pending.kind === 'score' && (await this.text(told)) !== null) return
    // saved first: if it cannot be saved, stay quiet instead of saying it at every start
    await this.host.write(path, NoticeFile.text({ ...notices, shownAt: await this.now() }))
    if (notices.pending.kind === 'score') await this.host.write(told, '')
    this.host.toast(notices.pending.line)
  }

  private async text(path: string): Promise<string | null> {
    try {
      return String(await this.host.read(path))
    } catch {
      return null
    }
  }
}
