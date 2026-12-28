import type { Item } from './list-types'

const ID = /^[a-z0-9-]{1,40}$/

/** reads items from outside; throws with a plain message when one is not right */
export class ItemReader {
  static one(raw: unknown): Item {
    const r = raw as Partial<Record<keyof Item, unknown>> | null
    if (typeof r !== 'object' || r === null) throw new Error('An item must be an object.')
    const id = r.id
    if (typeof id !== 'string' || !ID.test(id)) throw new Error('Each id needs 1 to 40 characters: a to z, 0 to 9 and -.')
    if (typeof r.title !== 'string' || r.title.trim() === '') throw new Error(`${id} needs a title.`)
    if (typeof r.check !== 'string' || r.check.trim() === '') throw new Error(`${id} needs a check command.`)
    return { id, title: r.title, check: r.check, checkFiles: ItemReader.paths(id, r.checkFiles), files: ItemReader.paths(id, r.files), needs: ItemReader.strings(id, r.needs) }
  }

  /** a whole list: no id twice, no unknown need, no circle of needs */
  static all(raw: unknown): Item[] {
    if (!Array.isArray(raw) || raw.length === 0) throw new Error('The list needs at least one item.')
    const items = raw.map((r) => ItemReader.one(r))
    const byId = new Map(items.map((i) => [i.id, i]))
    if (byId.size !== items.length) throw new Error('The same id is used twice.')
    for (const i of items) {
      const unknown = i.needs.find((n) => !byId.has(n))
      if (unknown !== undefined) throw new Error(`${i.id} needs ${unknown.slice(0, 40)}, which is not in the list.`)
    }
    const done = new Set<string>()
    const walk = (id: string, path: Set<string>): void => {
      if (done.has(id)) return
      if (path.has(id)) throw new Error(`The needs go in a circle at ${id}.`)
      path.add(id)
      for (const n of byId.get(id)!.needs) walk(n, path)
      path.delete(id)
      done.add(id)
    }
    for (const i of items) walk(i.id, new Set())
    return items
  }

  private static strings(id: string, raw: unknown): string[] {
    if (raw === undefined) return []
    if (!Array.isArray(raw) || !raw.every((s) => typeof s === 'string' && s !== '')) throw new Error(`${id}: checkFiles, files and needs must be lists of words.`)
    return raw as string[]
  }

  private static paths(id: string, raw: unknown): string[] {
    const paths = ItemReader.strings(id, raw)
    if (paths.some((p) => p.startsWith('/') || p.split('/').includes('..'))) throw new Error(`${id}: file paths must be inside the project folder.`)
    return paths
  }
}
