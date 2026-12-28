import { EventLine, type ProcessEvent } from '../../hooks/process/event'
import { EventMerger } from '../../hooks/process/event-merger'
import type { FileStore } from '../../hooks/process/file-store'

const BACKFILL = '.backfill.jsonl'
const LIVE = '.jsonl'
const PART = /\.part\d+$/
const SEGMENT = /^(.*)\.\d+\.jsonl\.gz$/s

export class SessionEventReader {
  constructor(private readonly files: FileStore, private readonly eventsRoot: string) {}

  /** all events of one session from its live, backfill and gz files, merged by id, ts ascending */
  async read(folder: string, session: string): Promise<ProcessEvent[]> {
    let names: string[]
    try {
      names = await this.files.list(`${this.eventsRoot}/${folder}`)
    } catch {
      return []
    }
    const lists: ProcessEvent[][] = []
    for (const name of names.sort()) {
      if (SessionEventReader.sessionOf(name) !== session) continue
      lists.push(await this.events(`${this.eventsRoot}/${folder}/${name}`, name.endsWith('.gz'), session))
    }
    return EventMerger.merge(lists)
  }

  static folderOf(caseName: string): string {
    const safe = caseName.replace(/[^A-Za-z0-9._-]/g, '_')
    return /^\.*$/.test(safe) ? '_' : safe
  }

  static sessionOf(fileName: string): string | null {
    if (fileName.endsWith(BACKFILL)) return SessionEventReader.nonEmpty(fileName.slice(0, -BACKFILL.length))
    if (fileName.endsWith(LIVE)) return SessionEventReader.nonEmpty(fileName.slice(0, -LIVE.length).replace(PART, ''))
    const segment = SEGMENT.exec(fileName)
    return segment ? SessionEventReader.nonEmpty(segment[1]!) : null
  }

  private static nonEmpty(session: string): string | null {
    return session === '' ? null : session
  }

  private async events(path: string, gz: boolean, session: string): Promise<ProcessEvent[]> {
    try {
      const text = gz ? await this.files.readGz(path) : await this.files.read(path)
      if (text === null) return []
      const out: ProcessEvent[] = []
      for (const line of text.split('\n')) {
        if (line === '') continue
        const event = EventLine.parse(line)
        if (event !== null && event.session_id === session) out.push(event)
      }
      return out
    } catch {
      return []
    }
  }
}
