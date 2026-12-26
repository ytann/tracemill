import type { FilmStory } from './film-story'
import { Film } from './client/film'

/** Finds the texts that do not fit on a film, without a browser: letter widths of IBM Plex Sans stand in for a canvas. */
export class FilmCuts {
  /** semibold widths of the characters from space to ~, in hundredths of the letter size; the widest weight in use */
  private static readonly WIDTHS = ('24 31 47 66 60 96 71 26 34 34 56 60 30 40 30 44 60 60 60 60 60 60 60 60 60 60 32 32 60 60 60 49 90 67 66 64 69 60 58 71 72 42 54 68 52 82 72 71 64 71 66 61 58 69 '
    + '64 95 65 63 60 33 44 33 60 56 60 56 60 51 60 56 35 54 59 28 28 56 29 89 59 56 60 60 39 50 37 59 52 82 54 52 50 36 38 36 60').split(' ').map(Number)

  static of(story: FilmStory): string[] {
    const film = new Film(FilmCuts.canvas(), story)
    for (let t = 0; t < film.end; t += 0.25) film.render(t)
    return [...film.pen.fit.cuts]
  }

  private static width(char: string): number {
    const code = char.codePointAt(0)!
    if (code >= 32 && code < 127) return FilmCuts.WIDTHS[code - 32]!
    if (code < 0x1100) return /[–…’‘“”]/.test(char) ? 87 : 66
    return code > 0xffff ? 125 : 100
  }

  /** measures text and draws nothing */
  private static canvas(): CanvasRenderingContext2D {
    const nothing = (): void => {}
    const state: Record<string, unknown> = {
      font: '',
      measureText: (text: string) => ({ width: [...text].reduce((sum, c) => sum + FilmCuts.width(c), 0) / 100 * Number(/([\d.]+)px/.exec(String(state.font))?.[1] ?? 10) }),
      createLinearGradient: () => ({ addColorStop: nothing }),
    }
    for (const name of ['setTransform', 'fillRect', 'beginPath', 'moveTo', 'lineTo', 'arc', 'stroke', 'fill', 'fillText']) state[name] = nothing
    return state as unknown as CanvasRenderingContext2D
  }
}
