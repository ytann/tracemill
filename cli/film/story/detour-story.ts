import type { FilmScene, FilmStory, PathRow, PathScene } from '../film-story'
import type { Tokens } from '../../../hooks/process/event'
import type { Detour } from './detour'
import { DetourFinder } from './detour-finder'
import { MinuteDots } from './minute-dots'
import { PercentParts } from './percent-parts'
import { FEWEST_DOTS, type StoryDraft, type StoryInput } from './story-draft'
import { StoryLog } from './story-log'
import { StoryWords } from './story-words'
import { WorkClock } from './work-clock'

const ROWS = 3

/** The story of work that went off and came back: the largest detours, how many there were, their time and tokens, and all the work around them. */
export class DetourStory {
  static make(i: StoryInput): StoryDraft {
    const detours = DetourFinder.find(i.events)
    if (detours.length === 0) return { story: null, reason: `No detours found in ${i.caseName}: no correction you typed followed a piece of work.` }
    const timed = detours.filter((d) => DetourStory.ms(d) > 0).sort((a, b) => DetourStory.ms(b) - DetourStory.ms(a))
    if (timed.length === 0) return { story: null, reason: `${StoryWords.count(detours.length, 'detour')} found in ${i.caseName}, but the log has no times for the work in them.` }
    const spent = WorkClock.minutes(DetourStory.sum(timed))
    if (spent < FEWEST_DOTS) return { story: null, reason: `Too little to tell in ${i.caseName}: ${StoryWords.count(timed.length, 'detour')}, ${spent < 1 ? 'under a minute' : StoryWords.count(spent, 'minute')} in all.` }
    const top = timed.slice(0, ROWS)
    const dots = MinuteDots.of(timed.map((d) => DetourStory.ms(d)))
    const rows = top.map((d, k) => DetourStory.row(d, dots[k]!, top))
    const tokens = DetourStory.tokens(detours)
    const scenes = [DetourStory.path(top[0]!, rows), DetourStory.count(detours, dots), DetourStory.time(timed), tokens.scene, DetourStory.field(timed, i)]
    const story: FilmStory = {
      v: 1,
      title: `Detours in ${i.caseName}`,
      source: i.source,
      covers: DetourStory.covers(i, detours, timed, rows, tokens.left),
      period: StoryWords.span(i.events, StoryLog.tasks(i.events)),
      logText: rows.flatMap((r) => (r.caption === undefined ? [] : [r.caption.slice(1, -1)])),
      scenes: scenes.filter((s): s is FilmScene => s !== null),
    }
    return { story }
  }

  private static row(d: Detour, minutes: number, shown: Detour[]): PathRow {
    const day = StoryWords.day(d.correctedAt)
    const same = shown.filter((o) => StoryWords.day(o.correctedAt) === day).length > 1
    const words = StoryWords.caption(d.words)
    return {
      label: same ? `${day}, ${StoryWords.time(d.correctedAt)}` : day,
      minutes,
      context: d.context,
      from: d.from,
      to: d.to,
      ...(words === '' ? {} : { caption: `“${words}”` }),
    }
  }

  private static path(first: Detour, rows: PathRow[]): PathScene {
    return {
      kind: 'path',
      heading: rows.length === 1 ? 'One detour, start to end' : 'The largest detours',
      unit: '1 red dot = 1 minute',
      rows,
      opening: {
        start: { heading: 'Work on your request' },
        leave: { heading: 'The work goes off', unit: 'a detour: work you had to correct' },
        away: { heading: 'Time off the plan', unit: '1 red dot = 1 minute' },
        ...(first.drop === null ? {} : { drop: { heading: 'Context was cut here', unit: "the agent's memory was cut to a summary" } }),
        back: { heading: first.to < 1 ? 'Back on plan' : 'The detour ends' },
      },
    }
  }

  private static count(all: Detour[], dots: number[]): FilmScene | null {
    if (all.length === 1) return null
    return {
      kind: 'count',
      heading: 'Every detour found',
      unit: StoryWords.circles('detour', 'minute', dots),
      total: all.length,
      sizes: dots,
      figure: { value: String(all.length), sub: dots.length === all.length ? 'detours, each with a correction from you' : `detours you corrected, ${dots.length} with a time` },
    }
  }

  private static time(timed: Detour[]): FilmScene {
    const min = Math.max(1, WorkClock.minutes(DetourStory.sum(timed)))
    // the two parts add up to the figure above them
    const repair = Math.min(min, WorkClock.minutes(timed.reduce((s, d) => s + d.repair.activeMs, 0)))
    return { kind: 'grid', heading: 'Time spent on detours', amount: { low: min }, noun: 'minutes', figure: { value: StoryWords.minutes(min), sub: repair === 0 || repair === min ? `of work in ${StoryWords.count(timed.length, 'detour')}` : `${StoryWords.minutes(min - repair)} before the correction, ${StoryWords.minutes(repair)} after it` } }
  }

  private static tokens(all: Detour[]): { scene: FilmScene | null; left: string[] } {
    const sum = (key: keyof Tokens): number => all.reduce((s, d) => s + d.wrong.tokens[key] + d.repair.tokens[key], 0)
    const kinds = [
      { label: 'Earlier text, read again', amount: sum('cache_read'), tone: 'neutral' as const },
      { label: 'Stored to read again', amount: sum('cache_write'), tone: 'accent' as const },
      { label: 'Written by the model', amount: sum('output'), tone: 'bad' as const },
      { label: 'Other input', amount: sum('input'), tone: 'good' as const },
    ]
    const total = kinds.reduce((s, k) => s + k.amount, 0)
    if (total === 0) return { scene: null, left: [] }
    const { parts, left } = PercentParts.of(kinds)
    return { left, scene: { kind: 'split', heading: 'Tokens in the detours', unit: '1 dot = 1% of the tokens', parts, figure: { value: StoryWords.size(total), sub: `tokens in ${StoryWords.count(all.length, 'detour')}` } } }
  }

  private static field(timed: Detour[], i: StoryInput): FilmScene | null {
    const [part, whole] = [DetourStory.sum(timed), WorkClock.active(i.events)]
    const minutes = WorkClock.minutes(whole)
    const low = Math.max(1, WorkClock.minutes(part))
    if (minutes <= low) return null
    return { kind: 'field', heading: 'Detours inside all work', part: { low }, whole: minutes, noun: 'minutes', figure: { value: StoryWords.share(low, minutes), sub: `of ${StoryWords.minutes(minutes)} of active work` } }
  }

  private static covers(i: StoryInput, all: Detour[], timed: Detour[], rows: PathRow[], left: string[]): string {
    const last = rows.some((r) => r.context.length > 0 && r.to === 1)
    const none = all.length - timed.length
    const blank = rows.filter((r) => r.context.length === 0).length
    const tokens = all.filter((d) => [d.wrong, d.repair].some((p) => Object.values(p.tokens).some((n) => n > 0))).length
    return [
      `${StoryWords.period(i.events)}, ${StoryWords.count(StoryLog.tasks(i.events), 'task')} in ${i.caseName}.`,
      'A detour runs from a request, past the correction you typed, until work is back on plan: your next prompt that is no correction, or the end of that task. Corrections in a row are one detour.',
      'Not all of its work was wasted, and the part after the correction holds anything else you asked for in the same message. Only corrections in English, in common words, are found.',
      'Time leaves out waiting for you and silences over 5 minutes; a detour under a minute shows as 1 dot.',
      ...(none > 0 ? [`${StoryWords.count(none, 'detour')} could not be timed.`] : []),
      ...(blank > 0 ? [`Context size was not measured for ${blank} of the ${rows.length} shown; where those stand on their line is a guess.`] : []),
      ...(tokens < all.length ? [`Tokens were measured in ${tokens} of ${all.length}.`] : []),
      ...(last ? ['Where a detour was the last work of its session, the dots after it only finish the line.'] : []),
      ...PercentParts.note(left),
      'Not measured: money.',
    ].join(' ')
  }

  private static ms(d: Detour): number {
    return d.wrong.activeMs + d.repair.activeMs
  }

  private static sum(list: Detour[]): number {
    return list.reduce((s, d) => s + DetourStory.ms(d), 0)
  }
}
