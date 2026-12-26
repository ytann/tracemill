import type { TokenEfficiency } from '../../../tokens/token-efficiency'
import { Dom } from '../../../viewer/client/dom'
import { CliCommand } from '../cli-command'
import { JudgeCommandLine } from '../judge/judge-command-line'
import { TOKEN_WORDS as W } from '../words/token-efficiency-words'
import { ShellWord } from './shell-word'

type Aside = TokenEfficiency['aside']

/** The tasks left out, by the user and by the topic rule apart, each with the command that puts it back; then how to take one out. */
export class TokenAsidePanel {
  private static readonly MOST = 50

  static body(aside: Aside, caseName: string): HTMLElement {
    const A = W.asidePanel
    const name = caseName.trim() ? ShellWord.of(caseName.trim()) : '<project>'
    const by = (who: 'user' | 'rule'): Aside => aside.filter((a) => a.by === who).sort((a, b) => b.tokens - a.tokens)
    return Dom.el('div', { class: 'tm-te-panel' },
      Dom.el('p', {}, aside.length > 0 ? A.intro : A.none),
      ...TokenAsidePanel.group(A.byUser, null, by('user'), name),
      ...TokenAsidePanel.group(A.byRule, A.ruleHint, by('rule'), name),
      Dom.el('h3', {}, A.takeOut), Dom.el('p', {}, A.takeOutHow),
      JudgeCommandLine.render(CliCommand.of(`tokens ${name} --aside <task>`)))
  }

  private static group(title: string, hint: string | null, list: Aside, name: string): HTMLElement[] {
    if (list.length === 0) return []
    return [
      Dom.el('h3', {}, title), ...(hint === null ? [] : [Dom.el('p', {}, hint)]),
      ...list.slice(0, TokenAsidePanel.MOST).map((task) => Dom.el('div', { class: 'tm-te-aside' },
        Dom.el('p', { class: 'tm-te-aside-name' }, task.name.trim() || W.asidePanel.unnamed),
        Dom.el('p', {}, W.exact(task.tokens)),
        JudgeCommandLine.render(CliCommand.of(`tokens ${name} --keep ${ShellWord.of(task.taskId)}`)))),
      ...(list.length > TokenAsidePanel.MOST ? [Dom.el('p', {}, W.usePanel.more(list.length - TokenAsidePanel.MOST))] : []),
    ]
  }
}
