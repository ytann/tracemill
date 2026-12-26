import type { GoalTokens, TokenEfficiency } from '../../../tokens/token-efficiency'
import { Dom } from '../../../viewer/client/dom'
import type { PageContext } from '../page-registry'
import { TOKEN_WORDS as W } from '../words/token-efficiency-words'
import { isWaste, type BandUse } from './band-use'
import { TokenRest } from './token-rest'
import type { TokenShare } from './token-shares'
import { TokenStepList, type OpenUnit, type WorstStep } from './token-step-list'

/** One band's detail: what it means, its largest steps, and the features it sits in, which add up to the band. */
export class TokenUsePanel {
  private static readonly STEPS = 8
  private static readonly FEATURES = 5

  static body(data: TokenEfficiency, share: TokenShare, ctx: Pick<PageContext, 'data' | 'events'>): HTMLElement {
    const { use } = share
    const body = Dom.el('div', { class: 'tm-te-panel' }, Dom.el('p', {}, W.meaning(use)))
    const add = (...nodes: HTMLElement[]): void => { for (const n of nodes) body.appendChild(n) }
    if (use === 'unproven') {
      add(Dom.el('p', { class: 'tm-te-plain' }, W.usePanel.notWaste), Dom.el('p', {}, W.usePanel.settle),
        Dom.el('h3', {}, W.usePanel.units), ...TokenStepList.unproven(TokenUsePanel.units(data), share.tokens, ctx))
    }
    const steps = isWaste(use) ? TokenUsePanel.steps(data, use) : []
    if (isWaste(use)) add(Dom.el('h3', {}, W.usePanel.steps), ...TokenStepList.waste(steps, share.tokens, ctx))
    add(...TokenUsePanel.features(data, use, share.tokens))
    const mistake = TokenStepList.mistake(steps, ctx)
    if (mistake) add(Dom.el('footer', {}, mistake))
    return body
  }

  /** the largest by name, the smaller ones as one row, and the work in no feature */
  private static features(data: TokenEfficiency, use: BandUse, all: number): HTMLElement[] {
    const sorted = data.goals.map((g) => ({ name: g.name, tokens: TokenUsePanel.tokens(g, use) })).filter((g) => g.tokens > 0).sort((a, b) => b.tokens - a.tokens)
    const shown = sorted.slice(0, TokenUsePanel.FEATURES)
    const small = sorted.slice(TokenUsePanel.FEATURES)
    const sum = (list: { tokens: number }[]): number => list.reduce((n, g) => n + g.tokens, 0)
    const rest = TokenRest.of(data)
    const outside = rest ? TokenUsePanel.tokens(rest, use) : 0
    return [
      Dom.el('h3', {}, W.usePanel.features),
      ...(shown.length > 0 && small.length > 0 ? [Dom.el('p', { class: 'tm-te-sum' }, W.usePanel.shown(shown.length, sorted.length, sum(shown), all))] : []),
      ...shown.map((f) => TokenStepList.line(f.name, f.tokens)),
      ...(small.length > 0 ? [TokenStepList.line(W.usePanel.others(small.length), sum(small))] : []),
      ...(outside > 0 ? [TokenStepList.line(W.table.rest, outside)] : []),
    ]
  }

  /** the project keeps only its few largest, so each feature's own are read too; a step counts once */
  private static steps(data: TokenEfficiency, use: BandUse): WorstStep[] {
    return TokenUsePanel.largest(TokenUsePanel.everyGoal(data).flatMap((g) => g.worst.filter((s) => s.reason === use)))
  }

  private static units(data: TokenEfficiency): OpenUnit[] {
    return TokenUsePanel.largest(TokenUsePanel.everyGoal(data).flatMap((g) => g.unproven ?? []))
  }

  private static everyGoal(data: TokenEfficiency): GoalTokens[] {
    const rest = TokenRest.of(data)
    return [data.project, ...data.goals, ...(rest ? [rest] : [])]
  }

  private static largest<T extends { stepId: string; tokens: number }>(list: T[]): T[] {
    return Array.from(new Map(list.map((s) => [s.stepId, s])).values()).sort((a, b) => b.tokens - a.tokens).slice(0, TokenUsePanel.STEPS)
  }

  private static tokens(goal: GoalTokens, use: BandUse): number {
    return isWaste(use) ? goal.tally.wasted[use] : goal.tally[use]
  }
}
