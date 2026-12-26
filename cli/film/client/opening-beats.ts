import type { PathScene, SceneText } from '../film-story'
import { Warp, type Knot } from './warp'

/** When each heading of the close-up shows, in film seconds. */
interface Beat { text: SceneText; from: number; to: number }

/**
 * The slow telling of row one. The scene clock runs evenly along the line; film time slows at the first instruction,
 * the first wrong step and the drop of the context, so each can be understood once.
 */
export class OpeningBeats {
  readonly warp: Warp
  readonly start?: Beat
  readonly marker?: Beat
  readonly away?: Beat
  readonly leave: { from: number; to: number; text?: SceneText }
  readonly drop?: { from: number; to: number; text: SceneText }
  readonly back?: SceneText
  /** scene seconds of row one: starts, leaves the line, returns to it, ends */
  static readonly ROW = [0.7, 3.9, 8.5, 9.6] as const

  /** dropAt: scene second at which the context falls while off the line, if it was measured to fall */
  constructor(scene: PathScene, dropAt: number | null, own = false) {
    const said = scene.opening ?? OpeningBeats.usual(own)
    const note = scene.rows[0]?.marker?.when === 'before' ? scene.rows[0].marker.text : ''
    const marker = said.marker ?? (note ? { heading: note } : undefined)
    const knots: Knot[] = [[0, 0], [2.4, 0.7], [4.6, 2.85]]
    let film = 4.6
    const go = (seconds: number, at: number): number => {
      film += seconds
      knots.push([film, at])
      return film
    }
    if (said.start) this.start = { text: said.start, from: 0.2, to: 4.5 }
    if (marker && scene.rows[0]?.marker?.when !== 'after') {
      this.marker = { text: marker, from: 4.7, to: 7.9 }
      go(0.4, 3.05)
      go(2.1, 3.25)
    }
    const left = go(1, 3.85)
    this.leave = { from: left, to: left + 2.5, text: said.leave }
    if (this.marker) this.marker.to = left - 0.2
    if (this.start && !this.marker) this.start.to = left - 0.3
    const off = go(2, 4.25)
    if (dropAt !== null && said.drop) {
      const before = Math.min(8, Math.max(4.5, dropAt - 0.25))
      const after = Math.min(8.5, before + 0.45)
      const slow = go(Math.max(0.3, (before - 4.25) / OpeningBeats.PACE), before)
      go(1.9, after)
      go(Math.max(0.3, 8.9 - after), 8.9)
      this.drop = { from: slow + 0.4, to: slow + 3, text: said.drop }
    } else go(3.1, 8.9)
    go(1.6, 10.5)
    this.warp = new Warp(knots)
    const back = this.warp.filmAt(8.5)
    if (said.away) {
      const first = { from: off + 0.6, to: this.drop ? this.drop.from - 0.1 : back }
      const second = { from: this.drop ? this.drop.to + 0.1 : back, to: back }
      const slot = [first, second].find((s) => s.to - s.from >= 1.2)
      if (slot) this.away = { text: said.away, ...slot }
    }
    // with nothing said about the way there, "off the line" stays up until the next event
    if (!said.away) this.leave.to = Math.max(this.leave.to, (this.drop ? this.drop.from : back) - 0.2)
    if (this.drop) this.drop.to = Math.max(this.drop.from + 1.5, Math.min(this.drop.to, back))
    this.back = said.back
  }

  private static readonly PACE = 1.37

  /** words that fit any subject; a story of the user's own may not be about a coding agent at all */
  private static usual(own: boolean): NonNullable<PathScene['opening']> {
    return {
      start: { heading: 'On track' },
      leave: { heading: 'Off track' },
      drop: own ? { heading: 'A sudden drop' } : { heading: 'Context shrinks', unit: "the agent's memory was cut to a summary" },
      back: { heading: 'Back on track' },
    }
  }
}
