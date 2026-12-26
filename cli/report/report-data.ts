import type { JudgeTested } from '../judge/judge-standing'
import type { JudgeConsentAnswer, ReportJudgeOutcome } from '../judge/report-judge'
import type { TaskMarkStore } from '../judge/task-mark-store'
import type { AppliedRule } from '../../hooks/process/analysis/rule-effect'
import type { ProcessConfig } from '../../hooks/process/config'
import type { ProcessEvent } from '../../hooks/process/event'
import type { BenchmarkFile } from '../benchmarks/benchmark-types'
import type { FixOption } from '../fixes/fix-option'
import type { GuardState } from '../guards/guard-status'
import type { HarnessData } from '../harness/harness-data'
import type { HotspotReport } from '../hotspots/hotspot-types'
import type { QueryAnswer } from '../query/query-types'
import type { ScoreResult } from '../score/score-result'
import type { ScoreExtrasData } from './score-extras'
import type { SpendItem } from '../spend/spend-item'
import type { TaskMode } from '../score/task-mode'
import type { TokenEfficiency } from '../tokens/token-efficiency'
import type { FactSet } from './facts/fact'
import type { TaskSettling } from './task-settling'

/** route keys of the top tabs; 'problems' is the Troubleshoot tab (Diagnostics and Harness merged), 'harness' stays only for old links */
export type ReportTab = 'overview' | 'score' | 'work' | 'problems' | 'compare' | 'harness' | 'settings'

export interface ReportRoute {
  tab: ReportTab
  section: string
  id?: string
  query?: Record<string, string>
}

export interface FailureModeSummary {
  id: string
  name: string
  summary: string
  count: number
  sessions: number
  rateLabel: string
  /** tasks with this pattern, counted over the whole log; absent in older data */
  tasksHit?: number
  lostMs: number
  tokens: number
  why: string[]
  whySource: string
  whyTokens: number
  lowConfidence: boolean
  handcheckNote?: string
  sampleEvents: Array<{ id: string; time: string; tool: string; target: string; outcome: string }>
  fixOptions: FixOption[]
  evidenceRefs?: string[]
  /** what its first fix could save, where that is less than all its lost time (repeated failing steps: the runs after the second failure) */
  savableMs?: number
  /** every step this pattern flagged; a step can be flagged by more than one pattern */
  stepIds?: string[]
}

export interface JudgeDisplayRow {
  id: 'local' | 'claude' | 'agy' | 'jev' | 'hosted' | 'endpoint'
  name: string
  subtitle: string
  licence: string
  runsWhere: string
  cost: string
  testedRight: number | null
  testedOf: number | null
}

export interface JudgeStatusSnapshot {
  /** the id of the judge in use; '' when the judge is off */
  active: string
  activeLabel: string
  localFound: string | null
  rows: JudgeDisplayRow[]
  tokensUsed: number
  /** why the judge is off or incomplete; null when it ran fully */
  notice?: string | null
  answers?: { yes: number; no: number; unsure: number }
  /** steps the privacy gate kept back (not checked, never 0); absent when the check did not run */
  held?: number
  /** what the user answered when asked to turn the check on; absent when unknown */
  consent?: JudgeConsentAnswer
  /** the active judge's test on the current rubric */
  tested?: JudgeTested
  rubricVersion?: number
  /** who decided whether each task was done; absent in reports from before 1.0.0-beta.2 */
  tasks?: TaskSettling
}

export interface ReportHealth {
  logUnreadable?: string
  /** why the scores and problems could not be read; without it an empty page would look like a clean one */
  dbUnreadable?: string
  recorderOff?: boolean
  logGap?: { from: number; to: number }
  importing?: { done: number; total: number }
  notices?: { source: 'ingest' | 'judge'; at: number; message: string }[]
}

export interface ReportDbStats {
  path: string
  sizeBytes: number
  steps: number
  tasks: number
  sessions: number
  migratedFrom080: boolean
}

export interface ReportBuildInput {
  /** runs the judge before scoring; absent in tests and the demo, which never call a model */
  judgeRun?: (dbPath: string, caseName: string) => Promise<ReportJudgeOutcome>
  /** the user's own marks on whole tasks; when absent the file in pipelineDir, and none in a demo */
  taskMarks?: Pick<TaskMarkStore, 'load'>
  caseName: string
  periodLabel: string
  dbPath: string
  events: ProcessEvent[]
  config: ProcessConfig
  dismissed: string[]
  applied?: AppliedRule[]
  sessionNames?: Record<string, string>
  sessionBranches?: Record<string, string>
  generatedAt: number
  maxEvents: number
  other?: { caseName: string; events: ProcessEvent[] }
  cliPath: string
  eventsRoot: string
  pipelineDir: string
  health?: ReportHealth
  demo?: boolean
  guards?: GuardState[]
}

export interface ReportData {
  caseName: string
  periodLabel: string
  generatedAt: number
  cliPath: string
  eventsRoot: string
  pipelineDir: string
  events: ProcessEvent[]
  other?: { caseName: string; events: ProcessEvent[] }
  config: ProcessConfig
  dismissed: string[]
  applied?: AppliedRule[]
  sessionNames?: Record<string, string>
  sessionBranches?: Record<string, string>
  truncated: { shown: number; total: number } | null
  score: ScoreResult | null
  scoresByMode: Record<TaskMode, ScoreResult | null>
  scoresByScope: {
    session: Record<string, ScoreResult | null>
    week: Record<string, ScoreResult | null>
    project?: Record<string, ScoreResult | null>
    path?: Record<string, ScoreResult | null>
    task?: Record<string, ScoreResult | null>
  }
  usualScore: number | null
  /** what the Score page needs from the scorer beyond the results; absent when nothing was scored */
  scoreExtras?: ScoreExtrasData
  hotspots: { all: HotspotReport; d30: HotspotReport }
  failures: QueryAnswer
  failureModes: FailureModeSummary[]
  /** tasks that spent a lot without a yield; absent when the case has no database */
  spend?: { tasks: number; tokens: number; ms: number; items: SpendItem[] }
  /** what share of the output reached a result that stood; absent when the user's marks or goals could not be read */
  tokenEfficiency?: TokenEfficiency
  benchmarks: BenchmarkFile | null
  judge: JudgeStatusSnapshot
  dbStats: ReportDbStats | null
  health?: ReportHealth
  demo: boolean
  evidenceAudit: { shown: number; total: number; missing: string[] }
  evidenceRefs?: string[]
  contentOn: boolean
  /** every task with a step in the report, those of a session that moved to another folder included: the base of a mistake's tasks hit */
  loggedTasks?: number
  /** all tasks of the project, finished or not */
  scopeTasks?: number
  /** the guards switched on for this project; absent when nobody looked */
  guards?: GuardState[]
  /** how the harness itself is doing; absent until something was measured */
  harness?: HarnessData
  /** every figure of the report, computed once at build (cli/report/facts); absent in old fixtures, where pages compute them by the same rules */
  facts?: FactSet
}
