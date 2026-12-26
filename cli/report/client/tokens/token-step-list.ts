import type { ProcessEvent } from '../../../../hooks/process/event'
import { FailureEcho } from '../../../../hooks/process/failure-echo'
import type { GoalTokens } from '../../../tokens/token-efficiency'
import { Dom } from '../../../viewer/client/dom'
import type { PageContext } from '../page-registry'
import { ReportRouter } from '../report-router'
import { StepWords } from '../words/step-words'
import { TOKEN_WORDS as W } from '../words/token-efficiency-words'
import { WasteWhy } from './waste-why'

export type WorstStep = GoalTokens['worst'][number]
export type OpenUnit = NonNullable<GoalTokens['unproven']>[number]
type Ctx = Pick<PageContext, 'data' | 'events'>

/** The rows of steps in a panel: waste with its reason, and work that no trace ties to a result. Each list says how much of the whole it shows. */
export class TokenStepList {
  /** `all`: the tokens of everything the list is taken from */
  static waste(steps: WorstStep[], all: number, ctx: Ctx): HTMLElement[] {
    if (steps.length === 0) return [Dom.el('p', {}, W.usePanel.noList)]
    const { known, open } = TokenStepList.find(steps.map((s) => s.stepId), ctx)
    const why = new WasteWhy(ctx.data.events, new Set([...known.values()].map((e) => e.session_id)))
    return [
      TokenStepList.sum(steps, all),
      ...steps.map((s) => {
        const event = known.get(s.stepId)
        const cause = why.of(event, s.reason)
        const reason = Dom.el('p', { class: 'tm-te-why' }, cause.text, ...(cause.by ? [' ', TokenStepList.link(cause.by.stepId, cause.by.label)] : []))
        return Dom.el('div', { class: 'tm-te-step' },
          TokenStepList.line(TokenStepList.name(event), s.tokens), reason,
          ...(open.has(s.stepId) ? [TokenStepList.link(s.stepId, W.usePanel.seeStep)] : []))
      }),
    ]
  }

  static unproven(units: OpenUnit[], all: number, ctx: Ctx): HTMLElement[] {
    if (units.length === 0) return [Dom.el('p', {}, W.usePanel.noList)]
    const { open } = TokenStepList.find(units.map((u) => u.stepId), ctx)
    return [
      TokenStepList.sum(units, all),
      ...units.map((u) => TokenStepList.line(u.name.trim() || W.goalPanel.unnamed, u.tokens, open.has(u.stepId) ? u.stepId : undefined)),
    ]
  }

  /** a name, its tokens in full, and a link when there is a step to open */
  static line(name: string, tokens: number, stepId?: string): HTMLElement {
    const parts = [Dom.el('span', { class: 'tm-te-line-name', title: name }, name), Dom.el('span', { class: 'tm-te-line-n' }, W.exact(tokens))]
    return stepId === undefined
      ? Dom.el('div', { class: 'tm-te-line' }, ...parts)
      : Dom.el('a', { class: 'tm-te-line', href: ReportRouter.link('work', 'event', stepId) }, ...parts)
  }

  /** the way to the mistake that flagged the most of these steps; null when none did */
  static mistake(steps: WorstStep[], ctx: Ctx): HTMLElement | null {
    const ids = new Set(steps.map((s) => FailureEcho.callId(s.stepId)))
    const flagged = ctx.data.failureModes
      .map((mode) => ({ mode, n: new Set((mode.stepIds ?? []).map((id) => FailureEcho.callId(id)).filter((id) => ids.has(id))).size }))
      .filter((f) => f.n > 0).sort((a, b) => b.n - a.n)
    const mode = flagged[0]?.mode
    return mode ? Dom.el('a', { href: ReportRouter.link('problems', 'mistakes', mode.id) }, W.usePanel.causes(mode.name)) : null
  }

  private static sum(list: { tokens: number }[], all: number): HTMLElement {
    return Dom.el('p', { class: 'tm-te-sum' }, W.usePanel.shown(list.length, null, list.reduce((n, s) => n + s.tokens, 0), all))
  }

  private static link(stepId: string, label: string): HTMLElement {
    return Dom.el('a', { href: ReportRouter.link('work', 'event', stepId) }, label)
  }

  /** the steps the report holds, and those whose page opens: it finds only what the sessions and filters picked leave in */
  private static find(ids: string[], ctx: Ctx): { known: Map<string, ProcessEvent>; open: Set<string> } {
    const wanted = new Set(ids)
    return {
      known: new Map(ctx.data.events.filter((e) => wanted.has(e.id)).map((e) => [e.id, e])),
      open: new Set(ctx.events.filter((e) => wanted.has(e.id)).map((e) => e.id)),
    }
  }

  private static name(e: ProcessEvent | undefined): string {
    if (e === undefined) return W.usePanel.unknownStep
    return [StepWords.tool(e.raw_tool || e.event_type), e.command_head, e.command_sub, e.file_paths[0]?.split('/').pop()].filter(Boolean).join(' ')
  }
}
