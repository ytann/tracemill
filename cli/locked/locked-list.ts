import { createHash } from 'node:crypto'

import type { FileStore } from '../../hooks/process/file-store'
import type { Lock } from '../proof/proof-book'
import { CheckRunner, type CheckRun, type Run } from './check-runner'
import { Completion, type Blocking } from './completion'
import { ItemGate, type State } from './item-gate'
import { ItemReader } from './item-reader'
import type { Hasher, Item, ItemState, ListState } from './list-types'
import { ServiceLog, type Append } from './service-log'
import { StateBuilder } from './state-builder'

/** how long a taken item is held: a convention, not a finding */
export const RESERVATION_MINUTES = 30
/** how long one check may run: a convention, not a finding */
export const CHECK_MINUTES = 10

const NOT_APPROVED = 'The list is not approved yet. The user approves it with: list PROJECT --folder PATH --approve'
const CHANGED = 'the files of its check changed since the user approved. The user must approve again.'

export interface ListDeps {
  files: FileStore
  pipelineDir: string
  project: string
  folder: string
  hasher: Hasher
  now: () => number
  lock?: Lock
  run?: Run
}

export type Answer<T = object> = ({ ok: true } & T) | { ok: false; why: string }
export interface Draft { items: unknown; reservationMinutes?: unknown; checkMinutes?: unknown }
export interface Proposal { items: (Item & { approved: boolean; checkChanged: boolean })[]; listHash: string; checkHashes: Record<string, string>; reservationMinutes: number; checkMinutes: number }
export interface StatusItem { id: string; title: string; state: State; approved: boolean; unsteady: boolean; checkChanged: boolean; by: string | null; note: string | null; reason: string | null }
export interface Status { complete: boolean; blocking: Blocking[]; items: StatusItem[]; approved: boolean; refused: number; torn: number }
export interface Submitted extends CheckRun { item: string; state: State; unsteady: boolean }
export interface FinalRun { moved: boolean; complete: boolean; blocking: Blocking[]; results: (CheckRun & { item: string })[] }

/** the calls on a locked list: agents take and submit items, and only the checks set what is done */
export class LockedList {
  private readonly log: ServiceLog
  private readonly run: Run

  constructor(private readonly deps: ListDeps) {
    this.log = new ServiceLog(deps.files, deps.pipelineDir, deps.project, deps.now, deps.lock)
    this.run = deps.run ?? CheckRunner.run
  }

  async draft(draft: Draft): Promise<Answer<{ count: number }>> {
    let items: Item[]
    try {
      items = ItemReader.all(draft?.items)
    } catch (e) {
      return { ok: false, why: (e as Error).message }
    }
    const reservationMinutes = draft.reservationMinutes ?? RESERVATION_MINUTES
    const checkMinutes = draft.checkMinutes ?? CHECK_MINUTES
    if (!LockedList.minutes(reservationMinutes) || !LockedList.minutes(checkMinutes)) return { ok: false, why: 'The minutes must be numbers above 0 and at most 1440.' }
    const bad = this.badPath(items)
    if (bad !== null) return { ok: false, why: bad }
    // throws when the folder cannot be hashed: better now than after approval
    this.deps.hasher.project()
    return this.log.transact(async (events, append) => {
      if (this.own(StateBuilder.build(events)).approved) return { ok: false, why: 'This list is locked. It cannot be drafted again.' }
      await append({ type: 'list_drafted', items, folder: this.deps.folder, reservationMinutes, checkMinutes })
      return { ok: true, count: items.length }
    })
  }

  /** what an approval would be for */
  async proposal(): Promise<Proposal> {
    return this.log.transact(async (events) => this.proposalOf(this.own(StateBuilder.build(events))))
  }

  /** locks the list as it was shown; refused when it changed since */
  async approve(listHash: string): Promise<Answer> {
    return this.log.transact(async (events, append) => {
      const now = this.proposalOf(this.own(StateBuilder.build(events)))
      if (now.items.length === 0) return { ok: false, why: 'There is no list to approve.' }
      if (now.listHash !== listHash) return { ok: false, why: 'The list changed while it was shown. Look at it again.' }
      await append({ type: 'list_approved', listHash, checkHashes: now.checkHashes })
      return { ok: true }
    })
  }

  async next(by: string): Promise<Answer<{ item: Item; until: number }>> {
    return this.synced<Answer<{ item: Item; until: number }>>(async (state, append) => {
      if (!state.approved) return { ok: false, why: NOT_APPROVED }
      const found = state.items.find((i) => i.approved && ItemGate.next(i.state, 'reserve') !== null && this.needsMet(state, i) && !this.checkChanged(i))
      if (found === undefined) return { ok: false, why: 'There is no item to take now.' }
      const until = this.deps.now() + state.reservationMinutes * 60_000
      await append({ type: 'reserved', item: found.item.id, by, until })
      return { ok: true, item: found.item, until }
    })
  }

  async submit(id: string): Promise<Answer<Submitted>> {
    // the check runs outside the lock: it can take minutes
    const ready = await this.synced<Answer<{ check: string; limit: number; filesHash: string; projectHash: string; by: string | null; until: number | null }>>(async (state) => {
      const i = state.items.find((x) => x.item.id === id)
      if (i === undefined) return { ok: false, why: 'There is no such item.' }
      if (i.state !== 'reserved') return { ok: false, why: `Only a taken item can be submitted. ${id} is ${i.state}.` }
      if (!i.approved) return { ok: false, why: `${id} is not approved yet.` }
      if (this.checkChanged(i)) return { ok: false, why: `${id}: ${CHANGED}` }
      return { ok: true, check: i.item.check, limit: state.checkMinutes * 60_000, filesHash: this.itemHash(i.item), projectHash: this.deps.hasher.project(), by: i.by, until: i.until }
    })
    if (!ready.ok) return ready
    const result = await this.run(ready.check, this.deps.folder, ready.limit)
    const { passed, exit, ms, timedOut } = result
    const counted = await this.synced(async (state, append) => {
      const i = state.items.find((x) => x.item.id === id)
      const same = i !== undefined && i.state === 'reserved' && i.by === ready.by && i.until === ready.until && i.approved && i.item.check === ready.check
      if (same) await append({ type: 'check_ran', item: id, passed, exit, ms, timedOut, projectHash: ready.projectHash, filesHash: ready.filesHash })
      return same
    })
    if (!counted) return { ok: false, why: `${id} changed hands or its check changed while the check ran, so this result does not count.` }
    // a second pass, so that an item whose files the check changed shows as stale
    return this.synced(async (state) => {
      const i = state.items.find((x) => x.item.id === id)!
      return { ok: true, item: id, ...result, state: i.state, unsteady: i.unsteadyOn.includes(ready.projectHash) }
    })
  }

  async status(): Promise<Status> {
    const { torn } = await this.log.read()
    return this.synced(async (state) => ({
      ...Completion.of(state, this.deps.hasher.project()),
      approved: state.approved,
      refused: state.refused,
      torn,
      items: state.items.map((i) => ({ id: i.item.id, title: i.item.title, state: i.state, approved: i.approved, unsteady: i.unsteady, checkChanged: this.checkChanged(i), by: i.by, note: i.note, reason: i.reason })),
    }))
  }

  /** runs every check that is not assumed, on one version of the project */
  async finish(): Promise<Answer<FinalRun>> {
    const ready = await this.synced<Answer<{ state: ListState; hash: string }>>(async (state) => {
      if (!state.approved) return { ok: false, why: NOT_APPROVED }
      const waiting = state.items.filter((i) => i.state !== 'assumed' && !i.approved)
      if (waiting.length > 0) return { ok: false, why: `Not approved yet: ${waiting.map((i) => i.item.id).join(', ')}.` }
      const changed = state.items.filter((i) => i.state !== 'assumed' && this.checkChanged(i))
      if (changed.length > 0) return { ok: false, why: `${changed.map((i) => i.item.id).join(', ')}: ${CHANGED}` }
      return { ok: true, state, hash: this.deps.hasher.project() }
    })
    if (!ready.ok) return ready
    const { state, hash } = ready
    const results: (CheckRun & { item: string })[] = []
    const stopped = (moved: boolean, why: string): Answer<FinalRun> => ({ ok: true, moved, complete: false, results, blocking: [{ item: '(list)', why }] })
    for (const i of state.items) {
      if (i.state === 'assumed') continue
      results.push({ item: i.item.id, ...(await this.run(i.item.check, this.deps.folder, state.checkMinutes * 60_000)) })
      // looked at after every check: a later one could put back what an earlier one changed
      if (this.deps.hasher.project() !== hash) return stopped(true, `the project changed while the check of ${i.item.id} ran`)
    }
    const written = await this.synced(async (after, append) => {
      if (LockedList.agreed(after) !== LockedList.agreed(state)) return false
      await append({ type: 'final_run', projectHash: hash, results: results.map((r) => ({ item: r.item, passed: r.passed })) })
      return true
    })
    if (!written) return stopped(false, 'the list changed while the checks ran')
    return this.synced(async (after) => ({ ok: true, moved: false, results, ...Completion.of(after, this.deps.hasher.project()) }))
  }

  /** an added item waits for the user's approval */
  async add(raw: unknown): Promise<Answer<{ item: string }>> {
    let item: Item
    try {
      item = ItemReader.one(raw)
    } catch (e) {
      return { ok: false, why: (e as Error).message }
    }
    const bad = this.badPath([item])
    if (bad !== null) return { ok: false, why: bad }
    return this.synced<Answer<{ item: string }>>(async (state, append) => {
      if (state.folder === null) return { ok: false, why: 'There is no list. Draft one first.' }
      if (state.items.some((i) => i.item.id === item.id)) return { ok: false, why: `${item.id} is in the list already.` }
      if (item.needs.some((n) => !state.items.some((i) => i.item.id === n))) return { ok: false, why: `${item.id} needs an item that is not in the list.` }
      await append({ type: 'item_added', item })
      return { ok: true, item: item.id }
    })
  }

  async giveBack(id: string): Promise<Answer> {
    return this.act(id, 'release', (append) => append({ type: 'released', item: id, reason: 'given-back' }))
  }

  async block(id: string, reason: string): Promise<Answer> {
    return this.act(id, 'block', (append) => append({ type: 'blocked', item: id, reason }))
  }

  async unblock(id: string): Promise<Answer> {
    return this.act(id, 'unblock', (append) => append({ type: 'unblocked', item: id }))
  }

  /** the new check waits for the user's approval, like a new item; what the old one proved no longer counts */
  async changeCheck(id: string, command: string): Promise<Answer> {
    if (command.trim() === '') return { ok: false, why: `${id} needs a check command.` }
    return this.synced<Answer>(async (state, append) => {
      if (!state.items.some((i) => i.item.id === id)) return { ok: false, why: 'There is no such item.' }
      await append({ type: 'check_changed', item: id, command })
      return { ok: true }
    })
  }

  /** for the user only: the item counts without a check */
  async assume(id: string, note: string): Promise<Answer> {
    return this.act(id, 'assume', (append) => append({ type: 'assumed', item: id, note }))
  }

  private async act(id: string, action: 'release' | 'block' | 'unblock' | 'assume', write: (append: Append) => Promise<unknown>): Promise<Answer> {
    return this.synced<Answer>(async (state, append) => {
      const i = state.items.find((x) => x.item.id === id)
      if (i === undefined) return { ok: false, why: 'There is no such item.' }
      if (ItemGate.next(i.state, action) === null) return { ok: false, why: `Not allowed: ${id} is ${i.state}.` }
      await write(append)
      return { ok: true }
    })
  }

  /** brings the list up to what the files are now, then does the work on it */
  private async synced<T>(work: (state: ListState, append: Append) => Promise<T>): Promise<T> {
    return this.log.transact(async (events, append) => {
      let state = this.own(StateBuilder.build(events))
      for (let change = this.outdated(state); change !== null; change = this.outdated(state)) {
        state = StateBuilder.extend(state, [await append(change)])
      }
      return work(state, append)
    })
  }

  /** the next thing that no longer holds; null when all holds */
  private outdated(state: ListState): Parameters<Append>[0] | null {
    for (const i of state.items) {
      const item = i.item.id
      if (i.state === 'reserved' && this.deps.now() >= (i.until ?? 0)) return { type: 'released', item, reason: 'expired' }
      if (i.state !== 'proven') continue
      if (this.itemHash(i.item) !== i.filesHash) return { type: 'went_stale', item, reason: 'its files changed' }
      if (!this.needsMet(state, i)) return { type: 'went_stale', item, reason: 'an item it needs is not proven' }
    }
    return null
  }

  /** the checks run in the folder the list was drafted for, and in no other */
  private own(state: ListState): ListState {
    if (state.folder !== null && state.folder !== this.deps.folder) throw new Error(`This list is for another folder: ${state.folder}`)
    return state
  }

  /** the items with their checks and their approval, to see whether the list changed */
  private static agreed(state: ListState): string {
    return JSON.stringify(state.items.map((i) => [i.item.id, i.item.check, i.approved, i.checkHash]))
  }

  /** why the first item with a path that cannot be hashed is refused; a file that is not there yet is allowed */
  private badPath(items: Item[]): string | null {
    for (const item of items) {
      try {
        this.deps.hasher.files(item.files)
        this.deps.hasher.files(item.checkFiles)
      } catch (e) {
        return `${item.id}: ${(e as Error).message}`
      }
    }
    return null
  }

  private needsMet(state: ListState, i: ItemState): boolean {
    return i.item.needs.every((n) => state.items.some((x) => x.item.id === n && (x.state === 'proven' || x.state === 'assumed')))
  }

  private itemHash(item: Item): string {
    return this.deps.hasher.files([...item.files, ...item.checkFiles])
  }

  private checkChanged(i: ItemState): boolean {
    return i.approved && i.checkHash !== this.deps.hasher.files(i.item.checkFiles)
  }

  private proposalOf(state: ListState): Proposal {
    const items = state.items.map((i) => ({ ...i.item, approved: i.approved, checkChanged: this.checkChanged(i) }))
    const checkHashes = Object.fromEntries(state.items.map((i) => [i.item.id, this.deps.hasher.files(i.item.checkFiles)]))
    const { reservationMinutes, checkMinutes } = state
    const listHash = createHash('sha256').update(JSON.stringify([state.items.map((i) => i.item), checkHashes, reservationMinutes, checkMinutes])).digest('hex')
    return { items, listHash, checkHashes, reservationMinutes, checkMinutes }
  }

  private static minutes(n: unknown): n is number {
    return typeof n === 'number' && n > 0 && n <= 1440
  }
}
