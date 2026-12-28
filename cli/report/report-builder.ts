import type { AppliedRule } from '../../hooks/process/analysis/rule-effect'
import { ScoreUsual } from './client/score-usual'
import type { ProcessEvent } from '../../hooks/process/event'
import { TaskTags } from '../../hooks/process/analysis/task-tags'
import { FailureEcho } from '../../hooks/process/failure-echo'
import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { ActivityMapper } from '../../hooks/process/activity-map'
import { Redactor } from '../../hooks/process/redactor'
import { TraceBuilder } from '../../hooks/process/analysis/trace-builder'
import { Variants } from '../../hooks/process/analysis/variants'
import { BenchmarkLoader } from '../benchmarks/benchmark-loader'
import { FailureModeTaxonomy } from '../failure-modes/failure-mode-taxonomy'
import { FailureReporter } from '../monitoring/failure-reporter'
import { NodeFileStore } from '../node-file-store'
import { RetrySavings } from './retry-savings'
import { ScoreExtras, type ScoreExtrasData } from './score-extras'
import { JsonlHandCheckLog } from '../handcheck/jsonl-hand-check-log'
import { HandcheckSnapshot } from '../score/handcheck-snapshot'
import type { HandcheckLookup } from '../score/handcheck-lookup'
import { RankedFixCatalogue } from '../fixes/ranked-fix-catalogue'
import { ObservedHarness } from '../harness/observed-harness'
import type { HotspotReport } from '../hotspots/hotspot-types'
import { HotspotRanker } from '../hotspots/hotspot-ranker'
import { SqliteHotspotSource } from '../hotspots/sqlite-hotspot-source'
import { QueryServiceFactory } from '../query/query-service-factory'
import { ReadOnlyDatabase } from '../query/read-only-database'
import type { QueryAnswer } from '../query/query-types'
import type { MeasureSource } from '../score/measure-source'
import { ScopeMeasurer } from '../score/scope-measurer'
import type { ScoreResult } from '../score/score-result'
import { ScoreRunner } from '../score/score-runner'
import type { CurveAnchorRow, ScoreStore } from '../score/score-store'
import { FileTaskMarkStore } from '../judge/file-task-mark-store'
import { taskIdOf } from '../judge/task-mark'
import type { TaskMarkStore } from '../judge/task-mark-store'
import { JudgeRubric } from '../judge/judge-rubric'
import { SuccessMeasure } from '../score/success-measure'
import { TaskSettlingSource } from './task-settling-source'
import type { TaskSettling } from './task-settling'
import type { GoalCheckSource } from '../score/goal-check-source'
import { SqliteGoalCheckSource } from '../score/sqlite-goal-check-source'
import { SqliteMeasureSource } from '../score/sqlite-measure-source'
import { TASK_MODES, type TaskMode } from '../score/task-mode'
import { WeekKey } from '../score/week-key'
import { ImportBackup } from '../trajectory/import-backup'
import type { StepRow } from '../trajectory/step-row'
import { EventCodec, type Packed } from '../viewer/client/event-codec'
import { CallLabels } from './call-labels'
import { Format } from '../viewer/client/format'
import { STYLE } from '../viewer/client/style'
import { Theme } from '../viewer/client/theme'
import { SpendSource } from '../spend/spend-source'
import type { TokenEfficiency } from '../tokens/token-efficiency'
import { TokenEfficiencyMeter } from '../tokens/token-efficiency-meter'
import { TokenGoalStore } from '../tokens/token-goal-store'
import { TemplateWhy } from '../why/template-why'
import { REPORT_STYLE } from './client/report-style'
import type { Notice } from '../monitoring/notice'
import type { FactSet } from './facts/fact'
import { FactStamp } from './facts/fact-stamp'
import { ReportFacts } from './facts/report-facts'
import type { FailureModeSummary, JudgeStatusSnapshot, ReportBuildInput, ReportData, ReportDbStats, ReportHealth } from './report-data'

const EMPTY_FAILURES: QueryAnswer = {
  kind: 'failures',
  columns: ['mode', 'name', 'steps', 'sessions', 'last_time'],
  rows: [],
  total: 0,
  cut: false,
  note: 'no data yet',
  content: 'off',
  notices: [],
}

class InMemoryScoreStore implements ScoreStore {
  private readonly curves = new Map<string, CurveAnchorRow[]>()
  private readonly results: ScoreResult[] = []
  open(): void {}
  close(): void {}
  save(result: ScoreResult): void {
    this.results.push(result)
  }
  find(): ScoreResult | null {
    return null
  }
  saveCurve(version: string, rows: CurveAnchorRow[]): void {
    if (!this.curves.has(version)) this.curves.set(version, rows)
  }
  curveRows(version: string): CurveAnchorRow[] {
    return this.curves.get(version) ?? []
  }
}

interface RawStepRow {
  id: string
  case_name: string
  session_id: string
  task_id: string
  ts: number
  stage: string
  event_type: string
  tool: string
  cmd_head: string
  cmd_sub: string
  outcome: StepRow['outcome']
  tokens_in: number
  tokens_out: number
  cache_read: number
  cache_write: number
  duration_ms: number
  actor_kind: string
  agent_type: string
  model: string
  friction_kind: string
  failure_mode_id: string
  commit_sha: string
  src_file: string
  src_offset: number
}

export class ReportBuilder {
  async build(input: ReportBuildInput): Promise<string> {
    return (await this.render(input)).html
  }

  /** the report page, the facts it shows and the data both came from; the same input gives byte-identical output */
  async render(input: ReportBuildInput): Promise<{ html: string; facts: FactSet; data: ReportData }> {
    const data = await ReportBuilder.collect(input)
    // one set of labels for both, so that a call can still be compared across the two projects
    const labels = new CallLabels()
    const packed: Omit<ReportData, 'events' | 'other'> & { events: Packed; other?: { caseName: string; events: Packed } } = {
      ...data,
      events: EventCodec.encode(labels.of(data.events)),
      other: data.other ? { caseName: data.other.caseName, events: EventCodec.encode(labels.of(data.other.events)) } : undefined,
    }
    const json = JSON.stringify(packed).replace(/</g, '\\u003c')
    const client = await ReportBuilder.bundle()
    const html = [
      '<!doctype html>',
      '<html lang="en">',
      '<head>',
      '<meta charset="utf-8">',
      `<meta http-equiv="Content-Security-Policy" content="${ReportBuilder.policy(client)}">`,
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<title>Tracemill Report</title>',
      `<style>${STYLE}\n${REPORT_STYLE}\n${Theme.css()}</style>`,
      '</head>',
      '<body>',
      '<div id="app"></div>',
      `<script id="data" type="application/json">${json}</script>`,
      `<script>${client}</script>`,
      '</body>',
      '</html>',
      '',
    ].join('\n')
    return { html, facts: data.facts!, data }
  }

  static policy(script: string): string {
    const hash = createHash('sha256').update(script).digest('base64')
    return `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`
  }

  /** the input health plus the failure notices, absent when there is nothing to say */
  private static health(health: ReportHealth | undefined, notices: Notice[]): ReportHealth | undefined {
    if (notices.length === 0) return health
    return { ...health, notices }
  }

  static async collect(input: ReportBuildInput): Promise<ReportData> {
    const { events, truncated } = ReportBuilder.window(input.events, input.maxEvents)
    const emptyHotspot = (w: 'all' | '30d'): HotspotReport => ({
      case_name: input.caseName,
      window: w,
      generatedAt: input.generatedAt,
      totalFiles: 0,
      rankedFiles: 0,
      files: [],
      signalsMissing: [],
    })
    let failures: QueryAnswer = EMPTY_FAILURES
    let hotspots = { all: emptyHotspot('all'), d30: emptyHotspot('30d') }
    let dbStats: ReportDbStats | null = null
    let dbUnreadable: string | undefined
    let score: ScoreResult | null = null
    let projectTaskCount = 0
    const scoresByMode: Record<TaskMode, ScoreResult | null> = { build: null, fix: null, research: null, ops: null }
    const scoresByScope: ReportData['scoresByScope'] = { session: {}, week: {}, project: {}, path: {}, task: {} }
    let usualScore: number | null = null
    let scoreExtras: ScoreExtrasData | undefined
    let failureModes: FailureModeSummary[] = []
    let spend: ReportData['spend']
    const evidenceRefs = new Set<string>()
    let settling: TaskSettling | undefined
    let evidenceAudit: ReportData['evidenceAudit'] = { shown: 0, total: 0, missing: [] }

    const judged = input.judgeRun !== undefined && input.dbPath && existsSync(input.dbPath)
      ? await input.judgeRun(input.dbPath, input.caseName)
      : null

    if (input.dbPath && existsSync(input.dbPath)) {
      try {
        const sizeBytes = statSync(input.dbPath).size
        const service = QueryServiceFactory.open(input.dbPath, false)
        try {
          failures = service.failures({ project: input.caseName, limit: 50 })
        } finally {
          service.close()
        }

        const hs = new SqliteHotspotSource(input.dbPath)
        try {
          hotspots = {
            all: HotspotRanker.rank(hs, input.caseName, 'all', input.generatedAt),
            d30: HotspotRanker.rank(hs, input.caseName, '30d', input.generatedAt),
          }
        } finally {
          hs.close()
        }

        const db = ReadOnlyDatabase.open(input.dbPath)
        try {
          const stepRow = db.query('SELECT COUNT(*) AS c FROM step').get() as { c: number }
          const sessRow = db.query('SELECT COUNT(DISTINCT session_id) AS c FROM step').get() as { c: number }
          const taskRow = db.query('SELECT COUNT(*) AS c FROM task').get() as { c: number }
          const distinctTaskRow = taskRow.c > 0
            ? taskRow
            : (db.query("SELECT COUNT(DISTINCT session_id || '/' || task_id) AS c FROM step WHERE task_id IS NOT NULL AND task_id <> ''").get() as { c: number })
          dbStats = {
            path: input.dbPath,
            sizeBytes,
            steps: stepRow.c,
            tasks: distinctTaskRow.c,
            sessions: sessRow.c,
            migratedFrom080: ImportBackup.exists(input.pipelineDir),
          }

          const refStmt = db.query('SELECT src_file, src_offset FROM step WHERE id = ? LIMIT 1')
          const resolveRef = (stepId: string): string | null => {
            const r = refStmt.get(stepId) as { src_file: string; src_offset: number } | null
            return r && r.src_file ? `${r.src_file}@${r.src_offset}` : null
          }

          failureModes = await ReportBuilder.collectFailureModes(db, input.events, resolveRef)
          spend = new SpendSource(db).summary(input.events, input.config)
          for (const m of failureModes) {
            for (const r of m.evidenceRefs ?? []) evidenceRefs.add(r)
          }

          // an area is 'checked' only when its detector passed a hand-check on file; none on file means counted
          const handcheck = await HandcheckSnapshot.from(new JsonlHandCheckLog(new NodeFileStore(), `${input.pipelineDir}/handchecks.jsonl`))
          const marks = ReportBuilder.marks(input)
          const settled = await TaskSettlingSource.open(input.dbPath, marks, judged?.judgeId ?? null)
          const scored = ReportBuilder.collectScores(input.dbPath, input.caseName, events, input.config, input.generatedAt, resolveRef, judged?.judgeId ?? null, handcheck, input.applied ?? [], settled)
          settling = scored.settling
          score = scored.score
          projectTaskCount = scored.taskCount
          for (const m of TASK_MODES) scoresByMode[m] = scored.scoresByMode[m]
          scoresByScope.session = scored.scoresByScope.session
          scoresByScope.week = scored.scoresByScope.week
          scoresByScope.project = scored.scoresByScope.project
          scoresByScope.path = scored.scoresByScope.path
          scoresByScope.task = scored.scoresByScope.task
          usualScore = scored.usualScore
          scoreExtras = scored.extras
          for (const r of scored.evidenceRefs) evidenceRefs.add(r)

          const missing: string[] = []
          let totalBlocks = 0
          let shownBlocks = 0
          if (score) {
            totalBlocks++
            if (score.counts.inScope > 0) shownBlocks++
            else missing.push('score')
          }
          for (const m of failureModes) {
            totalBlocks++
            if (m.sampleEvents.length > 0) shownBlocks++
            else missing.push(`mode:${m.id}`)
          }
          for (const h of hotspots.all.files.filter((f) => !f.lowConfidence)) {
            totalBlocks++
            shownBlocks++
          }
          evidenceAudit = { shown: shownBlocks, total: totalBlocks, missing }
        } finally {
          db.close()
        }
      } catch (e) {
        dbStats = null
        dbUnreadable = Redactor.text(e instanceof Error ? e.message : String(e))
      }
    }

    const loaded = new BenchmarkLoader().load()
    const judge: JudgeStatusSnapshot = {
      active: judged?.kind ?? '',
      activeLabel: judged?.name ?? 'Off',
      notice: judged?.notice ?? null,
      answers: judged?.answers,
      held: judged?.held,
      consent: judged?.consent,
      tested: judged?.tested,
      rubricVersion: judged === null ? undefined : JudgeRubric.VERSION,
      localFound: null,
      tokensUsed: judged?.tokensUsed ?? 0,
      ...(settling === undefined ? {} : { tasks: settling }),
      rows: ([
        { id: 'local', name: 'Local open model', subtitle: 'Selene Mini 8B or Flow Judge 3.8B, through Ollama or LM Studio', licence: 'Apache-2.0', runsWhere: 'Your machine. Nothing leaves it.', cost: 'Free. Slower.', testedRight: null, testedOf: 30 },
        { id: 'claude', name: 'Your Claude', subtitle: 'Haiku by default', licence: 'Your Claude plan', runsWhere: 'Your steps and tasks go to Anthropic, as in normal use.', cost: 'About 1,200 tokens a step, at most 100,000 per report.', testedRight: null, testedOf: 30 },
        { id: 'agy', name: 'Your agy', subtitle: 'Gemini Hydrogen by default', licence: 'Google / Antigravity terms (your account)', runsWhere: 'Your steps and tasks go to Google, through your own agy. Opt in.', cost: 'Your agy account. At most 100,000 tokens per report.', testedRight: null, testedOf: 30 },
        { id: 'jev', name: 'Jev', subtitle: 'TypeSafe\'s decision model, with your own key', licence: 'TypeSafe terms', runsWhere: 'Step and task text goes to TypeSafe. Opt in.', cost: 'TypeSafe\'s price.', testedRight: null, testedOf: 30 },
        { id: 'hosted', name: 'Hosted judge', subtitle: 'A model from a vendor, with your own key', licence: 'Vendor terms', runsWhere: 'Step and task text goes to the vendor. Opt in.', cost: 'Vendor price. Fast.', testedRight: null, testedOf: 30 },
        { id: 'endpoint', name: 'Your own endpoint', subtitle: 'Any OpenAI-compatible server', licence: 'Your choice', runsWhere: 'Where you point it.', cost: 'Yours.', testedRight: null, testedOf: 30 },
      ] satisfies JudgeStatusSnapshot['rows']).map((r) => judged !== null && r.id === judged.kind && judged.testedRight != null ? { ...r, testedRight: judged.testedRight, testedOf: judged.testedOf ?? 30 } : r),
    }

    const data: ReportData = {
      caseName: input.caseName,
      periodLabel: input.periodLabel,
      generatedAt: input.generatedAt,
      cliPath: input.cliPath,
      eventsRoot: input.eventsRoot,
      pipelineDir: input.pipelineDir,
      events,
      other: input.other,
      config: input.config,
      dismissed: input.dismissed,
      applied: input.applied,
      sessionNames: input.sessionNames,
      sessionBranches: input.sessionBranches,
      truncated,
      score,
      scoresByMode,
      scoresByScope,
      usualScore,
      scoreExtras,
      hotspots,
      failures,
      failureModes,
      spend,
      tokenEfficiency: await ReportBuilder.tokenEfficiency(input),
      benchmarks: loaded.file,
      judge,
      dbStats,
      health: ReportBuilder.health(dbUnreadable === undefined ? input.health : { ...input.health, dbUnreadable }, await FailureReporter.read(input.pipelineDir)),
      demo: input.demo === true,
      evidenceAudit,
      evidenceRefs: [...evidenceRefs],
      contentOn: input.config.signals?.content === true,
      loggedTasks: new Set(input.events.map(TaskTags.key)).size,
      scopeTasks: score === null ? undefined : projectTaskCount,
      harness: ObservedHarness.of(input.events),
      guards: input.guards,
    }
    data.facts = FactStamp.set(ReportFacts.compute(ReportFacts.inputOf(data, events)), FactStamp.of(events, input.generatedAt))
    return data
  }

  /** the user's own marks on tasks; none in a demo */
  private static marks(input: ReportBuildInput): Pick<TaskMarkStore, 'load'> {
    return input.taskMarks ?? (input.demo === true ? { load: async () => [] } : new FileTaskMarkStore(new NodeFileStore(), FileTaskMarkStore.pathFor(input.pipelineDir)))
  }

  /** over the whole log, also when the page shows only its newest steps; left out when what the user said about it cannot be read */
  private static async tokenEfficiency(input: ReportBuildInput): Promise<TokenEfficiency | undefined> {
    try {
      return TokenEfficiencyMeter.measure({
        events: input.events,
        sessionBranches: input.sessionBranches,
        marks: Object.fromEntries((await ReportBuilder.marks(input).load()).map((m) => [taskIdOf(m.input), m.mark])),
        saved: input.demo === true ? undefined : await new TokenGoalStore(new NodeFileStore(), TokenGoalStore.pathFor(input.pipelineDir, input.caseName)).load(),
        mapper: ActivityMapper.shared(input.config.mapping),
      })
    } catch {
      return undefined
    }
  }

  private static collectScores(
    dbPath: string,
    caseName: string,
    events: ReportBuildInput['events'],
    config: ReportBuildInput['config'],
    now: number,
    resolveRef: (stepId: string) => string | null,
    judgeId: string | null,
    handcheck: HandcheckLookup,
    applied: AppliedRule[],
    settled: TaskSettlingSource,
  ): {
    score: ScoreResult | null
    scoresByMode: Record<TaskMode, ScoreResult | null>
    scoresByScope: ReportData['scoresByScope']
    usualScore: number | null
    evidenceRefs: string[]
    taskCount: number
    extras?: ScoreExtrasData
    settling: TaskSettling
  } {
    const scoresByMode: Record<TaskMode, ScoreResult | null> = { build: null, fix: null, research: null, ops: null }
    const scoresByScope: ReportData['scoresByScope'] = { session: {}, week: {}, project: {}, path: {}, task: {} }
    const evidenceRefs: string[] = []
    const source = new SqliteMeasureSource(dbPath)
    let goals: (GoalCheckSource & { close(): void }) | undefined
    try {
      const projectScope = { kind: 'project' as const, id: caseName }
      const projectTasks = source.tasksInScope(projectScope)
      if (projectTasks.length === 0) return { score: null, scoresByMode, scoresByScope, usualScore: null, evidenceRefs, taskCount: 0, settling: settled.of([]) }

      goals = judgeId === null
        ? { judgeId: () => null, verdictsFor: () => null, close: () => {} }
        : new SqliteGoalCheckSource(dbPath, judgeId, JudgeRubric.VERSION)
      const store = new InMemoryScoreStore()
      const runner = new ScoreRunner(source, ScopeMeasurer.standard(source, handcheck, goals, settled.settler).measures, store, {
        smallSampleBelow: 5,
        now: () => now,
      })

      const projectScore = runner.run(projectScope)
      const mapRefs = (res: ScoreResult): ScoreResult => ({
        ...res,
        axes: res.axes.map((axis) => {
          const refs: string[] = []
          for (const id of axis.evidenceRefs) {
            if (id.includes('@')) refs.push(id)
            else {
              const mapped = resolveRef(id)
              if (mapped) refs.push(mapped)
            }
          }
          for (const r of refs) if (evidenceRefs.length < 40) evidenceRefs.push(r)
          return { ...axis, evidenceRefs: refs.length > 0 ? refs : axis.evidenceRefs }
        }),
      })

      const score = mapRefs(projectScore)
      for (const mode of TASK_MODES) {
        if (projectTasks.some((t) => t.mode === mode)) {
          scoresByMode[mode] = mapRefs(runner.run(projectScope, mode))
        }
      }

      const projectIds = [...new Set([caseName, ...source.finishedTasks().map((t) => t.project).filter(Boolean)])]
      for (const pid of projectIds) {
        const res = pid === caseName ? score : runner.run({ kind: 'project', id: pid })
        if (scoresByScope.project) scoresByScope.project[pid] = res
      }

      const sessionIds = [...new Set(events.map((e) => e.session_id))]
      for (const sid of sessionIds) {
        const sTasks = source.tasksInScope({ kind: 'session', id: sid })
        if (sTasks.length > 0) scoresByScope.session[sid] = runner.run({ kind: 'session', id: sid })
      }

      const weekIds = [...new Set(events.map((e) => WeekKey.of(e.ts)))]
      for (const wid of weekIds) {
        const wTasks = source.tasksInScope({ kind: 'week', id: wid })
        if (wTasks.length > 0) {
          const res = runner.run({ kind: 'week', id: wid })
          scoresByScope.week[wid] = res
        }
      }

      const recentTasks = [...projectTasks].sort((a, b) => b.started - a.started).slice(0, 100)
      for (const t of recentTasks) {
        if (scoresByScope.task) scoresByScope.task[t.taskId] = runner.run({ kind: 'task', id: t.taskId })
      }

      /** the report's own scorer over a subset of the project's tasks */
      const scoreSubset = (subset: typeof projectTasks, id: string): ScoreResult => {
        const subsetSource: MeasureSource = {
          tasksInScope: () => subset,
          finishedTasks: (mode) => source.finishedTasks(mode),
          context: () => source.context(),
        }
        return new ScoreRunner(subsetSource, ScopeMeasurer.standard(subsetSource, handcheck, goals!, settled.settler).measures, new InMemoryScoreStore(), {
          smallSampleBelow: 5,
          now: () => now,
        }).run({ kind: 'project', id })
      }

      const mapper = ActivityMapper.shared(config.mapping)
      const traces = TraceBuilder.build(events, 'task')
      const variants = Variants.key(traces, mapper)
      const taskById = new Map(projectTasks.map((t) => [t.taskId, t]))
      for (const v of variants) {
        const subset = v.traceIds.flatMap((id) => {
          const found = taskById.get(id)
          return found ? [found] : []
        })
        if (subset.length === 0) continue
        const label = v.path.length > 0 ? v.path.map((s) => Format.step(s)).join(' → ') : 'No change, test or commit'
        if (scoresByScope.path) scoresByScope.path[label] = scoreSubset(subset, label)
      }

      const usualScore = ScoreUsual.total(scoresByScope.session)

      const extras = ScoreExtras.of(projectTasks, applied, (subset) => scoreSubset(subset, 'stretch').composite, new SuccessMeasure(settled.settler))

      return { score, scoresByMode, scoresByScope, usualScore, evidenceRefs, taskCount: projectTasks.length, extras, settling: settled.of(projectTasks) }
    } finally {
      source.close()
      goals?.close()
    }
  }

  /** `events` is the report's full list, before the newest-steps cut: a session can hold steps logged under another case, so the case name cannot pick them */
  private static async collectFailureModes(
    db: ReturnType<typeof ReadOnlyDatabase.open>,
    events: ProcessEvent[],
    resolveRef: (stepId: string) => string | null,
  ): Promise<FailureModeSummary[]> {
    const fileStmt = db.query('SELECT path FROM step_file WHERE step_id = ? ORDER BY path')
    const whyWriter = new TemplateWhy()
    const catalogue = new RankedFixCatalogue()
    const byId = new Map(events.map((e) => [e.id, e]))
    const rows = (db.query(
      `SELECT id, case_name, session_id, task_id, ts, stage, event_type, tool, cmd_head, cmd_sub,
              outcome, tokens_in, tokens_out, cache_read, cache_write, duration_ms,
              actor_kind, agent_type, model, friction_kind, failure_mode_id, commit_sha, src_file, src_offset
       FROM step
       WHERE session_id IN (SELECT value FROM json_each(?)) AND failure_mode_id <> ''
       ORDER BY ts DESC, id DESC`,
    ).all(JSON.stringify([...new Set(events.map((e) => e.session_id))])) as RawStepRow[]).filter((r) => byId.has(r.id))

    const byMode = new Map<string, RawStepRow[]>()
    for (const r of rows) {
      const list = byMode.get(r.failure_mode_id)
      if (list) list.push(r)
      else byMode.set(r.failure_mode_id, [r])
    }

    const totalTasks = new Set(events.map(TaskTags.key)).size
    // a tool error is logged next to its call; the call holds the time and the tokens, and may be counted under another mode already
    const taken = new Set(rows.filter((r) => r.event_type !== 'friction').map((r) => r.id))
    const cost = (h: RawStepRow): { ms: number; tokens: number } => {
      const callId = FailureEcho.callId(h.id)
      if (callId === h.id) return { ms: h.duration_ms || 0, tokens: (h.tokens_in || 0) + (h.tokens_out || 0) }
      const call = taken.has(callId) ? undefined : byId.get(callId)
      return { ms: call?.duration_ms ?? 0, tokens: (call?.tokens.input ?? 0) + (call?.tokens.output ?? 0) }
    }
    const summaries: FailureModeSummary[] = []
    for (const mode of FailureModeTaxonomy.MODES) {
      const hits = byMode.get(mode.id)
      if (!hits || hits.length === 0) continue
      const sessions = new Set(hits.map((h) => h.session_id)).size
      const lostMs = hits.reduce((sum, h) => sum + cost(h).ms, 0)
      const tokens = hits.reduce((sum, h) => sum + cost(h).tokens, 0)
      const stepRows: StepRow[] = hits.slice(0, 20).map((h) => ({
        ...h,
        tool: h.tool || byId.get(FailureEcho.callId(h.id))?.raw_tool || '',
        cmd_head: h.cmd_head || byId.get(FailureEcho.callId(h.id))?.command_head || '',
        files: (fileStmt.all(h.id) as { path: string }[]).map((f) => f.path),
      }))
      const reason = `${mode.name}: ${hits.length} ${hits.length === 1 ? 'step' : 'steps'} across ${sessions} ${sessions === 1 ? 'session' : 'sessions'}`
      const why = await whyWriter.write({ mode, steps: stepRows, hit_reason: reason, count: hits.length })
      const reasons = ReportBuilder.reasons(hits, byId)
      const chain = mode.id === 'tool_error' && reasons !== null ? why.chain.map((line, i) => (i === 2 ? `The errors here: ${reasons}.` : line)) : why.chain
      const sampleEvents = stepRows.slice(0, 5).map((s) => ({ s, call: byId.get(FailureEcho.callId(s.id)) })).map(({ s, call }) => ({
        id: s.id,
        time: Format.dayTime(s.ts),
        tool: s.tool || call?.raw_tool || s.event_type,
        target: s.files[0] ?? ([s.cmd_head || call?.file_paths[0] || call?.command_head || s.stage, FailureEcho.reason(call?.error_kind)].filter(Boolean).join(': ')),
        outcome: s.outcome || 'unknown',
      }))
      const evidenceRefs = hits
        .slice(0, 10)
        .map((h) => (h.src_file ? `${h.src_file}@${h.src_offset}` : resolveRef(h.id)))
        .filter((x): x is string => Boolean(x))
      const fixOptions = catalogue.options(mode.id, {
        evidence_step_ids: hits.map((h) => h.id),
        sessions,
        proposals: [],
        errors: ReportBuilder.errorKinds(hits, byId),
      })
      const denom = Math.max(1, totalTasks)
      const tasksHit = new Set(hits.map((h) => `${h.session_id}\n${h.task_id}`)).size
      summaries.push({
        id: mode.id,
        name: mode.name,
        summary: mode.rule,
        count: hits.length,
        sessions,
        rateLabel: `in ${tasksHit} of ${denom} tasks`,
        tasksHit,
        lostMs,
        ...(mode.id === 'loop' ? { savableMs: RetrySavings.ms(hits.map((h) => FailureEcho.callId(h.id)), events) } : {}),
        tokens,
        why: chain,
        whySource: 'rule template',
        whyTokens: 0,
        lowConfidence: false,
        sampleEvents,
        fixOptions,
        evidenceRefs,
        stepIds: [...new Set(hits.map((h) => h.id))],
      })
    }

    return summaries.sort((a, b) => b.lostMs - a.lostMs || b.count - a.count)
  }

  /** the known kinds of error behind failed calls, most common first */
  private static errorKinds(hits: RawStepRow[], byId: Map<string, ProcessEvent>): string[] {
    const counts = new Map<string, number>()
    for (const h of hits) {
      const kind = byId.get(FailureEcho.callId(h.id))?.error_kind
      if (kind !== undefined) counts.set(kind, (counts.get(kind) ?? 0) + 1)
    }
    return [...counts].sort((a, z) => z[1] - a[1]).map(([kind]) => kind)
  }

  /** the known reasons behind failed calls, most common first; null when the logs do not say */
  private static reasons(hits: RawStepRow[], byId: Map<string, ProcessEvent>): string | null {
    const counts = new Map<string, number>()
    for (const h of hits) {
      const reason = FailureEcho.reason(byId.get(FailureEcho.callId(h.id))?.error_kind)
      if (reason !== null) counts.set(reason, (counts.get(reason) ?? 0) + 1)
    }
    return counts.size === 0 ? null : [...counts].sort((a, z) => z[1] - a[1]).slice(0, 4).map(([r, n]) => `${r} (${n})`).join(', ')
  }

  private static window(events: ReportBuildInput['events'], max: number): { events: ReportBuildInput['events']; truncated: ReportData['truncated'] } {
    if (events.length <= max) return { events, truncated: null }
    const kept = events.slice().sort((a, b) => a.ts - b.ts).slice(-max)
    return { events: kept, truncated: { shown: kept.length, total: events.length } }
  }

  private static async bundle(): Promise<string> {
    const result = await Bun.build({
      entrypoints: [join(import.meta.dir, 'client', 'main.ts')],
      target: 'browser',
      minify: true,
    })
    if (!result.success) throw new Error(result.logs.map(String).join('\n'))
    return await result.outputs[0].text()
  }
}
