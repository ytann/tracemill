import type { ListEvent } from './list-types'

type Test = (v: unknown) => boolean

const text: Test = (v) => typeof v === 'string'
const num: Test = (v) => typeof v === 'number'
const flag: Test = (v) => typeof v === 'boolean'
const list = (of: Test): Test => (v) => Array.isArray(v) && v.every(of)
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const shape = (fields: Record<string, Test>): Test => (v) => record(v) && Object.entries(fields).every(([key, test]) => test(v[key]))

const item = shape({ id: text, title: text, check: text, checkFiles: list(text), files: list(text), needs: list(text) })

/** the fields each kind of line must have */
const FIELDS: Record<ListEvent['type'], Test> = {
  list_drafted: shape({ items: list(item), folder: text, reservationMinutes: num, checkMinutes: num }),
  list_approved: shape({ listHash: text, checkHashes: (v) => record(v) && Object.values(v).every(text) }),
  item_added: shape({ item }),
  reserved: shape({ item: text, by: text, until: num }),
  released: shape({ item: text, reason: text }),
  check_ran: shape({ item: text, passed: flag, projectHash: text, filesHash: text, exit: (v) => v === null || num(v), ms: num, timedOut: flag }),
  went_stale: shape({ item: text, reason: text }),
  assumed: shape({ item: text, note: text }),
  blocked: shape({ item: text, reason: text }),
  unblocked: shape({ item: text }),
  check_changed: shape({ item: text, command: text }),
  final_run: shape({ projectHash: text, results: list(shape({ item: text, passed: flag })) }),
}

/** tells whether a line of the record holds what its kind needs */
export class EventShape {
  /** a kind that is not known here passes: the state counts it as refused */
  static ok(event: ListEvent): boolean {
    return !Object.hasOwn(FIELDS, event.type) || FIELDS[event.type](event)
  }
}
