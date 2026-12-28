import type { Database } from 'bun:sqlite'

import type { HandcheckLookup } from '../score/handcheck-lookup'
import { AXIS_IDS } from '../score/axis-id'
import { UNSEEN_REPEATS } from '../score/repeated-steps'
import { ScopeMeasurer } from '../score/scope-measurer'
import { ScoreRunner } from '../score/score-runner'
import type { ScoreResult } from '../score/score-result'
import type { Scope, ScopeKind } from '../score/scope'
import { SMALL_SAMPLE_BELOW } from '../score/score-limits'
import { SqliteGoalCheckSource } from '../score/sqlite-goal-check-source'
import { SqliteMeasureSource } from '../score/sqlite-measure-source'
import { TaskSettler } from '../score/task-settler'
import { WeekKey } from '../score/week-key'
import { EvidenceLookup } from './evidence-lookup'
import { MemoryScoreStore } from './memory-score-store'
import type { QueryOptions, QueryRow } from './query-types'
import { MAX_EVIDENCE } from './query-types'
import type { ScoreSource } from './score-source'

const WEEK_MS = 7 * 86_400_000
const NO_HANDCHECK: HandcheckLookup = { passed: () => false }

/** adapter over tasks 13 and 14: scores each scope in memory on read-only handles; nothing is stored */
export class DatabaseScoreSource implements ScoreSource {
  constructor(private readonly now: () => number = Date.now, private readonly handcheck: HandcheckLookup = NO_HANDCHECK, private readonly settler: TaskSettler = TaskSettler.logsOnly()) {}

  scores(db: Database, o: QueryOptions): { rows: QueryRow[]; total: number; notices: string[] } {
    const kind: ScopeKind = o.scope ?? 'project'
    const ids = DatabaseScoreSource.scopeIds(db, kind, o)
    const notices: string[] = []
    if (kind === 'week' && (o.project !== undefined || o.session !== undefined)) notices.push('--project and --session do not apply to the week scope')
    const source = new SqliteMeasureSource(db.filename)
    const goals = new SqliteGoalCheckSource(db.filename, null, 1)
    try {
      const runner = new ScoreRunner(source, ScopeMeasurer.standard(source, this.handcheck, goals, this.settler).measures, new MemoryScoreStore(), {
        smallSampleBelow: SMALL_SAMPLE_BELOW, now: this.now,
      })
      const results = ids.slice(0, o.limit).map((id) => runner.run({ kind, id }))
      if (results.some((r) => r.judgeId === '')) notices.push('the AI-judged parts are left out: no judge is set up for queries')
      if (this.settler.marksError !== null) notices.push(`your own marks on tasks could not be read, so success is left out: ${this.settler.marksError}`)
      for (const n of new Set(results.flatMap((r) => r.notes.filter((x) => /^(Early estimate|Small sample)/.test(x))))) notices.push(n)
      const held = results.filter((r) => r.gradeHeld !== undefined)
      if (results.length === 1) notices.push(...results[0]!.notes.filter((n) => n.startsWith('No grade:') || n.startsWith(UNSEEN_REPEATS)))
      else if (held.length > 0) notices.push(`${held.length} of ${results.length} have a score and no grade: nothing shows that their work was right, or most of it rests on a commit alone. Ask for one of them to see which.`)
      return { rows: results.map((r) => DatabaseScoreSource.row(db, r)), total: ids.length, notices }
    } finally {
      source.close()
      goals.close()
    }
  }

  private static scopeIds(db: Database, kind: ScopeKind, o: QueryOptions): string[] {
    if (kind === 'session') {
      if (o.session !== undefined) return (db.query('SELECT DISTINCT session_id AS id FROM task WHERE session_id = ?').all(o.session) as { id: string }[]).map((r) => r.id)
      const sql = o.project === undefined
        ? 'SELECT t.session_id AS id FROM task t GROUP BY t.session_id ORDER BY MAX(t.started) DESC, t.session_id'
        : 'SELECT t.session_id AS id FROM task t WHERE t.case_name = ? GROUP BY t.session_id ORDER BY MAX(t.started) DESC, t.session_id'
      return (db.query(sql).all(...(o.project === undefined ? [] : [o.project])) as { id: string }[]).map((r) => r.id)
    }
    if (kind === 'project') {
      const rows = o.project === undefined
        ? db.query('SELECT DISTINCT case_name AS id FROM task ORDER BY case_name').all()
        : db.query('SELECT DISTINCT case_name AS id FROM task WHERE case_name = ?').all(o.project)
      return (rows as { id: string }[]).map((r) => r.id)
    }
    const times = db.query('SELECT COALESCE(NULLIF(ended, 0), started) AS t FROM task').all() as { t: number }[]
    return [...new Set(times.map((r) => WeekKey.of(r.t)))].sort().reverse()
  }

  private static row(db: Database, r: ScoreResult): QueryRow {
    const fields: QueryRow['fields'] = {
      scope: r.scope.kind, scope_id: r.scope.id, mode: r.mode, composite: r.composite, grade: r.grade, confidence: r.confidence,
      label: [r.earlyEstimate ? 'early estimate' : '', r.smallSample ? 'small sample' : ''].filter(Boolean).join(', '),
      judge: r.judgeId, curve_version: r.curveVersion,
    }
    for (const id of AXIS_IDS) fields[id] = r.axes.find((a) => a.axis === id)?.score ?? null
    const ev = DatabaseScoreSource.evidence(db, r.scope)
    return { fields, evidence: ev.refs, evidence_total: ev.total }
  }

  private static evidence(db: Database, scope: Scope): { refs: QueryRow['evidence']; total: number } {
    let where: string
    let params: (string | number)[]
    if (scope.kind === 'session') { where = 'session_id = ?'; params = [scope.id] }
    else if (scope.kind === 'project') { where = 'case_name = ?'; params = [scope.id] }
    else {
      const start = WeekKey.start(scope.id) ?? 0
      where = 'ts >= ? AND ts < ?'
      params = [start, start + WEEK_MS]
    }
    const total = (db.query(`SELECT COUNT(*) AS n FROM step WHERE ${where}`).get(...params) as { n: number }).n
    const ids = (db.query(`SELECT id FROM step WHERE ${where} ORDER BY ts DESC, id LIMIT ?`).all(...params, MAX_EVIDENCE) as { id: string }[]).map((r) => r.id)
    return { refs: EvidenceLookup.refs(db, ids), total }
  }
}
