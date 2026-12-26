import type { Hold } from './hold'
import type { Mark } from './mark'
import type { Pen } from './pen'

/** One scene of the film, already laid out. Times are seconds since the scene began. */
export interface ScenePart {
  /** how long until the dots leave for the next scene */
  readonly length: number
  /** a moment at which the whole picture is on screen */
  readonly full: number
  /** how long the finished picture stays */
  readonly hold: Hold
  /** the finished picture, in the order the next scene picks the dots up */
  readonly marks: Mark[]
  /** which way the dots bend on their way into this scene */
  readonly bend: number
  /** a scene that starts from a single dot: the dots before it fold into this one */
  readonly seed?: Mark
  /** everything that is not a travelling dot; also called for a moment after `length`, to clear the picture */
  draw(pen: Pen, t: number): void
}
