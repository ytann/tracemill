import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, isAbsolute } from 'node:path'

import { GuardFile } from '../../hooks/process/guard/guard-file'
import { AgyWorkspaceHook } from './agy-workspace-hook'
import type { RunLedger } from '../harness/run-ledger'
import type { RunRecord } from '../harness/run-record'
import type { LabHarness, LabPlan, LabTask } from './lab-plan'
import { LabSchedule, type LabJob } from './lab-schedule'
import type { ProcessResult, ProcessRunner } from './process-runner'
import { TaskFolder } from './task-folder'
import type { TaskSeals } from './task-seals'
import type { UsageReader } from './usage-reader'

export interface LabRunnerDeps {
  ledger: RunLedger
  seals: TaskSeals
  runner: ProcessRunner
  usage: UsageReader
  workRoot: string
  now: () => number
  log: (line: string) => void
}

/** `sealed`: also run the sealed tasks; without it they are not touched */
export interface LabRunOptions { maxRuns?: number; stopAt?: number; sealed?: boolean }

export interface LabRunResult { done: number; skipped: number; broken: number; left: number; /** the lab ended early because something was wrong */ stopped: boolean }

type RunBase = Omit<RunRecord, 'passed' | 'tokens' | 'durationMs' | 'mistakes' | 'codeSteps' | 'modelSteps'>

/** a run that broke this often is not tried again */
export const MAX_TRIES = 3
const BROKEN_IN_A_ROW = 3
/** the only variables of the parent that reach a run */
const PASS_ENV = ['PATH', 'HOME', 'LANG', 'TMPDIR']

/** runs every job of a plan that is not finished yet; each run works in a fresh copy that is removed after it */
export class LabRunner {
  constructor(private readonly deps: LabRunnerDeps) {}

  async run(plan: LabPlan, o: LabRunOptions = {}): Promise<LabRunResult> {
    const jobs = LabSchedule.jobs(plan).filter((j) => o.sealed === true || j.task.set !== 'sealed')
    let runs = (await this.deps.ledger.read()).runs
    const result: LabRunResult = { done: 0, skipped: jobs.filter((j) => LabRunner.finished(j.id, runs)).length, broken: 0, left: 0, stopped: false }
    await mkdir(this.deps.workRoot, { recursive: true })
    // every task of the plan, also the sealed ones that are not run now: a run may prepare them
    const tasks = plan.tasks
    const stop = (reason: string): void => {
      result.stopped = true
      this.deps.log(`stopped: ${reason}`)
    }
    const before = await this.deps.seals.open(tasks).catch((e: unknown) => {
      stop(LabRunner.message(e))
      return []
    })
    if (before.length > 0) stop(`these task folders are not as they were when the lab first saw them: ${before.join(', ')}. Put them back. If you changed them yourself, give the plan a new name: runs before and after would not be of the same task.`)
    let attempts = 0
    let streak = 0
    for (const job of result.stopped ? [] : jobs) {
      if (LabRunner.finished(job.id, runs)) continue
      const tries = LabRunner.tries(job.id, runs)
      if (tries >= MAX_TRIES) continue
      if (o.maxRuns !== undefined && attempts >= o.maxRuns) break
      if (o.stopAt !== undefined && this.deps.now() >= o.stopAt) break
      attempts++
      const id = tries === 0 ? job.id : `${job.id}~r${tries + 1}`
      const ran = await this.attempt(plan, job, id)
      // every task, not only this one: a run may have prepared a later one
      const changed = await this.deps.seals.changed(tasks)
      const record = changed.length > 0 ? { ...ran, passed: null } : ran
      if (!(await this.deps.seals.untouched()) || JSON.stringify((await this.deps.ledger.read()).runs) !== JSON.stringify(runs)) {
        stop('the list of runs or of task folders changed while a run was going. Put it back from a copy, or give the plan a new name.')
        break
      }
      await this.deps.ledger.append(record)
      runs = [...runs, record]
      if (record.passed === null) {
        result.broken++
        if (changed.length > 0) {
          stop(`${id} changed the task folder ${changed.join(', ')}. Put it back before you start again: runs after that would not be fair.`)
          break
        }
        streak++
        if (streak === BROKEN_IN_A_ROW) {
          stop(`${BROKEN_IN_A_ROW} broken runs in a row; fix the harness or the task, then start again.`)
          break
        }
        continue
      }
      streak = 0
      result.done++
      this.deps.log(`${id}: ${job.task.set === 'sealed' ? 'done, result closed' : record.passed ? 'passed' : 'failed'}`)
    }
    const after = (await this.deps.ledger.read()).runs
    result.left = jobs.filter((j) => !LabRunner.finished(j.id, after)).length
    return result
  }

  private async attempt(plan: LabPlan, job: LabJob, id: string): Promise<RunRecord> {
    const base = { v: 1 as const, id, at: this.deps.now(), harnessId: job.harness.id, model: job.harness.model, taskId: job.task.id, set: job.task.set, repeat: job.repeat }
    const broken = (reason: string): RunRecord => {
      this.deps.log(`${id}: broken, ${reason}`)
      return { ...base, passed: null, tokens: null, durationMs: 0, mistakes: [], codeSteps: 0, modelSteps: 0 }
    }
    const rules = await this.rules(plan, job.harness)
    const env = { ...LabRunner.env(job.harness), ...rules.env }
    try {
      return await this.withEnv(plan, job, base, env, broken)
    } finally {
      if (rules.path !== null) await rm(rules.path, { force: true })
    }
  }

  /** in a plan that tests a guard, Tracemill inside a run loads this file and nothing of the user's, and records nothing */
  private async rules(plan: LabPlan, h: LabHarness): Promise<{ path: string | null; env: Record<string, string> }> {
    if (plan.harnesses.every((x) => x.guard === undefined)) return { path: null, env: {} }
    if (h.guard === undefined) return { path: null, env: { TRACEMILL_LAB: 'none' } }
    const path = join(this.deps.workRoot, `rules-${randomUUID()}.json`)
    await writeFile(path, GuardFile.text([{ mode: 'on', rule: h.guard }]), { mode: 0o400 })
    return { path, env: { TRACEMILL_LAB: path } }
  }

  private async withEnv(plan: LabPlan, job: LabJob, base: RunBase, env: Record<string, string>, broken: (reason: string) => RunRecord): Promise<RunRecord> {
    if (job.harness.ready !== undefined) {
      let ready: ProcessResult
      try {
        ready = await this.deps.runner.run(job.harness.ready, { cwd: this.deps.workRoot, env, timeoutMs: plan.checkTimeoutMs })
      } catch (e) {
        return broken(`ready check did not start: ${LabRunner.message(e)}`)
      }
      if (ready.code !== 0) return broken('ready check failed')
    }
    let copy = ''
    try {
      copy = await mkdtemp(join(this.deps.workRoot, 'run-'))
      await TaskFolder.copy(job.task.dir, copy)
    } catch (e) {
      if (copy !== '') await rm(copy, { recursive: true, force: true })
      return broken(`copy failed: ${LabRunner.message(e)}`)
    }
    try {
      return await this.inCopy(plan, job, base, copy, env, broken)
    } finally {
      await rm(copy, { recursive: true, force: true })
    }
  }

  private async inCopy(plan: LabPlan, job: LabJob, base: RunBase, copy: string, env: Record<string, string>, broken: (reason: string) => RunRecord): Promise<RunRecord> {
    const argv = job.harness.command.map((a) => a.replaceAll('{prompt}', () => job.task.prompt).replaceAll('{dir}', () => copy))
    let agent: ProcessResult
    let unhook = async (): Promise<void> => {}
    // agy reads no TRACEMILL_LAB by itself; every setup gets the same hook, which does nothing without a rule
    if (plan.harnesses.some((h) => h.guard !== undefined) && AgyWorkspaceHook.isAgy(job.harness.command)) {
      try {
        unhook = await AgyWorkspaceHook.add(copy)
      } catch (e) {
        return broken(`guard hook could not be added: ${LabRunner.message(e)}`)
      }
    }
    try {
      agent = await this.deps.runner.run(argv, { cwd: copy, env, timeoutMs: plan.timeoutMs })
    } catch (e) {
      return broken(`agent did not start: ${LabRunner.message(e)}`)
    }
    const usage = this.deps.usage.read(agent.stdout, agent.cut)
    // checked before the protected files are put back from there
    if ((await this.deps.seals.changed([job.task])).length > 0) return broken('it changed the task folder')
    try {
      await unhook()
      await LabRunner.restore(job.task, copy)
    } catch (e) {
      return broken(`protected file could not be put back: ${LabRunner.message(e)}`)
    }
    let check: ProcessResult
    try {
      check = await this.deps.runner.run(job.task.check, { cwd: copy, env, timeoutMs: plan.checkTimeoutMs })
    } catch (e) {
      return broken(`check did not start: ${LabRunner.message(e)}`)
    }
    return { ...base, passed: check.code === 0, tokens: usage.tokens, durationMs: agent.durationMs, mistakes: usage.mistakes, codeSteps: usage.codeSteps, modelSteps: usage.modelSteps }
  }

  /** puts each protected file back from the source, never through a link that leads out of the copy */
  private static async restore(task: LabTask, copy: string): Promise<void> {
    const root = await realpath(copy)
    for (const p of task.protect) {
      const target = join(copy, p)
      const parent = dirname(target)
      let existing = parent
      while (!existsSync(existing)) existing = dirname(existing)
      const rel = relative(root, await realpath(existing))
      if (rel === '..' || rel.startsWith('../') || isAbsolute(rel)) throw new Error(`${p} leads out of the copy`)
      await mkdir(parent, { recursive: true })
      await rm(target, { recursive: true, force: true })
      if (existsSync(join(task.dir, p))) await TaskFolder.copy(task.dir, copy, p)
    }
  }

  private static env(h: LabHarness): Record<string, string> {
    const env: Record<string, string> = {}
    for (const key of PASS_ENV) {
      const v = process.env[key]
      if (v !== undefined) env[key] = v
    }
    return { ...env, ...h.env }
  }

  private static finished(jobId: string, runs: RunRecord[]): boolean {
    return runs.some((r) => r.id === jobId && r.passed !== null)
  }

  /** broken attempts of a job so far: the first try and its ~r2, ~r3 retries */
  private static tries(jobId: string, runs: RunRecord[]): number {
    return runs.filter((r) => r.id === jobId || r.id.startsWith(`${jobId}~r`)).length
  }

  private static message(e: unknown): string {
    return e instanceof Error ? e.message : String(e)
  }
}
