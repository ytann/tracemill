import { UNSEEN_REPEATS } from '../../../score/repeated-steps'
import type { ProcessEvent } from '../../../../hooks/process/event'
import type { AxisId } from '../../../score/axis-id'
import type { ScoreResult } from '../../../score/score-result'
import { Dom } from '../../../viewer/client/dom'
import type { PageContext } from '../page-registry'
import { ReportRouter } from '../report-router'
import { ScoreUsual } from '../score-usual'
import { SCORE_PAGE_WORDS, SCORE_WORDS } from '../words/score-words'
import { SCORE_V093_WORDS as W } from '../words/score-v093-words'
import type { BehindPiece, ScoreBehind } from './score-behind'
import { ScorePartTrend } from './score-part-trend'
import type { WaterfallPart } from './score-waterfall'

/** One part's detail, for the side panel: its value against your usual, what pulls it down, its weeks and where it comes from. */
export class ScorePartPanel {
  static title(part: WaterfallPart): string {
    return SCORE_PAGE_WORDS.partTitle(part.label, ScorePartPanel.value(part))
  }

  /** `events` are those of the score on screen; `behind` is what the part's row on the page shows, null for one kind of work */
  static body(ctx: PageContext, score: ScoreResult, part: WaterfallPart, events: ProcessEvent[], behind: ScoreBehind | null): HTMLElement {
    const { axis, label, source } = part
    const value = ScorePartPanel.value(part)
    const body = Dom.el('div', { class: 'tm-score-part' })
    const say = (text: string): void => { body.appendChild(Dom.el('p', {}, text)) }

    say(SCORE_WORDS.axisSummary(axis))
    say(SCORE_PAGE_WORDS.measuredFrom(axis, part.weight > 0))
    if (source.dropped === 'not-in-mode') say(`${label} ${W.notUsedInMode}.`)
    else if (value === null) say(part.reason ?? SCORE_PAGE_WORDS.missingReason(axis))
    else {
      // a part with no weight is shown but does not count in the score
      if (part.weight <= 0) say(`${label} is ${W.notCounted}.`)
      ScorePartPanel.againstUsual(ctx, axis, value, say)
      if (axis === 'autonomy' && typeof source.raw === 'number') say(W.autonomyRaw(source.raw, source.n))
    }

    body.appendChild(Dom.el('h3', {}, W.pullsDownHeading))
    const pulls = value === null ? [] : ScorePartPanel.pulls(ctx, score, part, events, behind)
    if (pulls.length) for (const line of pulls) say(line)
    else say(value !== null && behind === null ? SCORE_PAGE_WORDS.usualOnly : W.nothingPullsDown(label))
    ScorePartPanel.links(body, axis, events)

    body.appendChild(ScorePartTrend.render(ctx.data, axis, label))

    if (value !== null) {
      const trust = SCORE_WORDS.trustWord(source.trust, source.judgeId, SCORE_WORDS.isJudgeRough(ctx.data.judge))
      const by = source.settled?.counts
      const line = by !== undefined && by.mark + by.judge > 0 ? W.settledLine(source.n, by) : W.sourceLine(source.n, trust)
      say(`${W.sourceHeading(label, value)} ${line}`)
    }
    return body
  }

  private static value(part: WaterfallPart): number | null {
    return part.reason !== null || part.score === null ? null : Math.round(part.score)
  }

  /** your usual for this part, and the change against it; level is not said while the weeks fall */
  private static againstUsual(ctx: PageContext, axis: AxisId, value: number, say: (text: string) => void): void {
    const usual = ScoreUsual.forAxis(ctx.data.scoresByScope.session, axis)
    if (usual === null) return
    const change = value - Math.round(usual)
    const recent = Object.keys(ctx.data.scoresByScope.week).sort()
      .flatMap((key) => ctx.data.scoresByScope.week[key]?.axes.find((a) => a.axis === axis)?.score ?? [])
      .slice(-W.trendMinWeeks).map((v) => Math.round(v))
    const falling = recent.length >= W.trendMinWeeks && recent.every((v, i) => i === 0 || v < recent[i - 1]!)
    const words = change !== 0 ? `${change > 0 ? '+' : ''}${change} vs usual`
      : falling ? W.fallingWeeks(recent[0]!, recent[recent.length - 1]!, recent.length) : W.levelWithUsual
    say(`${SCORE_PAGE_WORDS.usualArea(Math.round(usual))}: ${words}. ${W.usualMeans}`)
  }

  private static pulls(ctx: PageContext, score: ScoreResult, part: WaterfallPart, events: ProcessEvent[], behind: ScoreBehind | null): string[] {
    const lines = score.notes.filter((n) => n.toLowerCase().includes(part.label.toLowerCase()) && !(ctx.data.demo && n.startsWith(UNSEEN_REPEATS)))
    const count = (id: string): number => ctx.data.failureModes.find((m) => m.id === id)?.count ?? 0
    let found: string | null = null
    if (part.axis === 'autonomy') {
      found = W.autonomyPulls(
        ScorePartPanel.corrections(events).length,
        events.filter((e) => (e.permission?.answer ?? '') !== '').length,
        events.filter((e) => e.event_type === 'decision').length,
        events.filter((e) => e.friction_kind === 'permission_denial').length,
      )
    }
    else {
      // the same count, in the same words, as the part's row on the page
      const row = behind?.of(part.axis, part.source) ?? null
      if (row !== null) found = [{ text: row.title }, ...row.detail].map((p: BehindPiece) => `${p.command ? p.text : `${p.text.charAt(0).toUpperCase()}${p.text.slice(1)}`}.`).join(' ')
      // older data does not say which steps, so there is no row to repeat; its counts are the project's
      else if (part.axis === 'focus' && behind !== null && score.scope.kind === 'project') found = W.focusPulls(count('loop'), count('rework'))
    }
    if (found !== null) lines.push(found)
    if (part.axis === 'autonomy') {
      // what was corrected, from the recorded prompt text
      const said = ScorePartPanel.corrections(events).map((e) => e.intent).filter((t) => t !== '')
      if (said.length) lines.push(W.correctionQuote(said[said.length - 1]!, said.length))
    }
    return lines
  }

  /** autonomy is about you stepping in: its causes are your corrections, listed on Tasks, not on Causes */
  private static links(body: HTMLElement, axis: AxisId, events: ProcessEvent[]): void {
    const link = (href: string, text: string): void => { body.appendChild(Dom.el('p', {}, Dom.el('a', { href }, `${text} ›`))) }
    if (axis === 'autonomy' && ScorePartPanel.corrections(events).length) {
      link(ReportRouter.link('work', 'tasks', undefined, { filter: 'correction' }), W.correctionsLink)
    } else {
      link(ReportRouter.link('problems', 'mistakes'), W.causesLink)
    }
    link(ReportRouter.link('compare', 'runs'), SCORE_PAGE_WORDS.beforeAfterLink)
  }

  private static corrections(events: ProcessEvent[]): ProcessEvent[] {
    return events.filter((e) => e.event_type === 'user_prompt' && e.prompt_tag === 'correction')
  }
}
