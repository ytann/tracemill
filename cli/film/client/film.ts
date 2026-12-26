import type { FilmScene, FilmStory } from '../film-story'
import { ColumnsPart } from './columns-part'
import { CountPart } from './count-part'
import { Ease } from './ease'
import { FieldPart } from './field-part'
import { Flow } from './flow'
import { GridPart } from './grid-part'
import { Hold } from './hold'
import { Palette } from './palette'
import { PathPart } from './path-part'
import { Pen } from './pen'
import type { ScenePart } from './scene-part'
import { SplitPart } from './split-part'

/** The whole film. render(T) draws the frame at T seconds and depends on nothing else, so playing, scrubbing and saving match. */
export class Film {
  /** folding into the single dot a path starts from, and a short rest on it */
  static readonly FOLD = 1.8
  static readonly REST = 0.2
  /** how long the title stands before the first scene starts, when the story names its period */
  static readonly TITLE = 2.2
  /** a film whose story sets no hold runs this long at most, for up to USUAL scenes */
  static readonly LONGEST = 45
  static readonly USUAL = 6
  readonly end: number
  /** a second at which a whole picture is on screen, for a still */
  readonly poster: number
  readonly parts: { part: ScenePart; start: number; length: number }[] = []
  readonly pen: Pen
  private readonly colors: Palette
  private readonly lead: number

  constructor(g: CanvasRenderingContext2D, private readonly story: FilmStory) {
    this.colors = new Palette(story.colors, story.source === 'own')
    this.pen = new Pen(g, this.colors)
    this.lead = story.period && story.scenes.length ? Film.TITLE : 0
    this.end = this.arrange(story.scenes)
    const over = this.end - Film.LONGEST
    // a story that sets a hold has a pace of its own
    if (over > 0 && story.scenes.length <= Film.USUAL && story.scenes.every((s) => s.hold === undefined)) {
      const holds = Hold.shorten(this.parts.map((p) => p.part.hold), over)
      this.end = this.arrange(story.scenes.map((s, i) => ({ ...s, hold: holds[i] })))
    }
    const opening = this.parts[0]
    this.poster = opening ? opening.start + opening.part.full : 1
  }

  /** lays the scenes out one after the other; the second at which the film starts over */
  private arrange(scenes: FilmScene[]): number {
    this.parts.length = 0
    let at = this.lead
    let dots = Film.dotsLeftBy(this.story, this.colors)
    for (const scene of scenes) {
      const part = Film.part(scene, this.colors, dots, this.story)
      const first = !this.parts.length
      const start = at + (part.seed && !first ? Film.FOLD + Film.REST : 0)
      this.parts.push({ part, start, length: part.length })
      at = start + part.length
      dots = part.marks.length
    }
    const opening = this.parts[0]
    const back = !opening ? 4 : opening.part.seed ? Film.FOLD + Film.REST : this.parts.length > 1 ? Film.back(opening.part) : 0
    return at + back
  }

  render(T: number): void {
    const t = this.end > 0 ? ((T % this.end) + this.end) % this.end : 0
    const pen = this.pen
    pen.clear()
    if (!this.parts.length) pen.heading(t, 0.2, this.end, this.story.title, 'Nothing to show yet')
    else this.scene(Math.max(t, this.lead))
    if (this.lead) this.title(t)
    if (this.story.source === 'sample') {
      pen.dot(80, 45, 7, this.colors.accent)
      pen.text('Sample data', 98, 56, 32, this.colors.muted, 1, { weight: 500, align: 'left' })
    }
  }

  /** title and period: in full on the opening frame, back before the film starts over, and small under the last scene */
  private title(t: number): void {
    const pen = this.pen
    const { title, period = '' } = this.story
    const k = Math.max(1 - Ease.span(t, this.lead - 0.35, this.lead), Ease.out(Ease.span(t, this.end - 0.6, this.end - 0.02)))
    if (k > 0) {
      // a path opens on one dot with the canvas free below it; other scenes fill the canvas under the heading
      if (this.parts[0]!.part.seed) {
        let size = 80
        while (size > 48 && pen.fit.wrap(title, size, 600, 940, 3).length > 2) size -= 4
        const lines = pen.fit.wrap(title, size, 600, 940, 2)
        lines.forEach((line, i) => pen.text(line, 540, 740 + i * size * 1.15, size, this.colors.ink, k, { room: 940, smallest: 40 }))
        pen.text(period, 540, 726 + lines.length * size * 1.15, 38, this.colors.muted, k, { weight: 500, room: 940, smallest: 26 })
      } else {
        pen.text(title, 540, 118, 54, this.colors.ink, k, { smallest: 32 })
        pen.text(period, 540, 168, 32, this.colors.muted, k, { weight: 500, smallest: 22 })
      }
    }
    const last = this.parts[this.parts.length - 1]!
    pen.text(`${title} · ${period}`, 540, 1332, 28, this.colors.muted, Ease.show(t, last.start + 1.2, last.start + last.length + 0.1), { weight: 500, smallest: 24 })
  }

  private scene(t: number): void {
    const pen = this.pen
    let i = this.parts.length - 1
    while (i > 0 && t < this.parts[i - 1]!.start + this.parts[i - 1]!.length) i--
    const now = this.parts[i]!
    const local = t - now.start
    const before = this.parts[i - 1]
    if (local >= now.length) return this.home(now, local - now.length)
    if (before && local < 2) before.part.draw(pen, t - before.start)
    if (now.part.seed && before && local < 0) return Flow.fold(pen, before.part.marks, now.part.seed, Ease.span(t, before.start + before.length, before.start + before.length + Film.FOLD))
    if (!now.part.seed) {
      if (before) new Flow(before.part.marks, now.part.marks, now.part.bend).draw(pen, local)
      else Flow.settled(pen, now.part.marks)
    }
    now.part.draw(pen, local)
  }

  /** the last scene turns back into the first frame */
  private home(last: { part: ScenePart; length: number }, t: number): void {
    const first = this.parts[0]!.part
    last.part.draw(this.pen, last.length + t)
    if (first.seed) Flow.fold(this.pen, last.part.marks, first.seed, Ease.span(t, 0, Film.FOLD))
    else new Flow(last.part.marks, first.marks, first.bend).draw(this.pen, t)
  }

  private static back(first: ScenePart): number {
    return first.marks.some((m) => m.wave !== undefined) ? 2.2 : 2.5
  }

  private static part(scene: FilmScene, colors: Palette, before: number, story: FilmStory): ScenePart {
    switch (scene.kind) {
      case 'path': return new PathPart(scene, colors, story.source === 'own')
      case 'count': return new CountPart(scene, colors, story.scenes.some((s) => s.kind === 'path'))
      case 'grid': return new GridPart(scene, colors)
      case 'split': return new SplitPart(scene, colors)
      case 'columns': return new ColumnsPart(scene, colors, before)
      case 'field': return new FieldPart(scene, colors, before)
    }
  }

  /** the first scene is entered from the last one, when the film starts over */
  private static dotsLeftBy(story: FilmStory, colors: Palette): number {
    const last = story.scenes[story.scenes.length - 1]
    return last ? Film.part(last, colors, 0, story).marks.length : 0
  }
}
