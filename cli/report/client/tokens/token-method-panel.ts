import type { ProofKind } from '../../../tokens/token-efficiency'
import { Dom } from '../../../viewer/client/dom'
import { CliCommand } from '../cli-command'
import { JudgeCommandLine } from '../judge/judge-command-line'
import { TOKEN_WORDS as W } from '../words/token-efficiency-words'
import { WASTE_REASONS, type BandUse } from './band-use'
import { ShellWord } from './shell-word'

const PROOFS: ProofKind[] = ['mark', 'commit', 'tests', 'approval']

/** "How this is worked out": how tokens are sorted, what counts as a proof and what the log cannot show. */
export class TokenMethodPanel {
  static body(caseName: string): HTMLElement {
    const M = W.method
    const say = (text: string): HTMLElement => Dom.el('p', {}, text)
    const rows = (pairs: [string, string][]): HTMLElement => Dom.el('dl', { class: 'tm-te-terms' },
      ...pairs.flatMap(([term, text]) => [Dom.el('dt', {}, term), Dom.el('dd', {}, text)]))
    const use = (u: BandUse): [string, string] => [W.label(u), W.meaning(u)]
    return Dom.el('div', { class: 'tm-te-panel' },
      Dom.el('h3', {}, M.sorting), say(M.sortingIntro),
      rows([[M.asideTerm, M.aside], ...WASTE_REASONS.map(use), use('reached'), use('unproven')]),
      say(M.range),
      Dom.el('h3', {}, M.proofs), rows(PROOFS.map((p): [string, string] => [W.proof(p), W.proofHint(p)])),
      Dom.el('h3', {}, M.unseen), ...M.unseenLines.map(say),
      Dom.el('h3', {}, M.command), JudgeCommandLine.render(CliCommand.of(`tokens ${caseName.trim() ? ShellWord.of(caseName.trim()) : '<project>'}`)))
  }
}
