import type { ProcessConfig } from './config'
import { EventLine } from './event'
import type { ProcessEvent } from './event'
import { EventMerger } from './event-merger'
import type { FileStore } from './file-store'

export interface StoreOptions {
  files: FileStore
  root: string
  config: ProcessConfig
  warn: (message: string) => void
  /** the most one file may hold, where the host refuses larger ones; the log goes on in `<session>.part2.jsonl` */
  partBytes?: number
}

const GZ_SUFFIX = '.jsonl.gz'
const BACKFILL_SUFFIX = '.backfill.jsonl'

export class EventStore {
  private warned = false

  constructor(private readonly o: StoreOptions) {}

  async append(caseName: string, sessionId: string, events: ProcessEvent[], backfill = false): Promise<void> {
    if (events.length === 0) return
    try {
      const dir = this.dir(caseName)
      if (this.o.partBytes !== undefined && !backfill) return await this.appendParts(dir, sessionId, events, this.o.partBytes)
      const name = backfill ? 'backfill.jsonl' : 'jsonl'
      const path = `${dir}/${sessionId}.${name}`
      const text = events.map((e) => EventLine.serialize(e, this.o.config.intentMax)).join('\n') + '\n'
      const bytes = EventLine.bytes(text)
      const size = await this.o.files.size(path)
      if (size > 0 && size + bytes > this.o.config.rotation.maxBytes) await this.rotate(dir, sessionId, path)
      await this.o.files.append(path, text)
    } catch (e) {
      this.fail(e)
    }
  }

  private async appendParts(dir: string, session: string, events: ProcessEvent[], limit: number): Promise<void> {
    let part = 1
    let path = `${dir}/${session}.jsonl`
    let size = await this.o.files.size(path)
    let text = ''
    for (const e of events) {
      const line = `${EventLine.serialize(e, this.o.config.intentMax)}\n`
      const bytes = EventLine.bytes(line)
      while (size > 0 && size + bytes > limit) {
        if (text !== '') await this.o.files.append(path, text)
        text = ''
        path = `${dir}/${session}.part${++part}.jsonl`
        size = await this.o.files.size(path)
      }
      text += line
      size += bytes
    }
    if (text !== '') await this.o.files.append(path, text)
  }

  async readCase(caseName: string): Promise<ProcessEvent[]> {
    const dir = this.dir(caseName)
    const live: ProcessEvent[][] = []
    const backfill: ProcessEvent[][] = []
    let damaged = 0
    const parse = (text: string | null): ProcessEvent[] => EventStore.parse(text, () => { damaged += 1 })
    for (const name of (await this.o.files.list(dir)).sort()) {
      const path = `${dir}/${name}`
      if (name.endsWith(GZ_SUFFIX)) live.push(parse(await this.o.files.readGz(path)))
      else if (name.endsWith(BACKFILL_SUFFIX)) backfill.push(parse(await this.o.files.read(path)))
      else if (name.endsWith('.jsonl')) live.push(parse(await this.o.files.read(path)))
    }
    if (damaged > 0) this.o.warn(`${damaged} damaged ${damaged === 1 ? 'line' : 'lines'} in the logs of ${caseName}: skipped, so counts can be too low`)
    return EventMerger.merge([...live, ...backfill])
  }

  async cases(): Promise<string[]> {
    return this.o.files.list(this.o.root)
  }

  private async rotate(dir: string, session: string, path: string): Promise<void> {
    const files = this.o.files
    const n = Math.max(0, ...(await this.segments(dir, session))) + 1
    const temp = `${dir}/${session}.${n}.jsonl`
    await files.rename(path, temp)
    try {
      await files.gzip(temp, `${temp}.gz`)
    } catch (e) {
      await files.rename(temp, path)
      throw e
    }
    const all = await this.segments(dir, session)
    for (const old of all.slice(0, Math.max(0, all.length - this.o.config.rotation.keep))) {
      await files.remove(`${dir}/${session}.${old}${GZ_SUFFIX}`)
    }
  }

  private async segments(dir: string, session: string): Promise<number[]> {
    const prefix = `${session}.`
    return (await this.o.files.list(dir))
      .filter((name) => name.startsWith(prefix) && name.endsWith(GZ_SUFFIX))
      .map((name) => name.slice(prefix.length, -GZ_SUFFIX.length))
      .filter((middle) => /^\d+$/.test(middle))
      .map(Number)
      .sort((a, b) => a - b)
  }

  private dir(caseName: string): string {
    const safe = caseName.replace(/[^A-Za-z0-9._-]/g, '_')
    // a name of dots alone would lead out of the logs folder
    return `${this.o.root}/${/^\.*$/.test(safe) ? '_' : safe}`
  }

  private fail(e: unknown): void {
    if (this.warned) return
    this.warned = true
    this.o.warn(`event log write failed: ${e instanceof Error ? e.message : String(e)}`)
  }

  /** the last line may still be being written, so it is never called damaged */
  private static parse(text: string | null, onDamaged: () => void): ProcessEvent[] {
    if (text === null) return []
    const lines = text.split('\n')
    const events: ProcessEvent[] = []
    lines.forEach((line, i) => {
      const event = EventLine.parse(line)
      if (event !== null) events.push(event)
      else if (i < lines.length - 1 && line.trim() !== '') onDamaged()
    })
    return events
  }
}
