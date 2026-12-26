import { TraceBuilder } from '../../../hooks/process/analysis/trace-builder'
import { MistakeMiner, type MistakePattern } from '../../mining/mistake-miner'
import type { FilmScene } from '../film-story'
import { FailedSteps } from './failed-steps'
import { MistakeNames } from './mistake-names'
import { PercentParts } from './percent-parts'
import { FEWEST_DOTS, type StoryDraft, type StoryInput } from './story-draft'
import { StoryLog } from './story-log'
import { StoryWords } from './story-words'
import { WorkClock } from './work-clock'

const COLUMNS = 3
/** the mistakes one name stands for */
interface Named { name: string; kind: MistakePattern['kind']; times: number; signatures: string[] }
const KINDS = [
  { kind: 'failed', label: 'Failed', tone: 'bad' },
  { kind: 'tool_error', label: 'Tool error', tone: 'neutral' },
  { kind: 'blocked', label: 'Blocked by a check', tone: 'accent' },
  { kind: 'denied', label: 'Permission denied', tone: 'neutral' },
] as const

/** The story of the mistakes that came back: what repeats and what it took, how many there are, how they ended, and all the steps around them. */
export class MistakeStory {
  static make(i: StoryInput): StoryDraft {
    const traces = TraceBuilder.build(i.events, 'task')
    const found = MistakeStory.named(MistakeMiner.mine(traces))
    if (found.length === 0) return { story: null, reason: `No mistake came back in more than one task in ${i.caseName}.` }
    const times = found.reduce((s, m) => s + m.times, 0)
    if (times < FEWEST_DOTS) return { story: null, reason: `Too little to tell in ${i.caseName}: ${StoryWords.count(found.length, 'repeated mistake')}, ${times} times in all.` }
    const kinds = MistakeStory.kinds(found, times)
    const byKind = MistakeMiner.steps(traces)
    const ids = new Set(found.flatMap((m) => m.signatures.flatMap((sig) => byKind.get(sig) ?? [])))
    const tasks = StoryLog.tasks(i.events)
    const covers = [
      `${StoryWords.period(i.events)}, ${StoryWords.count(tasks, 'task')} in ${i.caseName}.`,
      'A mistake counts when the same step went wrong in 2 or more tasks; one-time mistakes are left out. Steps of one tool that went wrong in the same way have one name here.',
      'Time and tokens of the failed steps alone: what it took to repair them is not in it.',
      ...PercentParts.note(kinds.left),
      'Not measured: what caused them, and money.',
    ].join(' ')
    const scenes = [MistakeStory.top(found, times, FailedSteps.cost(i.events, ids)), MistakeStory.count(found), kinds.scene, MistakeStory.field(i, ids, times)].filter((s): s is FilmScene => s !== null)
    return { story: { v: 1, title: `Repeated mistakes in ${i.caseName}`, source: i.source, covers, period: StoryWords.span(i.events, tasks), scenes } }
  }

  /** two steps that read the same on the film are one mistake in every scene; most frequent first */
  private static named(found: MistakePattern[]): Named[] {
    const out = new Map<string, Named>()
    for (const m of found) {
      const name = MistakeNames.of(m)
      const key = `${m.kind}|${name}`
      const have = out.get(key) ?? { name, kind: m.kind, times: 0, signatures: [] }
      out.set(key, have)
      have.times += m.occurrences
      have.signatures.push(m.signature)
    }
    return [...out.values()].sort((a, b) => b.times - a.times)
  }

  private static count(found: Named[]): FilmScene {
    const sizes = found.map((m) => m.times)
    return {
      kind: 'count', heading: 'Mistakes that came back', unit: StoryWords.circles('mistake', 'time', sizes), total: found.length, sizes,
      figure: { value: String(found.length), sub: found.length === 1 ? 'mistake in 2 or more tasks' : 'mistakes, each in 2 or more tasks' },
    }
  }

  /** what repeats, and what the failed steps took; in how often they failed when neither was measured */
  private static top(found: Named[], times: number, cost: { ms: number; tokens: number }): FilmScene {
    const minutes = WorkClock.minutes(cost.ms)
    const figure = minutes >= 1 ? { value: StoryWords.minutes(minutes), sub: 'went into the failed steps alone' }
      : cost.tokens > 0 ? { value: StoryWords.size(cost.tokens), sub: 'tokens the model wrote for the failed steps alone' }
        : { value: String(times), sub: 'times a step failed that had failed before' }
    return { kind: 'columns', heading: 'What kept going wrong', noun: 'times', figure, columns: found.slice(0, COLUMNS).map((m) => ({ label: m.name, amount: { low: m.times }, text: `${m.times} times`, tone: 'bad' })) }
  }

  private static kinds(found: Named[], times: number): { scene: FilmScene | null; left: string[] } {
    const amounts = KINDS.map((k) => ({ label: k.label, tone: k.tone, amount: found.filter((m) => m.kind === k.kind).reduce((s, m) => s + m.times, 0) }))
    const { parts, left } = PercentParts.of(amounts)
    if (parts.length < 2) return { scene: null, left: [] }
    return { left, scene: { kind: 'split', heading: 'How the steps ended', unit: '1 dot = 1% of the times', parts, figure: { value: String(times), sub: 'times a repeated mistake happened' } } }
  }

  /** a mistake the log holds without its call counts as a step too, so the part lies inside the whole */
  private static field(i: StoryInput, ids: Set<string>, times: number): FilmScene | null {
    const steps = new Set(i.events.filter((e) => e.event_type === 'tool_call').map((e) => e.id))
    for (const id of ids) steps.add(id)
    if (steps.size <= times) return null
    return { kind: 'field', heading: 'Mistakes inside all steps', part: { low: times }, whole: steps.size, noun: 'steps', figure: { value: StoryWords.share(times, steps.size), sub: `of ${StoryWords.count(steps.size, 'step')}` } }
  }
}
