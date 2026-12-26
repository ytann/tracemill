import type { FilmStory, Tone } from '../film-story'
import { Mix } from './mix'

/** The film's colours: the maintainer's, unless the story names its own. */
export class Palette {
  readonly page: string
  readonly ink: string
  readonly muted: string
  readonly good: string
  readonly bad: string
  readonly accent: string
  readonly neutral: string
  /** the empty line a detour left behind */
  readonly track: string
  /** the context line while on track */
  readonly quiet: string
  /** red, lightened */
  readonly badLight: string
  readonly sea: string
  /** what a scene is about when the story names no tone: red in films from logs, the accent in the user's own */
  readonly main: string
  readonly mainLight: string
  /** an instruction on a path: apart from the detour's colour */
  readonly marker: string
  /** between a field's low and high: not known. Tan on green, pale accent on the neutral sea of own figures */
  readonly possible: string

  constructor(colors: FilmStory['colors'] = {}, own = false) {
    const pick = (name: keyof NonNullable<FilmStory['colors']>, fallback: string): string => Palette.hex(colors[name]) ?? fallback
    this.page = pick('page', '#F6F1E7')
    this.ink = pick('ink', '#2D2926')
    this.muted = pick('muted', '#7A6F63')
    this.good = pick('good', '#6F8240')
    this.bad = pick('bad', '#C8432B')
    this.accent = pick('accent', '#2F4B6E')
    this.neutral = pick('neutral', '#CDBFA3')
    this.track = Mix.color(this.page, this.neutral, 0.37)
    this.quiet = Mix.color(this.muted, this.page, 0.26)
    this.badLight = Mix.color(this.page, this.bad, 0.45)
    this.sea = own ? Mix.color(this.page, this.neutral, 0.6) : Mix.color(this.page, this.good, 0.62)
    this.main = own ? this.accent : this.bad
    this.mainLight = Mix.color(this.page, this.main, 0.45)
    this.marker = own ? this.ink : this.accent
    this.possible = own ? this.mainLight : this.neutral
  }

  tone(tone: Tone): string {
    return this[tone] ?? this.neutral
  }

  light(tone: Tone): string {
    return Mix.color(this.page, this.tone(tone), 0.45)
  }

  /** #abc and #aabbcc only; anything else is not a colour the film can blend */
  private static hex(value: unknown): string | null {
    if (typeof value !== 'string') return null
    if (/^#[0-9a-f]{6}$/i.test(value)) return value
    return /^#[0-9a-f]{3}$/i.test(value) ? `#${[...value.slice(1)].map((c) => c + c).join('')}` : null
  }
}
