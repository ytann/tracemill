import { TaskTags } from '../../hooks/process/analysis/task-tags'
import { FileNames } from './file-names'
import type { Proof } from './proof-finder'
import { PromptReader } from './prompt-reader'
import { StepKind } from './step-kind'
import type { TokenLog } from './token-log'
import { WorkUnit } from './work-unit'

/** a file that more than this share of all units used links nothing, once there are enough units to say so */
const EVERYWHERE = 0.25
const ENOUGH_UNITS = 20

interface Users { units: WorkUnit[]; byUse: WorkUnit[]; byChange: WorkUnit[]; nextUse: number; nextChange: number }

/**
 * Follows the traces from each proof back to the work that led to it. A unit of work is linked when it holds the proof, changed a file of
 * the result, used a file that linked work changed later, wrote one that linked work used later, was a subagent whose files or answer
 * linked work used, or was the discussion right before linked work. What has no such trace is not waste: nothing shows that it helped.
 */
export class ProofLinks {
  private readonly units = new Map<string, WorkUnit>()
  private readonly users = new Map<string, Users>()
  /** unit id to the last place a proof speaks for in it */
  private readonly until = new Map<string, number>()
  private readonly runs = new Map<string, WorkUnit[]>()
  /** a subagent without files, by its id, and the change that came right after its answer */
  private readonly answers = new Map<string, { editor: string; at: number }>()
  private readonly answeredTo = new Map<string, WorkUnit[]>()
  private readonly spawnedBy = new Map<string, { unit: string; at: number }>()
  private readonly before = new Map<string, WorkUnit>()

  /** `at`: the places of the goal's steps, in time order; `rejected`: steps the user turned down, which link nothing */
  constructor(private readonly log: TokenLog, private readonly kinds: StepKind, private readonly names: FileNames, private readonly rejected: Set<number>, private readonly at: number[], proofs: Proof[]) {
    if (proofs.length === 0) return
    this.collect()
    this.order()
    this.follow(proofs)
  }

  /** the step is on a trace to a proof */
  holds(i: number): boolean {
    return i <= (this.until.get(WorkUnit.idOf(this.log.events[i]!)) ?? -1)
  }

  private collect(): void {
    for (const i of this.at) {
      const e = this.log.events[i]!
      const id = WorkUnit.idOf(e)
      let unit = this.units.get(id)
      if (!unit) this.units.set(id, (unit = new WorkUnit(id, TaskTags.key(e), e.actor.agent_id ?? null)))
      unit.at.push(i)
      if (e.event_type === 'agent_spawn' && e.agent_id !== undefined) this.spawnedBy.set(`${e.session_id}/agent:${e.agent_id}`, { unit: id, at: i })
      if (StepKind.isCall(e) && !StepKind.isTalk(e)) unit.talk = false
      if (e.file_paths.length > 0) unit.namesFiles = true
      if (this.rejected.has(i) || this.kinds.failed(e) || e.event_type !== 'tool_call') continue
      const changed = this.kinds.mayWrite(e)
      for (const path of e.file_paths) {
        const file = this.names.of(path)
        if (file !== null) unit.touch(file, i, changed)
      }
    }
  }

  private order(): void {
    const mains = new Map<string, WorkUnit>()
    let last: WorkUnit | undefined
    for (const unit of this.units.values()) {
      for (const file of unit.files.keys()) (this.users.get(file)?.units ?? this.users.set(file, { units: [], byUse: [], byChange: [], nextUse: 0, nextChange: 0 }).get(file)!.units).push(unit)
      if (unit.agentId !== null) {
        const by = this.spawnedBy.get(unit.id)
        if (by !== undefined) (this.runs.get(by.unit) ?? this.runs.set(by.unit, []).get(by.unit)!).push(unit)
        continue
      }
      const session = this.log.events[unit.at[0]!]!.session_id
      const previous = mains.get(session) ?? last
      if (previous) this.before.set(unit.id, previous)
      mains.set(session, unit)
      last = unit
    }
    for (const [file, u] of this.users) {
      if (this.units.size >= ENOUGH_UNITS && u.units.length > this.units.size * EVERYWHERE) {
        this.users.delete(file)
        continue
      }
      u.byUse = [...u.units].sort((a, b) => a.files.get(file)!.used[0]! - b.files.get(file)!.used[0]!)
      u.byChange = u.units.filter((x) => x.files.get(file)!.changed.length > 0).sort((a, b) => a.files.get(file)!.changed[0]! - b.files.get(file)!.changed[0]!)
    }
    this.findAnswers()
  }

  /** a subagent without a file in the log: its answer was used when the next thing after it in the task, before another answer came, was a change */
  private findAnswers(): void {
    const open = new Map<string, WorkUnit>()
    for (const i of this.at) {
      const e = this.log.events[i]!
      const task = TaskTags.key(e)
      if (e.event_type === 'agent_return' && e.agent_id !== undefined) {
        const run = this.units.get(`${e.session_id}/agent:${e.agent_id}`)
        if (run !== undefined && !run.namesFiles) open.set(task, run)
        else open.delete(task)
      } else if (open.has(task) && this.kinds.mayWrite(e) && !this.rejected.has(i)) {
        const run = open.get(task)!
        const editor = WorkUnit.idOf(e)
        this.answers.set(run.id, { editor, at: i })
        ;(this.answeredTo.get(editor) ?? this.answeredTo.set(editor, []).get(editor)!).push(run)
        open.delete(task)
      }
    }
  }

  /** the latest proof first: a unit once reached can then only be reached again by an earlier one, so each is looked at once */
  private follow(proofs: Proof[]): void {
    const seeds = proofs.flatMap((p) => {
      const end = this.tail(p.at)
      return this.covered(p).map((unit) => ({ unit, end }))
    }).sort((a, b) => b.end - a.end)
    for (const { unit, end } of seeds) {
      const open = [unit]
      const link = (u: WorkUnit | undefined): void => {
        if (u !== undefined && !this.until.has(u.id)) open.push(u)
      }
      while (open.length > 0) {
        const u = open.pop()!
        if (this.until.has(u.id) || u.at[0]! > end) continue
        this.until.set(u.id, end)
        this.byFiles(u, end, link)
        for (const run of this.runs.get(u.id) ?? []) if (this.spawnedBy.get(run.id)!.at <= end && (this.shares(run, u, end) || this.answered(run, end))) link(run)
        for (const run of this.answeredTo.get(u.id) ?? []) if (this.answered(run, end)) link(run)
        const previous = this.before.get(u.id)
        if (u.agentId === null && previous?.talk) link(previous)
      }
    }
  }

  private answered(run: WorkUnit, end: number): boolean {
    const used = this.answers.get(run.id)
    return used !== undefined && used.at <= end && this.until.has(used.editor) && this.until.has(this.spawnedBy.get(run.id)?.unit ?? '')
  }

  private byFiles(u: WorkUnit, end: number, link: (u: WorkUnit) => void): void {
    for (const [file, mine] of u.files) {
      const users = this.users.get(file)
      if (users === undefined) continue
      const changed = ProofLinks.lastUpTo(mine.changed, end)
      const used = ProofLinks.lastUpTo(mine.used, end)
      // whoever used the file before this change, or changed it before the proof
      while (users.nextUse < users.byUse.length && users.byUse[users.nextUse]!.files.get(file)!.used[0]! < changed) link(users.byUse[users.nextUse++]!)
      const limit = changed >= 0 ? end + 1 : used
      while (users.nextChange < users.byChange.length && users.byChange[users.nextChange]!.files.get(file)!.changed[0]! < limit) link(users.byChange[users.nextChange++]!)
    }
  }

  private shares(run: WorkUnit, u: WorkUnit, end: number): boolean {
    for (const [file, mine] of run.files) if (this.users.has(file) && mine.used[0]! <= end && (u.files.get(file)?.used[0] ?? Infinity) <= end) return true
    return false
  }

  private static lastUpTo(list: number[], end: number): number {
    for (let k = list.length - 1; k >= 0; k--) if (list[k]! <= end) return list[k]!
    return -1
  }

  /** the units a proof speaks for by itself: the one that holds it, and those that made the changes it covers */
  private covered(p: Proof): WorkUnit[] {
    const holder = this.units.get(p.kind === 'mark' ? TaskTags.key(this.log.events[p.at]!) : WorkUnit.idOf(this.log.events[p.at]!)) ?? this.units.get(WorkUnit.idOf(this.log.events[p.at]!))
    const out = new Set<WorkUnit>(holder === undefined ? [] : [holder])
    for (const i of this.changesOf(p)) {
      const unit = this.units.get(WorkUnit.idOf(this.log.events[i]!))
      if (unit) out.add(unit)
    }
    return [...out]
  }

  private changesOf(p: Proof): number[] {
    if (p.kind === 'tests') return this.lastChange(p.at)
    if (p.kind === 'mark') return this.log.tasks.get(TaskTags.key(this.log.events[p.at]!))!.at.filter((i) => this.isChange(i))
    const { session_id } = this.log.events[p.at]!
    const task = TaskTags.key(this.log.events[p.at]!)
    const named = new Set<string | null>()
    const found: number[] = []
    for (let k = ProofLinks.placeIn(this.at, p.at); k >= 0; k--) {
      const i = this.at[k]!
      const e = this.log.events[i]!
      if (e.session_id !== session_id) continue
      if (i < p.at && (p.kind === 'commit' ? e.event_type === 'commit' : PromptReader.isPerson(e))) break
      if (e.event_type === 'commit' || StepKind.git(e, 'add') || StepKind.git(e, 'commit')) for (const f of e.file_paths) named.add(this.names.of(f))
      // a commit never holds a file outside the project
      if (this.isChange(i) && (p.kind !== 'commit' || e.file_paths.some((f) => !FileNames.isScratch(f)))) found.push(i)
    }
    if (p.kind !== 'commit') return found
    named.delete(null)
    const listed = found.filter((i) => this.log.events[i]!.file_paths.some((f) => named.has(this.names.of(f))))
    if (listed.length > 0) return listed
    const inTask = found.filter((i) => TaskTags.key(this.log.events[i]!) === task)
    return inTask.length > 0 ? inTask : found
  }

  /** a test pass speaks for the change made right before it, by the same unit when it made one, not for all that came earlier */
  private lastChange(at: number): number[] {
    const own = this.units.get(WorkUnit.idOf(this.log.events[at]!))?.at ?? []
    for (let k = ProofLinks.placeIn(own, at); k >= 0; k--) if (this.isChange(own[k]!)) return [own[k]!]
    const { session_id } = this.log.events[at]!
    for (let k = ProofLinks.placeIn(this.at, at); k >= 0; k--) if (this.log.events[this.at[k]!]!.session_id === session_id && this.isChange(this.at[k]!)) return [this.at[k]!]
    return []
  }

  private isChange(i: number): boolean {
    return !this.rejected.has(i) && this.kinds.mayWrite(this.log.events[i]!)
  }

  /** where place p is, or would be, in a sorted list of places */
  private static placeIn(list: number[], p: number): number {
    let [low, high] = [0, list.length - 1]
    while (low < high) {
      const mid = (low + high) >> 1
      if (list[mid]! < p) low = mid + 1
      else high = mid
    }
    return low
  }

  /** a last look, check or word in the same task belongs to the proof; the next piece of work does not, also when the log names no file for it */
  private tail(at: number): number {
    const task = TaskTags.key(this.log.events[at]!)
    let end = at
    const steps = this.log.tasks.get(task)!.at
    for (let k = ProofLinks.placeIn(steps, at) + 1; k < steps.length; k++) {
      const i = steps[k]!
      if (!this.kinds.closes(this.log.events[i]!)) break
      end = i
    }
    return end
  }
}
