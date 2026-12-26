import type { GoalTokens, TokenEfficiency } from '../../../tokens/token-efficiency'
import { Dom } from '../../../viewer/client/dom'
import type { PageContext } from '../page-registry'
import { HintTip } from '../ui/hint-tip'
import { SidePanel } from '../ui/side-panel'
import { TOKEN_WORDS as W } from '../words/token-efficiency-words'
import { TokenGoalPanel } from './token-goal-panel'
import { TokenRest } from './token-rest'
import { TokenShares } from './token-shares'

type Head = keyof typeof W.table.heads
const HEADS: Head[] = ['name', 'proof', 'bar', 'share', 'output', 'waste']

/** "By feature": one line for each goal, the largest first, and one for the work in none. Four, then all on request. */
export class TokenGoalsTable {
  static readonly FIRST = 4
  /** a page this long is a list for the terminal, not for reading */
  static readonly MOST = 200

  static render(data: TokenEfficiency, ctx: Pick<PageContext, 'data' | 'events'>): HTMLElement {
    const goals = data.goals.filter((g) => TokenShares.of(g).counted > 0)
    const root = Dom.el('section', { class: 'tm-te-goals' }, Dom.el('h3', { class: 'tm-h2' }, W.table.title))
    const rest = TokenRest.of(data)
    const last = rest !== null && TokenShares.of(rest).counted > 0 ? TokenGoalsTable.row(rest, 'goal-rest', true, ctx) : null
    if (goals.length === 0) root.appendChild(Dom.el('p', { class: 'tm-te-note' }, W.table.none))
    if (goals.length === 0 && last === null) return root

    const body = Dom.el('tbody', {})
    root.appendChild(Dom.el('table', { class: 'tm-te-table' },
      Dom.el('thead', {}, Dom.el('tr', {}, ...HEADS.map((key) => Dom.el('th', { scope: 'col', class: `c-${key}` }, TokenGoalsTable.term(...W.table.heads[key]))))),
      body))
    // all are made now: a link to a panel must find its button, also of a row that is not shown
    const rows = goals.slice(0, TokenGoalsTable.MOST).map((g) => TokenGoalsTable.row(g, `goal-${g.key ?? g.id}`, false, ctx))
    const draw = (all: boolean): void => {
      Dom.clear(body)
      for (const row of all ? rows : rows.slice(0, TokenGoalsTable.FIRST)) body.appendChild(row)
      if (last) body.appendChild(last)
    }
    draw(false)
    if (goals.length > TokenGoalsTable.FIRST) {
      const button = Dom.el('button', { type: 'button', class: 'tm-panel-more', 'aria-expanded': 'false', 'data-control': 'token-goals-all' }, W.table.showAll(goals.length))
      const cut = Dom.el('span', { class: 'tm-te-note', hidden: '' }, W.table.notListed(goals.length - TokenGoalsTable.MOST))
      let all = false
      button.addEventListener('click', () => {
        all = !all
        draw(all)
        button.setAttribute('aria-expanded', String(all))
        button.textContent = all ? W.table.showFewer : W.table.showAll(goals.length)
        if (all && goals.length > TokenGoalsTable.MOST) cut.removeAttribute('hidden')
        else cut.setAttribute('hidden', '')
      })
      root.appendChild(Dom.el('p', { class: 'tm-te-more' }, button, cut))
    }
    return root
  }

  private static row(goal: GoalTokens, id: string, rest: boolean, ctx: Pick<PageContext, 'data' | 'events'>): HTMLElement {
    const shares = TokenShares.of(goal)
    const worst = shares.wasted[0]
    const pct = (share: number): string => `${(share * 100).toFixed(2)}%`
    const bar = Dom.el('div', { class: 'tm-te-bar', 'aria-hidden': 'true' },
      ...[shares.reached, shares.unproven].filter((s) => s.tokens > 0).map((s) => Dom.el('span', { class: s.use, style: `width: ${pct(s.share)}` })))
    const share = goal.proof === null && shares.reached.tokens === 0 && shares.unproven.tokens > 0 ? W.table.upTo(shares.high) : W.range(shares.low, shares.high)
    const name = SidePanel.trigger(id, rest ? W.table.rest : goal.name, () => ({ title: TokenGoalPanel.title(goal, rest), body: TokenGoalPanel.body(goal, rest, ctx) }))
    name.setAttribute('class', rest ? 'tm-te-name rest' : 'tm-te-name')
    name.setAttribute('title', rest ? W.table.restHint : goal.name)
    const dates = W.dates(goal.since, goal.until)
    // the name is the button; a click anywhere else on the row, but not on a term with a hint, does the same
    const row = Dom.el('tr', { class: 'tm-te-row' },
      Dom.el('th', { scope: 'row', class: 'c-name' }, Dom.el('div', { class: 'tm-te-namecell' }, name, ...(dates ? [Dom.el('span', { class: 'tm-te-date' }, dates)] : []))),
      Dom.el('td', { class: 'c-proof' }, TokenGoalsTable.term(W.proof(goal.proof), W.proofHint(goal.proof))),
      Dom.el('td', { class: 'c-bar' }, bar),
      Dom.el('td', { class: 'c-share' }, share),
      Dom.el('td', { class: 'c-output' }, W.amount(shares.counted)),
      Dom.el('td', { class: worst ? 'c-waste' : 'c-waste none' }, worst ? `${worst.text} ${W.label(worst.use)}` : W.table.noWaste))
    for (const cell of Array.from(row.children).slice(2)) cell.addEventListener('click', () => { name.click() })
    return row
  }

  private static term(text: string, hint: string): HTMLElement {
    return HintTip.attach(Dom.el('span', { class: 'tm-hinted' }, text), hint)
  }
}
