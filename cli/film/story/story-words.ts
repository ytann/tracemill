import { Redactor } from '../../../hooks/process/redactor'
import type { ProcessEvent } from '../../../hooks/process/event'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const CAPTION_MAX = 60
const SPARE = 1
const DOTS_FIT = 80

/** how dates, sizes and quotes are written in a film */
export class StoryWords {
  /** "Dec 5", in local time */
  static day(ts: number): string {
    const d = new Date(ts)
    return `${MONTHS[d.getMonth()]} ${d.getDate()}`
  }

  static time(ts: number): string {
    const d = new Date(ts)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }

  /** "Dec 5 to Dec 9, 2026" */
  static period(events: ProcessEvent[]): string {
    const [from, to] = StoryWords.ends(events)
    const [a, b] = [new Date(from).getFullYear(), new Date(to).getFullYear()]
    if (StoryWords.day(from) === StoryWords.day(to) && a === b) return `${StoryWords.day(to)}, ${b}`
    return `${StoryWords.day(from)}${a === b ? '' : `, ${a}`} to ${StoryWords.day(to)}, ${b}`
  }

  /** the line under the film's title: "15 to 23 December, 68 tasks" */
  static span(events: ProcessEvent[], tasks: number): string {
    const [a, b] = StoryWords.ends(events).map((ts) => new Date(ts)) as [Date, Date]
    const year = a.getFullYear() !== b.getFullYear()
    const full = (d: Date): string => `${d.getDate()} ${LONG_MONTHS[d.getMonth()]}${year ? ` ${d.getFullYear()}` : ''}`
    const month = !year && a.getMonth() === b.getMonth()
    const dates = month && a.getDate() === b.getDate() ? full(b) : `${month ? a.getDate() : full(a)} to ${full(b)}`
    return `${dates}, ${StoryWords.count(tasks, 'task')}`
  }

  private static ends(events: ProcessEvent[]): [number, number] {
    let [from, to] = [Infinity, -Infinity]
    for (const e of events) {
      from = Math.min(from, e.ts)
      to = Math.max(to, e.ts)
    }
    return [from, to]
  }

  static count(n: number, one: string, many = `${one}s`): string {
    return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
  }

  static size(n: number): string {
    if (n >= 999_500) return `${StoryWords.short(n / 1_000_000)}M`
    return n >= 1000 ? `${StoryWords.short(n / 1000)}k` : String(Math.round(n))
  }

  static minutes(min: number): string {
    return min < 90 ? `${min} min` : `${(min / 60).toFixed(1).replace(/\.0$/, '')} hours`
  }

  /** a share that is there is never written as 0 */
  static share(part: number, whole: number): string {
    const p = (100 * part) / whole
    if (p > 0 && p < 0.1) return 'under 0.1%'
    return `${p < 10 ? p.toFixed(1).replace(/\.0$/, '') : Math.round(p)}%`
  }

  /** redacted before it is cut: a cut key would match no shape */
  static caption(text: string, max = CAPTION_MAX): string {
    const own = Redactor.text(text.split(/<pasted_content/i)[0]!).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
    const chars = Array.from(own)
    if (chars.length <= max) return own
    const cut = chars.slice(0, max - SPARE).join('')
    const space = cut.lastIndexOf(' ')
    return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, '')}…`
  }

  /** the player adds what a dot is when it has to scale the dots, so the story says it only where every dot fits */
  static circles(one: string, dot: string, sizes: number[]): string {
    const fits = sizes.length <= DOTS_FIT && sizes.every((n) => n <= DOTS_FIT / 2)
    return `1 circle = 1 ${one}${fits ? `, 1 dot = 1 ${dot}` : ''}`
  }

  private static short(n: number): string {
    return n < 10 ? n.toFixed(1).replace(/\.0$/, '') : String(Math.round(n))
  }
}
