import { AXIS_IDS, AXIS_LABELS, type AxisId } from './axis-id'
import { AxisFloor } from './axis-floor'
import type { AxisMeasureResult } from './axis-measure-result'
import { FixedGradeRule } from './fixed-grade-rule'
import { ModeWeightTable } from './mode-weight-table'
import type { ReferenceCurve } from './reference-curve'
import { UNSEEN_REPEATS } from './repeated-steps'
import { MIN_FINISHED_TASKS, SMALL_SAMPLE_BELOW } from './score-limits'
import type { AxisScore, ScoreResult } from './score-result'
import type { Scope } from './scope'
import type { TaskMode } from './task-mode'
import { WorkConfirmation } from './work-confirmation'

export interface ScoreInput {
  scope: Scope
  mode: TaskMode
  axes: AxisMeasureResult[]
  tasksInScope: number
  finishedTotal: number
  curve: ReferenceCurve
  smallSampleBelow?: number
  now: number
}

const round1 = (x: number): number => Math.round(x * 10) / 10

/** turns six raw measures into axis scores, a composite, a grade and the notes that explain them */
export class ScoreEngine {
  private readonly table = new ModeWeightTable()
  private readonly rule = new FixedGradeRule()

  /** the one place for the rule: efficiency compares you with your own usual, so on the default (grade) curve it has weight 0; it counts only on your own curve */
  static onlyVsUsual(axis: AxisId, curve: ReferenceCurve): boolean {
    return axis === 'efficiency' && curve.kind === 'default'
  }

  score(input: ScoreInput): ScoreResult {
    const base = this.table.weights(input.mode)
    const below = input.smallSampleBelow ?? SMALL_SAMPLE_BELOW
    const axes: AxisScore[] = AXIS_IDS.map((axis) => this.axisScore(axis, input, base[axis] === 0))

    const noData = axes.filter((a) => a.dropped === 'no-data').map((a) => a.axis)
    const weights = this.table.effective(input.mode, [...noData, ...AXIS_IDS.filter((a) => ScoreEngine.onlyVsUsual(a, input.curve))])
    const used = axes.filter((a) => a.dropped === null)
    for (const a of axes) a.weight = weights && a.dropped === null ? weights[a.axis] : 0

    const composite = weights && used.length ? round1(used.reduce((s, a) => s + (a.score as number) * a.weight / 100, 0)) : null
    const weighted = used.filter((a) => a.weight > 0)
    const success = axes.find((a) => a.axis === 'success')
    const unconfirmed = composite !== null && success !== undefined && success.dropped === null && success.weight > 0 && success.confirmation !== undefined && WorkConfirmation.missing(success.confirmation)
    // the kind of work has a result, but nothing in the log says how it went: the number then only covers how the work was done
    const unmeasured = composite !== null && success !== undefined && success.dropped === 'no-data'
    const gradeHeld = unmeasured ? 'success-not-measured' : unconfirmed ? 'unconfirmed' : null
    const grade = composite === null || gradeHeld !== null ? null : this.rule.grade(composite, weighted.map((a) => a.score as number))
    let weakest: AxisScore | null = null
    for (const a of weighted) if (weakest === null || (a.score as number) < (weakest.score as number)) weakest = a

    const earlyEstimate = input.finishedTotal < MIN_FINISHED_TASKS
    const smallSample = input.tasksInScope < below
    const notes: string[] = []
    if (noData.length) {
      const possible = 6 - axes.filter((a) => a.dropped === 'not-in-mode').length
      const left = AXIS_IDS.filter((a) => noData.includes(a)).map((a) => AXIS_LABELS[a]).join(', ')
      notes.push(`Worked out from ${possible - noData.length} of ${possible} areas. Left out: ${left} (not enough data).`)
    }
    for (const a of axes) if (a.dropped === 'no-data' && a.missingReason) notes.push(a.missingReason)
    const reliability = input.axes.find((a) => a.axis === 'reliability')
    if (reliability?.repeatsUnseen !== undefined) notes.push(`${UNSEEN_REPEATS} in ${reliability.repeatsUnseen} of ${reliability.n} tasks the log cannot show repeated steps, because an older version or agy wrote it. For Claude Code sessions, "backfill <project folder>" reads the transcripts again and adds what is missing.`)
    if (axes.some((a) => a.againstUsual)) notes.push('Efficiency compares you with your own usual, so it is shown but does not change the grade.')
    if (unmeasured) {
      const why = success?.missingReason === undefined ? 'nothing in the log shows whether the work was right' : 'Success could not be worked out'
      notes.push(`No grade: ${why}. The number only covers how the work was done.`)
    }
    if (unconfirmed) {
      const { commitOnly, confirmed } = success!.confirmation!
      notes.push(`No grade: ${commitOnly} of ${commitOnly + confirmed} tasks that could be judged ended in a commit that no test, mark or check confirmed. A commit shows the work was saved, not that it was right.`)
    }
    if (earlyEstimate) notes.push(`Early estimate: you have ${input.finishedTotal} finished tasks; ${MIN_FINISHED_TASKS} are needed for a steady score.`)
    if (smallSample) notes.push(`Small sample: ${input.tasksInScope} tasks in this scope; ${below} are needed.`)
    for (const a of axes) if (a.floorApplied) notes.push(`${AXIS_LABELS[a.axis]} is held down by a fixed floor because many tasks failed.`)

    return {
      scope: input.scope,
      mode: input.mode,
      composite,
      grade,
      ...(gradeHeld !== null ? { gradeHeld } : {}),
      axes,
      weakest: weakest ? weakest.axis : null,
      earlyEstimate,
      smallSample,
      counts: { finishedTotal: input.finishedTotal, neededTotal: MIN_FINISHED_TASKS, inScope: input.tasksInScope, neededScope: below },
      notes,
      curveVersion: input.curve.version,
      judgeId: used.find((a) => a.judgeId)?.judgeId ?? '',
      confidence: earlyEstimate || smallSample || composite === null ? 'low' : 'normal',
      computedAt: input.now,
    }
  }

  private axisScore(axis: AxisId, input: ScoreInput, notInMode: boolean): AxisScore {
    const m = input.axes.find((a) => a.axis === axis)
    const out: AxisScore = {
      axis, raw: m?.raw ?? null, score: null, weight: 0, trust: m?.trust ?? 'counted', n: m?.n ?? 0,
      floorApplied: false, dropped: null, evidenceRefs: m?.evidenceRefs ?? [], judgeId: m?.judgeId ?? null,
      ...(m?.settled ? { settled: m.settled } : {}),
      ...(m?.confirmation ? { confirmation: m.confirmation } : {}),
    }
    if (notInMode) return { ...out, dropped: 'not-in-mode' }
    if (!m || !m.enough || m.raw === null) return { ...out, dropped: 'no-data', ...(m?.missingReason ? { missingReason: m.missingReason } : {}) }
    const curveScore = input.curve.map(axis, m.raw)
    const ceiling = Number.isFinite(m.raw) ? AxisFloor.ceiling(axis, m.raw) : 100
    out.score = round1(Math.min(curveScore, ceiling))
    out.floorApplied = ceiling < curveScore
    if (axis === 'efficiency') out.againstUsual = true
    return out
  }
}
