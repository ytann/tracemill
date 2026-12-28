import { createHash } from 'node:crypto'

import type { FileStore } from '../../hooks/process/file-store'
import type { Lock } from '../proof/proof-book'
import { EventShape } from './event-shape'
import type { ListEvent, ListEventBody } from './list-types'

export type Append = (body: ListEventBody) => Promise<ListEvent>

/** the events of one list, one JSON a line; only ever added to */
export class ServiceLog {
  readonly path: string

  constructor(private readonly files: FileStore, pipelineDir: string, project: string, private readonly now: () => number, private readonly lock: Lock = (_, work) => work()) {
    const safe = project.replace(/[^A-Za-z0-9._-]/g, '_')
    const name = /^\.*$/.test(safe) ? '_' : safe
    // two names that clean to the same one must not share a record
    const mark = name === project ? '' : `-${createHash('sha256').update(project).digest('hex').slice(0, 8)}`
    this.path = `${pipelineDir}/lists/${name}${mark}.jsonl`
  }

  /** `torn` counts unfinished lines that were ignored; throws when a line that held an event is damaged */
  async read(): Promise<{ events: ListEvent[]; torn: number }> {
    const events: ListEvent[] = []
    let torn = 0
    let broken = 0
    for (const line of ((await this.files.read(this.path)) ?? '').split('\n')) {
      if (line === '') continue
      const e = ServiceLog.parse(line)
      if (e !== null && !EventShape.ok(e)) throw this.damaged(events.length + 1)
      if (e === null) broken++
      // an unfinished line that the next write went past has lost nothing: the numbers go on without a gap
      else if (e.n !== events.length + 1) throw this.damaged(events.length + 1)
      else {
        torn += broken
        broken = 0
        events.push(e)
      }
    }
    if (broken > 1) throw this.damaged(events.length + 1)
    return { events, torn: torn + broken }
  }

  /** reads and adds while nobody else does */
  async transact<T>(work: (events: ListEvent[], append: Append) => Promise<T>): Promise<T> {
    return this.lock(`${this.path}.lock`, async () => {
      const { events } = await this.read()
      const text = (await this.files.read(this.path)) ?? ''
      let cut = text !== '' && !text.endsWith('\n')
      let n = events.length
      return work(events, async (body) => {
        const event = { ...body, v: 1, n: ++n, ts: this.now() } as ListEvent
        await this.files.append(this.path, `${cut ? '\n' : ''}${JSON.stringify(event)}\n`)
        cut = false
        events.push(event)
        return event
      })
    })
  }

  private damaged(n: number): Error {
    return new Error(`${this.path} is damaged at event ${n}. Put it back from a copy`)
  }

  private static parse(line: string): ListEvent | null {
    try {
      const e = JSON.parse(line) as Partial<ListEvent> | null
      return e !== null && typeof e === 'object' && e.v === 1 && typeof e.n === 'number' && typeof e.type === 'string' ? (e as ListEvent) : null
    } catch {
      return null
    }
  }
}
