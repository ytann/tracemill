import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ProjectTaskJobs, type TaskRef } from '../judge/project-task-jobs'
import { TASK_MARK_TARGET, type TaskMark } from '../judge/task-mark'
import type { TaskMarkStore } from '../judge/task-mark-store'
import type { TaskVerdict } from '../judge/task-judge-input'
import type { Demo } from './demo-data'
import { DemoDatabase } from './demo-database'

/** 30 made-up marks on the demo's own tasks: what a user would have said. Read from the demo database, never written to a file, never from a real user. */
export class DemoMarks implements Pick<TaskMarkStore, 'load'> {
  /** every task the logs call not done, for a fair test, and every third of the others, so the marks spread over the whole month */
  private static readonly EVERY = 3
  /** the one marked task where the made-up user does not agree with the logs */
  private static readonly OVERRULED = 7

  constructor(private readonly dbPath: string, private readonly caseName: string) {}

  /** the same marks for a report that has no database of its own */
  static async without(demo: Demo): Promise<Pick<TaskMarkStore, 'load'>> {
    const dir = mkdtempSync(join(tmpdir(), 'tm-demo-marks-'))
    try {
      const marks = await new DemoMarks(await DemoDatabase.build(dir, demo), demo.caseName).load()
      return { load: async () => marks }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  async load(): Promise<TaskMark[]> {
    const jobs = DemoMarks.jobs(this.dbPath)
    // only tasks the logs can decide: the others are what the judge is for
    const refs = jobs.refs(this.caseName)
    const done = refs.filter((r) => DemoMarks.logs(r) === 'done').filter((_, i) => i % DemoMarks.EVERY === 0)
    return [...done.slice(0, DemoMarks.OVERRULED + 1), ...refs.filter((r) => DemoMarks.logs(r) === 'not_done'), ...done.slice(DemoMarks.OVERRULED + 1)].slice(0, TASK_MARK_TARGET)
      .map((ref, i) => ({ project: this.caseName, harness: ref.harness, input: jobs.input(ref), mark: i === DemoMarks.OVERRULED ? 'not_done' : DemoMarks.logs(ref), marked_at: 0 }))
  }

  /** every demo task is over, whatever the clock of this machine says */
  static jobs(dbPath: string): ProjectTaskJobs {
    return new ProjectTaskJobs(dbPath, () => Number.MAX_SAFE_INTEGER)
  }

  /** the made-up truth about a task: what its log ended on */
  static logs(ref: TaskRef): TaskVerdict {
    return ref.outcome === 'committed' ? 'done' : ref.outcome === 'none' ? 'unsure' : 'not_done'
  }
}
