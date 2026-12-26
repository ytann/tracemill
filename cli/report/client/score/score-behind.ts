import { TaskTags } from '../../../../hooks/process/analysis/task-tags'
import type { ProcessEvent } from '../../../../hooks/process/event'
import { FailureEcho } from '../../../../hooks/process/failure-echo'
import { RepeatedSteps } from '../../../score/repeated-steps'
import type { AxisId } from '../../../score/axis-id'
import type { AxisScore } from '../../../score/score-result'
import { SessionCopies } from '../../../tokens/session-copies'
import type { FailureModeSummary, ReportData } from '../../report-data'
import { SCORE_PAGE_WORDS as W } from '../words/score-words'

export interface BehindPiece {
  text: string
  hint?: string
  /** the text opens with a command, which keeps its own spelling at the start of a sentence */
  command?: true
}

export interface Behind {
  title: string
  detail: BehindPiece[]
  /** how much of it is in a mistake that repeats */
  repeat?: { n: number; of: number; unit: 'steps' | 'tasks' }
}

/** What the logs hold behind one part's drop, for the events of the scope on screen. */
export class ScoreBehind {
  private static readonly FOCUS_MODES = ['loop', 'rework']
  /** kinds named one by one before the rest are summed */
  private static readonly NAMED = 2

  /** every mistake a call falls under, by id order, so the counts never depend on the order of the list */
  private readonly modesOfStep = new Map<string, FailureModeSummary[]>()
  private readonly calls: ProcessEvent[]
  private readonly events: ProcessEvent[]

  constructor(private readonly data: ReportData, events: ProcessEvent[]) {
    // as the score counts: a resumed session's copy of an older one once
    this.events = SessionCopies.drop(events)
    for (const mode of [...data.failureModes].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      for (const id of new Set((mode.stepIds ?? []).map(FailureEcho.callId))) {
        const list = this.modesOfStep.get(id)
        if (list) list.push(mode)
        else this.modesOfStep.set(id, [mode])
      }
    }
    this.calls = this.events.filter((e) => e.event_type === 'tool_call').sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1))
  }

  /** seen in 3 or more sessions, with a fix you can try now */
  static repeats(mode: FailureModeSummary): boolean {
    return mode.sessions >= 3 && mode.fixOptions.some((f) => !f.planned)
  }

  of(axis: AxisId, source: AxisScore): Behind | null {
    if (axis === 'focus') return this.focus()
    if (axis === 'reliability') return this.reliability()
    if (axis === 'success') return this.success(source)
    if (axis === 'autonomy') return this.autonomy()
    if (axis === 'quality') return this.quality()
    return null
  }

  private modes(e: ProcessEvent): FailureModeSummary[] {
    return this.modesOfStep.get(e.id) ?? []
  }

  /** how many of the steps fall under each mistake, the biggest first; a step under two mistakes counts under both, as on Mistakes */
  private perMode(steps: ProcessEvent[], of: (e: ProcessEvent) => FailureModeSummary[]): Array<{ mode: FailureModeSummary; steps: ProcessEvent[] }> {
    const pairs = steps.flatMap((step) => of(step).map((mode) => ({ mode, step })))
    return ScoreBehind.group(pairs, (p) => p.mode.id).map(([, list]) => ({ mode: list[0]!.mode, steps: list.map((p) => p.step) }))
  }

  private focus(): Behind | null {
    const unfocused = (e: ProcessEvent): FailureModeSummary[] => this.modes(e).filter((m) => ScoreBehind.FOCUS_MODES.includes(m.id))
    const flagged = this.events.filter((e) => unfocused(e).length > 0)
    if (flagged.length === 0) return null
    return {
      title: W.focusTitle(flagged.length, ScoreBehind.sessions(flagged), ScoreBehind.sessions(this.events)),
      detail: this.perMode(flagged, unfocused).map(({ mode, steps }) => ({ text: W.modeCount(mode, steps.length) })),
      repeat: { n: flagged.filter((e) => unfocused(e).some(ScoreBehind.repeats)).length, of: flagged.length, unit: 'steps' },
    }
  }

  private reliability(): Behind | null {
    const tracker = new RepeatedSteps()
    const byTask = ScoreBehind.group(this.calls, TaskTags.key)
    const bad: Array<{ event: ProcessEvent; failed: boolean }> = []
    for (const [task, list] of byTask) {
      for (const e of [...list].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1))) {
        const failed = e.outcome.status === 'fail'
        const repeated = tracker.next(task, RepeatedSteps.key(e.raw_tool, e.call_hash), failed)
        if (failed || repeated) bad.push({ event: e, failed })
      }
    }
    if (bad.length === 0) return null
    // a step under two mistakes counts under both, as on Mistakes; one under none is named by what ran
    const groups: Array<{ piece: BehindPiece; steps: ProcessEvent[] }> = [
      ...this.perMode(bad.map((b) => b.event), (e) => this.modes(e)).map(({ mode, steps }) => ({
        piece: { text: W.modeCount(mode, steps.length), ...(steps.some((e) => this.modes(e).length > 1) ? { hint: W.twoMistakesHint } : {}) }, steps,
      })),
      ...ScoreBehind.group(bad.filter((b) => this.modes(b.event).length === 0), (b) => `${b.failed ? 'failed' : 'repeated'} ${b.event.command_head || b.event.raw_tool}`)
        .map(([, list]) => {
          const { event, failed } = list[0]!
          return { piece: { text: W.unflagged(event.command_head || event.raw_tool, failed, list.length), hint: W.unflaggedHint(failed), command: true as const }, steps: list.map((b) => b.event) }
        }),
    ].sort((a, b) => b.steps.length - a.steps.length)
    const named = groups.slice(0, ScoreBehind.NAMED)
    const detail = named.map((g) => g.piece)
    const said = new Set(named.flatMap((g) => g.steps))
    const rest = bad.filter((b) => !said.has(b.event)).length
    if (rest > 0) detail.push({ text: W.other(rest) })
    const repeating = bad.filter((b) => this.modes(b.event).some(ScoreBehind.repeats)).length
    return {
      title: W.reliabilityTitle(bad.length, ScoreBehind.sessions(bad.map((b) => b.event))),
      detail,
      repeat: { n: repeating, of: bad.length, unit: 'steps' },
    }
  }

  private success(source: AxisScore): Behind | null {
    const unsuccessful = this.data.scoreExtras?.unsuccessful
    if (unsuccessful === undefined) {
      // an older report file: the scorer's own share still says how many
      const n = source.raw === null ? 0 : Math.round((1 - source.raw) * source.n)
      return n > 0 ? { title: W.successCountOnly(n, source.n), detail: [] } : null
    }
    const byTask = ScoreBehind.group(this.events, TaskTags.key)
    const tasks = new Map(byTask)
    const failed = unsuccessful.flatMap((key) => {
      const list = tasks.get(key)
      return list ? [list] : []
    })
    if (failed.length === 0) return null
    const modes = failed.map((list) => list.flatMap((e) => this.modes(e)))
    const repeating = modes.filter((m) => m.some(ScoreBehind.repeats)).length
    const unflagged = modes.filter((m) => m.length === 0).length
    const other = failed.length - repeating - unflagged
    return {
      title: W.successTitle(failed.length, ScoreBehind.sessions(failed.map((list) => list[0]!))),
      detail: [
        ...(repeating > 0 ? [{ text: W.hadRepeating(repeating) }] : []),
        ...(other > 0 ? [{ text: W.hadOther(other) }] : []),
        ...(unflagged > 0 ? [{ text: W.hadNone(unflagged), hint: W.unflaggedTaskHint }] : []),
      ],
      repeat: { n: repeating, of: failed.length, unit: 'tasks' },
    }
  }

  private autonomy(): Behind | null {
    const corrections = this.events.filter((e) => e.event_type === 'user_prompt' && e.prompt_tag === 'correction')
    const permissions = this.events.filter((e) => (e.permission?.answer ?? '') !== '')
    const questions = this.events.filter((e) => e.event_type === 'decision')
    const stepIns = [...corrections, ...permissions, ...questions]
    if (stepIns.length === 0) return null
    return {
      title: W.autonomyTitle(stepIns.length, ScoreBehind.sessions(stepIns)),
      detail: [{ text: W.stepIns(corrections.length, permissions.length, questions.length) }],
    }
  }

  private quality(): Behind | null {
    const corrected = this.events.filter((e) => e.event_type === 'user_prompt' && e.prompt_tag === 'correction')
    const reverts = this.calls.filter((e) => e.raw_tool === 'Bash' && e.command_head === 'git' && (e.command_sub === 'revert' || e.command_sub === 'restore'))
    if (corrected.length + reverts.length === 0) return null
    return {
      title: W.qualityTitle(new Set(corrected.map(TaskTags.key)).size, new Set(reverts.map(TaskTags.key)).size),
      detail: [],
    }
  }

  private static sessions(events: ProcessEvent[]): number {
    return new Set(events.map((e) => e.session_id)).size
  }

  /** by key, the biggest group first */
  private static group<T>(items: T[], key: (item: T) => string): Array<[string, T[]]> {
    const out = new Map<string, T[]>()
    for (const item of items) {
      const k = key(item)
      const list = out.get(k)
      if (list) list.push(item)
      else out.set(k, [item])
    }
    return [...out].sort((a, b) => b[1].length - a[1].length)
  }
}
