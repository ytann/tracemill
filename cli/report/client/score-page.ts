import { Dom } from '../../viewer/client/dom'
import { TaskTags } from '../../../hooks/process/analysis/task-tags'
import type { ProcessEvent } from '../../../hooks/process/event'
import { UNSEEN_REPEATS } from '../../score/repeated-steps'
import { MODE_LABELS, type TaskMode } from '../../score/task-mode'
import type { ScoreResult } from '../../score/score-result'
import { WeekKey } from '../../score/week-key'
import { FactText } from './fact-text'
import { FactsView } from './facts-view'
import { HoverNote } from './hover-note'
import { JudgeState } from './judge/judge-state'
import type { PageContext } from './page-registry'
import { ReportRouter } from './report-router'
import { ScoreMethodPage } from './score-method-page'
import { ScoreBehind } from './score/score-behind'
import { ScorePartPanel } from './score/score-part-panel'
import { ScoreRule } from './score/score-rule'
import { ScoreWaterfall, type Waterfall, type WaterfallPart } from './score/score-waterfall'
import { ScoreWaterfallView } from './score/score-waterfall-view'
import { ScoreWeeks } from './score/score-weeks'
import { SessionName } from './session-name'
import { SuccessEvidence } from './success-evidence'
import { WholeProject } from './whole-project'
import { AnswerHeader } from './ui/answer-header'
import { EmptyState } from './ui/empty-state'
import { SidePanel } from './ui/side-panel'
import { FactWords } from './words/fact-words'
import { JUDGE_PAGE_WORDS } from './words/judge-page-words'
import { OverviewWords } from './words/overview-words'
import { PAGE_WORDS } from './words/page-words'
import { SCORE_PAGE_WORDS, SCORING_MODE_OPTIONS, SCORE_WORDS } from './words/score-words'
import { SCORE_V093_WORDS as W } from './words/score-v093-words'
import { TOKEN_WORDS } from './words/token-efficiency-words'

type ScoreScope = 'project' | 'session' | 'week'

interface ScoreViewState {
  scope: ScoreScope
  selectedSessionId: string | null
  selectedWeekKey: string | null
}

/** Score page: "What stands between me and 100?" From 100 down, one drop per part of the score. */
export class ScorePage {
  private static readonly viewStates = new WeakMap<object, ScoreViewState>()

  static render(host: HTMLElement, ctx: PageContext): void {
    const view = ScorePage.stateFor(ctx)
    const score = ScorePage.activeScore(ctx, view)
    const events = ScorePage.scopeEvents(ctx, view)
    const waterfall = score === null ? null : ScoreWaterfall.of(score, (axis) => SuccessEvidence.reason(axis, events, W.successNoEvidence))
    // registered during the render, so that a `?more=method` link opens it
    const method = SidePanel.trigger('method', PAGE_WORDS.howMade(SCORE_PAGE_WORDS.methodTitle), () => ({
      title: SCORE_PAGE_WORDS.methodTitle,
      body: Dom.el('div', {}, ScorePage.scopeControls(ctx, view), ScoreMethodPage.body(ctx)),
    }))

    host.appendChild(Dom.el('div', { class: 'tm-page-top tm-score-top' },
      waterfall === null
        ? Dom.el('p', { class: 'tm-answer-q' }, SCORE_PAGE_WORDS.question)
        : AnswerHeader.render({ question: SCORE_PAGE_WORDS.question, headline: [Dom.el('span', { class: 'tm-wrap', title: SCORE_PAGE_WORDS.hints.headline }, ScorePage.headline(waterfall))], sub: view.scope === 'project' ? WholeProject.note(ctx) : undefined }),
      Dom.el('div', { class: 'tm-score-links' }, method,
        Dom.el('a', { href: ReportRouter.link('score', 'judge') }, JUDGE_PAGE_WORDS.scoreLink(new JudgeState(ctx.data.judge).name)),
        Dom.el('a', { href: ReportRouter.link('score', 'tokens') }, TOKEN_WORDS.scoreLink))))

    if (score === null || waterfall === null) {
      host.appendChild(ScorePage.buildEmpty(ctx, score))
      return
    }

    const notes = ScorePage.notes(ctx, view, score)
    if (notes) host.appendChild(notes)
    // one kind of work cannot be split out of the logs here
    const behind = ScorePage.shownMode(ctx, view) === null ? new ScoreBehind(ctx.data, events) : null
    // each part's way into its detail; registered during the render, so that a `?more=part-…` link opens it
    const name = (part: WaterfallPart, label: string = part.label): HTMLElement => {
      const button = SidePanel.trigger(`part-${part.axis}`, label, () => ({
        title: ScorePartPanel.title(part),
        body: ScorePartPanel.body(ctx, score, part, events, behind),
      }))
      button.setAttribute('title', SCORE_PAGE_WORDS.measuredFrom(part.axis, part.weight > 0))
      return button
    }
    const head = ctx.data.truncated ? SCORE_PAGE_WORDS.behindHeadRecent(ctx.data.truncated.shown, ctx.data.truncated.total) : SCORE_PAGE_WORDS.behindHead
    host.appendChild(ScoreWaterfallView.render(waterfall, behind, ctx.data.usualScore, ScorePage.basis(ctx, score), name, head))

    const rule = ScoreRule.newest(ctx.data)
    host.appendChild(Dom.el('div', { class: 'tm-score-lower' },
      ScoreWeeks.render(ctx.data, rule ? ScorePage.mixedWeek(ctx.data.events, rule.ts) : null),
      ...(rule ? [ScoreRule.render(ctx.data, rule)] : [])))
  }

  /** how many tasks the score rests on; the project score's count is a report fact, another scope or kind of work counts its own */
  private static basis(ctx: PageContext, score: ScoreResult): (Node | string)[] {
    const facts = FactsView.of(ctx)
    return score === ctx.data.score
      ? FactText.nodes(FactWords.scoreBasedOn(score.earlyEstimate, facts), facts)
      : [W.subLine(score.counts.inScope, score.earlyEstimate)]
  }

  private static headline(waterfall: Waterfall): string {
    const biggest = waterfall.drops[0]
    return biggest
      ? SCORE_PAGE_WORDS.headline(biggest.label, biggest.points.toFixed(1), waterfall.lost.toFixed(1))
      : waterfall.held > 0 ? SCORE_PAGE_WORDS.nothingMeasuredLost : SCORE_PAGE_WORDS.nothingLost
  }

  /** the kind of work picked by hand, when the project score is scored as one kind */
  private static shownMode(ctx: PageContext, view: ScoreViewState): TaskMode | null {
    return view.scope === 'project' && ctx.state.scoringMode !== 'auto' ? ctx.state.scoringMode : null
  }

  /** what must be said about the score on screen: which one it is, and how far to trust it */
  private static notes(ctx: PageContext, view: ScoreViewState, score: ScoreResult): HTMLElement | null {
    const lines: HTMLElement[] = []
    const say = (text: string): void => { lines.push(Dom.el('p', {}, text)) }
    const mode = ScorePage.shownMode(ctx, view)
    if (mode !== null) say(SCORE_PAGE_WORDS.shownMode(MODE_LABELS[mode]))
    if (view.scope === 'session') {
      const id = ScorePage.pickedSession(ctx, view) ?? ''
      say(SCORE_PAGE_WORDS.shownSession(SessionName.of(ScorePage.sessionOrder(ctx), ctx.data.sessionNames).get(id) ?? id))
    }
    if (view.scope === 'week') {
      const key = ScorePage.pickedWeek(ctx, view) ?? ''
      say(SCORE_PAGE_WORDS.shownWeek(ScoreWeeks.date(WeekKey.start(key) ?? 0)))
    }
    if (score.composite !== null && score.grade === null) {
      const why = score.notes.find((n) => n.startsWith('No grade:'))
      say(why ? `This score has no grade: ${why.slice('No grade: '.length)}` : 'This score has no grade.')
    }
    // the sample project has no transcripts to read again
    const unseen = ctx.data.demo ? undefined : score.notes.find((n) => n.startsWith(UNSEEN_REPEATS))
    if (unseen !== undefined) say(unseen)
    if (score.earlyEstimate) {
      lines.push(Dom.el('p', {}, HoverNote.trigger(
        SCORE_WORDS.earlyEstimateTitle,
        SCORE_WORDS.earlyEstimateBody(score.counts.finishedTotal, score.counts.neededTotal),
        SCORE_WORDS.earlyEstimateTitle,
      )))
    }
    if (score.smallSample) say(W.smallSample)
    return lines.length ? Dom.el('div', { class: 'tm-score-notes' }, ...lines) : null
  }

  /** the logs of the scope on screen; a task belongs to the week it ended in, as in the scorer */
  private static scopeEvents(ctx: PageContext, view: ScoreViewState): ProcessEvent[] {
    if (view.scope === 'session') {
      const id = ScorePage.pickedSession(ctx, view)
      return ctx.data.events.filter((e) => e.session_id === id)
    }
    if (view.scope === 'week') {
      const week = ScorePage.pickedWeek(ctx, view)
      const ended = new Map<string, number>()
      for (const e of ctx.data.events) ended.set(TaskTags.key(e), Math.max(ended.get(TaskTags.key(e)) ?? 0, e.ts))
      return ctx.data.events.filter((e) => WeekKey.of(ended.get(TaskTags.key(e))!) === week)
    }
    return ctx.data.events
  }

  /** the date of the week holding tasks started on both sides of `ts`, or null */
  private static mixedWeek(events: ProcessEvent[], ts: number): string | null {
    const started = new Map<string, number>()
    const ended = new Map<string, number>()
    for (const e of events) {
      const key = TaskTags.key(e)
      started.set(key, Math.min(started.get(key) ?? e.ts, e.ts))
      ended.set(key, Math.max(ended.get(key) ?? e.ts, e.ts))
    }
    const sides = new Map<string, Set<boolean>>()
    for (const [key, end] of ended) {
      const week = WeekKey.of(end)
      sides.set(week, (sides.get(week) ?? new Set<boolean>()).add(started.get(key)! < ts))
    }
    const mixed = [...sides].filter(([, s]) => s.size === 2).map(([week]) => week).sort()[0]
    return mixed === undefined ? null : ScoreWeeks.date(WeekKey.start(mixed)!)
  }

  /** which score the page shows: project, one session or one week, and by which kind of work */
  private static scopeControls(ctx: PageContext, view: ScoreViewState): HTMLElement {
    const wrap = Dom.el('div', { class: 'tm-score-scope' }, Dom.el('h3', {}, SCORE_PAGE_WORDS.scopeHeading))
    const scopeBar = Dom.el('div', { class: 'tm-score-scope-tabs', role: 'tablist', 'aria-label': 'Score scope' })
    for (const s of [
      { id: 'project' as const, label: 'Project' },
      { id: 'session' as const, label: 'Session' },
      { id: 'week' as const, label: 'Week' },
    ]) {
      const active = view.scope === s.id
      const btn = Dom.el('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': String(active),
        'data-scope': s.id,
        class: active ? 'tm-pop-tab active' : 'tm-pop-tab',
      }, s.label)
      btn.addEventListener('click', () => {
        view.scope = s.id
        ctx.rerender()
      })
      scopeBar.appendChild(btn)
    }
    wrap.appendChild(scopeBar)

    const picker = ScorePage.buildPicker(ctx, view)
    if (picker) wrap.appendChild(picker)

    const modeSelect = Dom.el('select', {
      class: 'tm-score-mode-select',
      'aria-label': 'Scoring mode',
      'data-control': 'scoring-mode',
    })
    for (const opt of SCORING_MODE_OPTIONS) {
      const attrs: Record<string, string> = { value: opt.id }
      if (ctx.state.scoringMode === opt.id) attrs.selected = 'selected'
      modeSelect.appendChild(Dom.el('option', attrs, opt.label))
    }
    modeSelect.addEventListener('change', (ev: Event) => {
      const raw = (ev.target as HTMLSelectElement | null)?.value ?? (modeSelect as HTMLSelectElement).value
      const next = (raw === 'auto' || raw === 'build' || raw === 'fix' || raw === 'research' || raw === 'ops')
        ? (raw as TaskMode | 'auto')
        : 'auto'
      view.scope = 'project'
      ctx.state.set({ scoringMode: next })
      ctx.rerender()
    })
    wrap.appendChild(Dom.el('div', { class: 'tm-score-mode-wrap' }, modeSelect))

    const shown = ScorePage.activeScore(ctx, view)
    if (shown !== null && shown.judgeId === '') {
      const on = new JudgeState(ctx.data.judge).phase === 'on'
      wrap.appendChild(Dom.el('p', {}, on ? SCORE_WORDS.judgeNotCountedNote : SCORE_WORDS.judgeOffNote, ' ',
        Dom.el('a', { href: ReportRouter.link('score', 'judge') }, `${on ? SCORE_WORDS.judgeNotCountedLink : SCORE_WORDS.judgeOffLink} ›`)))
    } else if (shown !== null) {
      wrap.appendChild(Dom.el('p', {}, `AI-judged${ctx.data.demo ? ' with sample answers' : ''} · ${SCORE_WORDS.judgeTestLine(ctx.data.judge, shown.axes.filter((a) => a.judgeId).map((a) => a.axis))}`))
    }
    return wrap
  }

  private static stateFor(ctx: PageContext): ScoreViewState {
    let s = ScorePage.viewStates.get(ctx.state)
    if (!s) {
      const qScope = ctx.route.query?.scope
      const initScope: ScoreScope = (qScope === 'session' || qScope === 'week') ? qScope : 'project'
      s = {
        scope: initScope,
        selectedSessionId: null,
        selectedWeekKey: null,
      }
      ScorePage.viewStates.set(ctx.state, s)
    }
    return s
  }

  private static activeScore(ctx: PageContext, view: ScoreViewState): ScoreResult | null {
    if (view.scope === 'session') {
      const id = ScorePage.pickedSession(ctx, view)
      return id ? (ctx.data.scoresByScope.session[id] ?? null) : null
    }
    if (view.scope === 'week') {
      const key = ScorePage.pickedWeek(ctx, view)
      return key ? (ctx.data.scoresByScope.week[key] ?? null) : null
    }
    if (ctx.state.scoringMode !== 'auto') {
      return ctx.data.scoresByMode[ctx.state.scoringMode] ?? null
    }
    return ctx.data.score
  }

  /** Newest session first, by computedAt. */
  private static sessionOrder(ctx: PageContext): string[] {
    const sessions = ctx.data.scoresByScope.session
    return Object.keys(sessions).sort((a, b) => (sessions[b]?.computedAt ?? 0) - (sessions[a]?.computedAt ?? 0))
  }

  /** Newest week first. Week keys such as 2026-W51 sort by date as text. */
  private static weekOrder(ctx: PageContext): string[] {
    return Object.keys(ctx.data.scoresByScope.week).sort().reverse()
  }

  private static pickedSession(ctx: PageContext, view: ScoreViewState): string | null {
    const sessions = ctx.data.scoresByScope.session
    if (view.selectedSessionId && view.selectedSessionId in sessions) return view.selectedSessionId
    return ScorePage.sessionOrder(ctx)[0] ?? null
  }

  private static pickedWeek(ctx: PageContext, view: ScoreViewState): string | null {
    const weeks = ctx.data.scoresByScope.week
    if (view.selectedWeekKey && view.selectedWeekKey in weeks) return view.selectedWeekKey
    return ScorePage.weekOrder(ctx)[0] ?? null
  }

  private static buildPicker(ctx: PageContext, view: ScoreViewState): HTMLElement | null {
    if (view.scope === 'session') {
      const order = ScorePage.sessionOrder(ctx)
      if (order.length === 0) return null
      const current = ScorePage.pickedSession(ctx, view)
      const picker = Dom.el('select', { class: 'tm-score-mode-select', 'aria-label': 'Session', 'data-control': 'session-pick' })
      const names = SessionName.of(order, ctx.data.sessionNames)
      for (const id of order) {
        const attrs: Record<string, string> = { value: id }
        if (id === current) attrs.selected = 'selected'
        picker.appendChild(Dom.el('option', attrs, names.get(id)!))
      }
      picker.addEventListener('change', () => {
        view.selectedSessionId = (picker as HTMLSelectElement).value
        ctx.rerender()
      })
      return Dom.el('div', { class: 'tm-score-mode-wrap' }, picker)
    }
    if (view.scope === 'week') {
      const order = ScorePage.weekOrder(ctx)
      if (order.length === 0) return null
      const current = ScorePage.pickedWeek(ctx, view)
      const picker = Dom.el('select', { class: 'tm-score-mode-select', 'aria-label': 'Week', 'data-control': 'week-pick' })
      for (const key of order) {
        const attrs: Record<string, string> = { value: key }
        if (key === current) attrs.selected = 'selected'
        picker.appendChild(Dom.el('option', attrs, key))
      }
      picker.addEventListener('change', () => {
        view.selectedWeekKey = (picker as HTMLSelectElement).value
        ctx.rerender()
      })
      return Dom.el('div', { class: 'tm-score-mode-wrap' }, picker)
    }
    return null
  }

  private static buildEmpty(ctx: PageContext, score: ScoreResult | null): HTMLElement {
    if (ctx.data.health?.dbUnreadable) return EmptyState.render({ title: OverviewWords.NOT_READ, body: OverviewWords.PROBLEMS_NOT_READ })
    const finished = score ? score.counts.finishedTotal : (ctx.data.scopeTasks ?? null)
    const needed = score ? score.counts.neededTotal : null
    return EmptyState.render({
      title: W.emptyTitle,
      body: W.emptyBody(needed, finished),
    })
  }
}
