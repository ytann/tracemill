import type { TokenEfficiency, WasteReason } from '../../tokens/token-efficiency'
import type { FilmScene } from '../film-story'
import { PercentParts } from './percent-parts'
import type { StoryDraft, StoryInput, UnnamedGoal } from './story-draft'
import { StoryWords } from './story-words'

const COLUMNS = 3
/** fewer tasks than this with tokens recorded tell nothing about a project */
const FEWEST_TASKS = 3
/** a longer one is drawn too small to read */
const NAME_MAX = 22
const TRACED = 'Traced to a result'
const NONE = 'No trace to a result'
const UNSURE = 'no trace is not waste: the log does not say'
const REASONS: Record<WasteReason, string> = {
  failed: 'Steps that failed', repeated: 'Same thing again', redone: 'Written, then redone', corrected: 'Ended by a correction', dropped: 'Started, then dropped',
}

/** The story of what the model wrote: how much is traced to a proven result, how much has no proof, what is known to be waste, and the goals with proof. */
export class TokenStory {
  static make(i: StoryInput, t: TokenEfficiency): StoryDraft {
    const { tally } = t.project
    const wasted = Object.values(tally.wasted).reduce((s, n) => s + n, 0)
    const counted = tally.reached + wasted + tally.unproven
    if (counted === 0) return { story: null, reason: `Token efficiency is not measured in ${i.caseName}: the log has no output tokens to count.` }
    if (t.tasks.measured < FEWEST_TASKS) return { story: null, reason: `Too little to tell in ${i.caseName}: output tokens were recorded in ${StoryWords.count(t.tasks.measured, 'task')}.` }
    const { parts, left } = PercentParts.of([
      { label: TRACED, amount: tally.reached, tone: 'good' },
      { label: NONE, amount: tally.unproven, tone: 'neutral' },
      { label: 'Known waste', amount: wasted, tone: 'bad' },
    ])
    // the figure and the shares above the labels are one number
    const share = (label: string, amount: number): string => {
      const part = parts.find((p) => p.label === label)
      return part === undefined ? (amount === 0 ? '0%' : 'under 1%') : `${part.percent}%`
    }
    const goals = TokenStory.goals(t)
    const some = t.tasks.measured < t.tasks.total ? `, ${t.tasks.measured} of ${t.tasks.total} tasks had tokens recorded` : ''
    // it stands with the waste; without a waste scene it stands here
    const unsure = wasted === 0 && tally.unproven > 0 ? ` · ${UNSURE}` : ''
    const scenes: (FilmScene | null)[] = [
      {
        kind: 'split', heading: 'What the output led to', unit: `1 dot = 1% of the output tokens${some}${unsure}`, parts,
        figure: { value: share(TRACED, tally.reached), sub: `of ${StoryWords.size(counted)} output tokens traced to a commit, passing tests or your approval` },
      },
      goals.scene,
      // no field scene: its sea is drawn as fine work, and most of this output has no proof
      TokenStory.waste(tally.wasted, {
        value: share('Known waste', wasted), sub: 'known waste. No trace is not waste: the log does not say',
      }),
    ]
    return {
      unnamed: goals.unnamed,
      story: {
        v: 1, title: `Tokens that counted in ${i.caseName}`, source: i.source, covers: TokenStory.covers(i, t, left), period: StoryWords.span(i.events, t.tasks.total),
        logText: goals.unnamed.map((g) => g.words), scenes: scenes.filter((s): s is FilmScene => s !== null),
      },
    }
  }

  private static waste(wasted: Record<WasteReason, number>, figure: { value: string; sub: string }): FilmScene | null {
    const top = (Object.entries(wasted) as [WasteReason, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, COLUMNS)
    if (top.length === 0) return null
    return { kind: 'columns', heading: 'Where the known waste was', noun: 'output tokens', figure, columns: top.map(([reason, n]) => ({ label: REASONS[reason], amount: { low: n }, text: StoryWords.size(n), tone: 'bad' })) }
  }

  /** height and number are the same amount. The first words of a prompt mean nothing to someone else, and are private: such a goal gets a number. */
  private static goals(t: TokenEfficiency): { scene: FilmScene | null; unnamed: UnnamedGoal[] } {
    const top = t.goals.filter((g) => g.tally.reached > 0).sort((a, b) => b.tally.reached - a.tally.reached).slice(0, COLUMNS)
    if (top.length < 2) return { scene: null, unnamed: [] }
    const label = (k: number): string => (top[k]!.from === 'outcome' ? `Goal ${k + 1}` : StoryWords.caption(top[k]!.name, NAME_MAX))
    const columns = top.map((g, k) => ({ label: label(k), amount: { low: g.tally.reached }, text: StoryWords.size(g.tally.reached), tone: 'good' as const }))
    return {
      unnamed: top.flatMap((g, k) => (g.from === 'outcome' ? [{ label: label(k), words: StoryWords.caption(g.name) }] : [])),
      scene: { kind: 'columns', heading: 'Goals with proven output', noun: 'output tokens', columns },
    }
  }

  private static covers(i: StoryInput, t: TokenEfficiency, left: string[]): string {
    const aside = t.project.tally.aside
    return [
      `${StoryWords.period(i.events)}, ${StoryWords.count(t.tasks.total, 'task')} in ${i.caseName}, ${t.tasks.measured} with output tokens recorded.`,
      'Only what the model wrote is counted, not the context it read again.',
      'Traced: the log links the output to a commit, passing tests or your approval that stood. No trace is not waste: the log does not say.',
      ...(aside > 0 ? [`${StoryWords.size(aside)} tokens on other topics are left out.`] : []),
      ...PercentParts.note(left),
      'Not measured: money.',
    ].join(' ')
  }
}
