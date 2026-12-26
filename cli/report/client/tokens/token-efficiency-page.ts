import type { TokenEfficiency } from '../../../tokens/token-efficiency'
import { Dom } from '../../../viewer/client/dom'
import { CliCommand } from '../cli-command'
import { JudgeCommandLine } from '../judge/judge-command-line'
import type { PageContext } from '../page-registry'
import { AnswerHeader } from '../ui/answer-header'
import { EmptyState } from '../ui/empty-state'
import { SidePanel } from '../ui/side-panel'
import { WholeProject } from '../whole-project'
import { TOKEN_WORDS as W } from '../words/token-efficiency-words'
import { TokenAsidePanel } from './token-aside-panel'
import { TokenGoalsTable } from './token-goals-table'
import { TokenMethodPanel } from './token-method-panel'
import { TokenShares } from './token-shares'
import { TokenStream } from './token-stream'
import { TokenUsePanel } from './token-use-panel'

/** a range wider than this says little, as in the `tokens` command */
const WIDE = 0.6

/** Score › Token efficiency: what share of the model's output reached a result that stood. Route `#score/tokens`. */
export class TokenEfficiencyPage {
  /** the stream draws itself in once, not on every redraw */
  private static readonly drawn = new WeakSet<object>()

  static render(host: HTMLElement, ctx: PageContext): void {
    const data = ctx.data.tokenEfficiency
    const root = Dom.el('section', { class: 'tm-te' })
    host.appendChild(root)
    const shares = data ? TokenShares.of(data.project) : null
    const measured = data !== undefined && data.tasks.measured > 0 && shares !== null && shares.counted > 0
    const notes = measured ? [
      data.tasks.measured < data.tasks.total ? W.partly(data.tasks.measured, data.tasks.total) : '',
      WholeProject.note(ctx) ?? '',
    ].filter(Boolean).join(' ') : ''
    root.appendChild(Dom.el('div', { class: 'tm-page-top' },
      measured
        ? AnswerHeader.render({ question: W.question, headline: [Dom.el('span', { class: 'tm-wrap' }, TokenEfficiencyPage.headline(data, shares))], sub: notes || undefined })
        : Dom.el('p', { class: 'tm-answer-q' }, W.question),
      SidePanel.trigger('method', W.method.link, () => ({ title: W.method.title, body: TokenMethodPanel.body(ctx.data.caseName) }))))

    if (!measured) {
      root.appendChild(EmptyState.render({ title: W.empty.title, body: TokenEfficiencyPage.why(data) }))
      if (data?.aside.length) root.appendChild(TokenEfficiencyPage.foot(data, ctx))
      return
    }
    if (data.proofs && shares.most - shares.least > WIDE) root.appendChild(TokenEfficiencyPage.wide(data.proofs, ctx.data.caseName))
    root.appendChild(TokenStream.render({
      shares,
      leftOut: data.aside.length === 0 ? null : data.aside.every((a) => a.by === 'rule') ? W.stream.asideLeftOut : W.stream.someLeftOut,
      animate: !TokenEfficiencyPage.drawn.has(ctx.state),
      panel: (share) => ({ title: W.usePanel.title(share.use, share.text), body: TokenUsePanel.body(data, share, ctx) }),
    }))
    TokenEfficiencyPage.drawn.add(ctx.state)
    root.appendChild(TokenGoalsTable.render(data, ctx))
    root.appendChild(TokenEfficiencyPage.foot(data, ctx))
  }

  private static headline(data: TokenEfficiency, shares: TokenShares): string {
    const proven = shares.reached.tokens > 0 || data.project.proof !== null || data.goals.some((g) => g.proof !== null)
    if (shares.reached.tokens === 0 && shares.unproven.tokens === 0) return W.noneReached
    return proven ? W.headline(shares.low, shares.high) : W.noProof(shares.high)
  }

  /** why there is no figure */
  private static why(data: TokenEfficiency | undefined): string {
    if (data === undefined) return W.empty.old
    if (data.tasks.measured === 0) return W.empty.noTokens(data.tasks.total)
    return data.aside.length > 0 ? W.empty.allAside : W.empty.nothingCounted
  }

  /** why the range is wide, and the command that may narrow it */
  private static wide(proofs: NonNullable<TokenEfficiency['proofs']>, caseName: string): HTMLElement {
    return Dom.el('div', { class: 'tm-te-wide' },
      Dom.el('p', {}, W.wide.why(proofs.commits, proofs.countedTestPasses, caseName.trim() || '<project>')),
      JudgeCommandLine.render(CliCommand.of('backfill <project folder> --out <new folder>')))
  }

  private static foot(data: TokenEfficiency, ctx: PageContext): HTMLElement {
    const sum = (by: 'user' | 'rule'): { tasks: number; tokens: number } => {
      const list = data.aside.filter((a) => a.by === by)
      return { tasks: list.length, tokens: list.reduce((n, a) => n + a.tokens, 0) }
    }
    return Dom.el('footer', { class: 'tm-te-foot' },
      SidePanel.trigger('aside', W.foot.aside(sum('rule'), sum('user')), () => ({ title: W.asidePanel.title, body: TokenAsidePanel.body(data.aside, ctx.data.caseName) })),
      Dom.el('span', { class: 'tm-te-note' }, W.foot.notInScore))
  }
}
