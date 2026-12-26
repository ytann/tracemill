import type { PathRow } from '../film-story'
import type { RowPlace } from './path-line'

/** Which rows fit on the film, and where each goes. Row one is the tall one: the close-up is told on it. */
export class PathLayout {
  static readonly TOP = 282
  static readonly BOTTOM = 1250
  /** where the rows end when a big figure stands below them */
  static readonly BOTTOM_WITH_FIGURE = 1130
  readonly rows: PathRow[]
  readonly hidden: number
  readonly places: RowPlace[]

  constructor(all: PathRow[], figure = false) {
    const measured = all.some((r) => r.context.length > 1)
    const most = measured ? 4 : 5
    // row one always stays; the others are the longest, in the story's order
    const kept = new Set(all.slice(1).sort((a, b) => b.minutes - a.minutes).slice(0, most - 1))
    this.rows = all.filter((r, i) => i === 0 || kept.has(r)).slice(0, most)
    this.hidden = all.length - this.rows.length
    const n = this.rows.length
    const first = [0, 1, 1.4, 1.65, 1.45, 1.3][n]!
    const unit = ((figure ? PathLayout.BOTTOM_WITH_FIGURE : PathLayout.BOTTOM) - PathLayout.TOP) / (first + n - 1)
    let y = n === 1 ? 430 : PathLayout.TOP
    this.places = this.rows.map((_, i) => {
      const height = i ? unit : Math.min(n === 1 ? 612 : 540, unit * first)
      const place = PathLayout.place(y, height, i === 0, measured)
      y += height
      return place
    })
  }

  private static place(y: number, height: number, first: boolean, measured: boolean): RowPlace {
    if (!measured) {
      const depth = Math.min(first ? 300 : 160, height * 0.49, height - (first ? 112 : 78))
      return { y, depth, base: y + depth, swing: 0 }
    }
    if (first) {
      const depth = Math.min(height * 0.49, height - 197)
      return { y, depth, base: y + depth + 95, swing: 78 }
    }
    const room = height - 66
    const swing = Math.min(78, room * 0.36)
    const depth = Math.min(160, room * 0.42)
    return { y, depth, base: y + depth + 20 + swing, swing }
  }
}
