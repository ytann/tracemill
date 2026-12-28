import type { State } from './item-gate'

export interface Item {
  id: string
  title: string
  check: string
  /** the files the check itself is made of: a change to them needs a new approval */
  checkFiles: string[]
  /** the files the item is about: a change to them takes the proof away */
  files: string[]
  needs: string[]
}

export type ListEventBody =
  | { type: 'list_drafted'; items: Item[]; folder: string; reservationMinutes: number; checkMinutes: number }
  | { type: 'list_approved'; listHash: string; checkHashes: Record<string, string> }
  | { type: 'item_added'; item: Item }
  | { type: 'reserved'; item: string; by: string; until: number }
  | { type: 'released'; item: string; reason: 'expired' | 'given-back' }
  | { type: 'check_ran'; item: string; passed: boolean; projectHash: string; filesHash: string; exit: number | null; ms: number; timedOut: boolean }
  | { type: 'went_stale'; item: string; reason: string }
  | { type: 'assumed'; item: string; note: string }
  | { type: 'blocked'; item: string; reason: string }
  | { type: 'unblocked'; item: string }
  | { type: 'check_changed'; item: string; command: string }
  | { type: 'final_run'; projectHash: string; results: { item: string; passed: boolean }[] }

export type ListEvent = ListEventBody & { v: 1; n: number; ts: number }

export interface ItemState {
  item: Item
  state: State
  approved: boolean
  /** the hash of the check's own files when the user approved */
  checkHash: string | null
  by: string | null
  until: number | null
  /** the hash of the item's files when it was proven */
  filesHash: string | null
  note: string | null
  reason: string | null
  passedOn: string[]
  failedOn: string[]
  unsteady: boolean
  /** versions of the project on which the check both passed and failed */
  unsteadyOn: string[]
}

export interface ListState {
  items: ItemState[]
  folder: string | null
  approved: boolean
  listHash: string | null
  reservationMinutes: number
  checkMinutes: number
  finalRun: { projectHash: string; results: { item: string; passed: boolean }[] } | null
  refused: number
}

export interface Hasher {
  project(): string
  files(paths: string[]): string
}

export interface CheckResult {
  passed: boolean
  /** null when the check was killed and gave no code */
  exit: number | null
  ms: number
  timedOut: boolean
}
