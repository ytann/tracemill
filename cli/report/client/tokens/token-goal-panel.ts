import { TaskTags } from '../../../../hooks/process/analysis/task-tags'
import type { ProcessEvent } from '../../../../hooks/process/event'
import { PromptReader } from '../../../tokens/prompt-reader'
import type { GoalTokens } from '../../../tokens/token-efficiency'
import { Dom } from '../../../viewer/client/dom'
import { CliCommand } from '../cli-command'
import { JudgeCommandLine } from '../judge/judge-command-line'
import type { PageContext } from '../page-registry'
import { ReportRouter } from '../report-router'
import { TOKEN_WORDS as W } from '../words/token-efficiency-words'
import { ShellWord } from './shell-word'
import { TokenShares } from './token-shares'
import { TokenStepList } from './token-step-list'

/** One feature: where its output went, its dates and tasks, what was waste and what no trace ties to a result. */
export class TokenGoalPanel {
  private static readonly TASKS = 8

  static title(goal: GoalTokens, rest: boolean): string {
    return rest ? `Work ${W.table.rest}` : goal.name
  }

  static body(goal: GoalTokens, rest: boolean, ctx: Pick<PageContext, 'data' | 'events'>): HTMLElement {
    const G = W.goalPanel
    const shares = TokenShares.of(goal)
    const wasted = shares.wasted.reduce((n, s) => n + s.tokens, 0)
    const body = Dom.el('div', { class: 'tm-te-panel' })
    const add = (...nodes: HTMLElement[]): void => { for (const n of nodes) body.appendChild(n) }
    const about = [W.dates(goal.since, goal.until), rest ? '' : `${G.from[goal.from]}, ${W.proofLine(goal.proof)}`].filter(Boolean).join(' · ')
    if (rest) add(Dom.el('p', {}, W.table.restHint))
    if (about) add(Dom.el('p', {}, about))

    add(Dom.el('h3', {}, G.split))
    for (const s of shares.shown) {
      add(Dom.el('div', { class: 'tm-te-line tm-te-split' },
        Dom.el('span', { class: 'tm-te-split-pct' }, s.text), Dom.el('span', {}, W.label(s.use)), Dom.el('span', { class: 'tm-te-line-n' }, W.exact(s.tokens))))
    }
    add(Dom.el('p', { class: 'tm-te-sum' }, `${W.range(shares.low, shares.high)} of ${W.exact(shares.counted)}. ${G.rounded}`))

    if (wasted > 0) add(Dom.el('h3', {}, W.usePanel.steps), ...TokenStepList.waste(goal.worst, wasted, ctx))
    if (shares.unproven.tokens > 0) {
      add(Dom.el('h3', {}, G.open), Dom.el('p', {}, W.usePanel.notWaste), ...TokenStepList.unproven(goal.unproven ?? [], shares.unproven.tokens, ctx))
    }
    add(...TokenGoalPanel.tasks(goal, ctx))
    if (!rest) {
      const name = ctx.data.caseName.trim() ? ShellWord.of(ctx.data.caseName.trim()) : '<project>'
      add(Dom.el('h3', {}, G.command), JudgeCommandLine.render(CliCommand.of(`tokens ${name} --goal ${ShellWord.of(goal.key ?? goal.name)}`)))
    }
    const mistake = TokenStepList.mistake(goal.worst, ctx)
    if (mistake) add(Dom.el('footer', {}, mistake))
    return body
  }

  private static tasks(goal: GoalTokens, ctx: Pick<PageContext, 'data' | 'events'>): HTMLElement[] {
    if (goal.taskIds.length === 0) return []
    const shown = goal.taskIds.slice(0, TokenGoalPanel.TASKS)
    const names = new Map<string, string>()
    const wanted = new Set(shown)
    for (const e of ctx.data.events) {
      const id = TaskTags.key(e)
      if (wanted.has(id) && !names.has(id) && PromptReader.isPerson(e) && e.intent.trim()) names.set(id, e.intent.replace(/\s+/g, ' ').trim())
    }
    const all = new Set(goal.taskIds)
    const firsts = new Map<string, ProcessEvent>()
    for (const e of ctx.events) if (all.has(TaskTags.key(e)) && !firsts.has(TaskTags.key(e))) firsts.set(TaskTags.key(e), e)
    return [
      Dom.el('h3', {}, W.goalPanel.tasks),
      Dom.el('p', { class: 'tm-te-sum' }, W.goalPanel.tasksShown(shown.length, goal.taskIds.length)),
      ...shown.map((id) => Dom.el('div', { class: 'tm-te-task' },
        Dom.el('span', { class: 'tm-te-task-name', title: names.get(id) ?? '' }, names.get(id) ?? W.goalPanel.unnamed),
        Dom.el('code', {}, TokenGoalPanel.short(id)))),
      ...(firsts.size > 0 ? [Dom.el('p', { class: 'tm-te-open' }, Dom.el('a', { href: ReportRouter.link('work', 'tasks', undefined, { ids: [...firsts.values()].map((e) => e.id).join(',') }) }, W.goalPanel.openTasks))] : []),
    ]
  }

  /** the id as the command writes and takes it */
  private static short(taskId: string): string {
    const [session = '', task = ''] = taskId.split('/')
    return `${session.slice(0, 8)}/${task}`
  }
}
