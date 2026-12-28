import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { ProcessEvent } from '../../hooks/process/event'
import { DemoDatabase } from '../demo/demo-database'
import { DemoHistory } from '../demo/demo-history'
import { FileTaskMarkStore } from '../judge/file-task-mark-store'
import { JudgeRubric } from '../judge/judge-rubric'
import { ProjectTaskJobs } from '../judge/project-task-jobs'
import { SqliteJudgeStore } from '../judge/sqlite-judge-store'
import type { TaskVerdict } from '../judge/task-judge-input'
import { TaskRubric } from '../judge/task-rubric'
import { NodeFileStore } from '../node-file-store'
import { ReportBuilder } from './report-builder'
import type { ReportData } from './report-data'
import { ScoreNumbers } from './score-numbers.fixture'

const root = mkdtempSync(join(tmpdir(), 'tm-unchanged-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const demo = DemoHistory.build()
let built = 0
/** the demo's events that `keep` lets through, in a real database; `prepare` adds marks and answers */
async function report(keep: (e: ProcessEvent) => boolean, prepare?: (dir: string, dbPath: string) => Promise<void>): Promise<ReportData> {
  const dir = join(root, String(built++))
  const events = demo.events.filter(keep)
  const dbPath = await DemoDatabase.build(dir, { ...demo, events })
  await prepare?.(dir, dbPath)
  return ReportBuilder.collect({
    caseName: demo.caseName, periodLabel: 'all', dbPath, events, config: demo.config, dismissed: [], applied: demo.applied, sessionNames: {}, sessionBranches: {},
    generatedAt: Date.UTC(2026, 11, 20), maxEvents: 200_000, cliPath: 'c', eventsRoot: 'e', pipelineDir: dir, demo: false,
    ...(prepare ? { judgeRun: async () => ({ judgeId: 'j', kind: 'claude' as const, name: 'J', tokensUsed: 0, answers: { yes: 0, no: 0, unsure: 0 }, notice: null, tested: 'untested' as const }) } : {}),
  })
}

const everything = (): boolean => true
const noCommits = (e: ProcessEvent): boolean => e.event_type !== 'commit'
const noResults = (e: ProcessEvent): boolean => e.event_type !== 'commit' && e.command_head !== 'pytest'
// worked out with the scorer of 1.0.0-beta.1, before marks and the judge could settle a task. One case was corrected on purpose afterwards:
// with commits not recorded, beta.1 gave 0 to a task that ended on passing tests (composite 58.3, success 0), against its own rule.
// 1.0.1-beta.2 (curve default-2) moved the reliability part: the demo's steps hold no hash of their arguments, so no step counts as a repeat
// the digest leaves the letter out since 1.0.1-beta.2; these three are what 96fc87a, before the letter could be held back, gives with the same digest.
// `held`: scores with a number and no letter, as most work rests on a commit alone or Success was not measured
const BEFORE: [string, (e: ProcessEvent) => boolean, ReturnType<typeof ScoreNumbers.of>][] = [
  ['the demo', everything, { composite: 89.8, success: [0.9357798165137615, 96.9, 109], digest: '55225cbc139105cf', results: 276, held: 8 }],
  ['commits not recorded', noCommits, { composite: 79, success: [100 / 105, 98.2, 105], digest: '4a19128036550bb7', results: 270, held: 4 }],
  ['no commits and no tests recorded', noResults, { composite: 54.4, success: [null, null, 0], digest: 'ee0ae1d2ce2679d8', results: 133, held: 97 }],
]

for (const [name, keep, before] of BEFORE) {
  test(`no marks and no judge: every score is as before (${name})`, async () => {
    const data = await report(keep)
    expect(ScoreNumbers.of(data)).toEqual(before)
    const { counts } = data.judge.tasks!
    expect([counts.mark, counts.judge, counts.logs]).toEqual([0, 0, before.success[2]!])
  }, 60_000)

  test(`unsure marks and a judge that failed its test: every score is as before, and what it says otherwise is listed (${name})`, async () => {
    const data = await report(keep, async (dir, dbPath) => {
      const jobs = new ProjectTaskJobs(dbPath, () => Date.UTC(2027, 0, 1))
      const refs = jobs.refs(demo.caseName)
      const store = new SqliteJudgeStore()
      store.open(dbPath)
      store.saveJudge({ id: 'j', kind: 'claude', name: 'J', licence: '', runs_where: '', rubric_version: JudgeRubric.VERSION })
      const verdict: TaskVerdict = 'not_done'
      for (const r of refs) store.tasks!.put({ session_id: r.sessionId, task_id: r.taskId, judge_id: 'j', rubric_version: TaskRubric.VERSION, verdict, evidence_step_id: jobs.input(r).steps[0]!.id, reason: '', tokens: 1, step_count: jobs.input(r).stepCount })
      store.tasks!.recordTest('j', TaskRubric.VERSION, 26, 30, 10)
      store.close()
      const marks = new FileTaskMarkStore(new NodeFileStore(), FileTaskMarkStore.pathFor(dir))
      for (const r of refs.slice(0, 3)) await marks.set({ project: 'p', harness: '', input: jobs.input(r), mark: 'unsure', marked_at: 1 })
    })
    expect(ScoreNumbers.of(data)).toEqual(before)
    const t = data.judge.tasks!
    expect([t.standing, t.test?.right, t.counts.judge, t.counts.mark, t.marked.sure]).toEqual(['failed', 26, 0, 0, 0])
    expect(t.judged).toBeGreaterThan(50)
    expect(t.disagreements.length).toBe(Math.round((before.success[0] ?? 0) * before.success[2]!))
  }, 60_000)
}

test('marks in the pipeline folder count in a real report, and a marks file that cannot be read leaves Success out and says so', async () => {
  const marksAt = (dir: string) => FileTaskMarkStore.pathFor(dir)
  const marked = await report(everything, async (dir, dbPath) => {
    const jobs = new ProjectTaskJobs(dbPath, () => Date.UTC(2027, 0, 1))
    const marks = new FileTaskMarkStore(new NodeFileStore(), marksAt(dir))
    for (const r of jobs.refs(demo.caseName).filter((x) => x.outcome === 'committed').slice(0, 10)) await marks.set({ project: 'p', harness: '', input: jobs.input(r), mark: 'not_done', marked_at: 1 })
  })
  expect(marked.judge.tasks!.counts).toEqual({ mark: 10, logs: 99, judge: 0, open: 1 })
  expect(marked.score!.axes[0]!.raw).toBeCloseTo((102 - 10) / 109, 10)
  expect(marked.scoreExtras!.unsuccessful.length).toBe(7 + 10)

  const broken = await report(everything, async (dir) => { await Bun.write(marksAt(dir), '{') })
  expect(broken.judge.tasks!.marksError).toContain('task-marks.json is not valid')
  expect([broken.score!.axes[0]!.score, broken.score!.axes[0]!.dropped]).toEqual([null, 'no-data'])
  expect(broken.score!.notes.join(' ')).toContain('Your own marks on tasks could not be read')
}, 60_000)
