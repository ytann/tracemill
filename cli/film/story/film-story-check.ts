import { NearWord } from '../../near-word'
import type { FilmScene } from '../film-story'

type Fields = Record<string, unknown>

const KINDS = ['path', 'count', 'grid', 'split', 'columns', 'field']
const SOURCES = ['logs', 'own', 'sample']
const TONES = ['good', 'bad', 'accent', 'neutral']
const COLORS = ['page', 'ink', 'muted', 'good', 'bad', 'accent', 'neutral']
const OPENING = ['start', 'marker', 'leave', 'away', 'drop', 'back']
/** what each object of a story may hold */
const WORDS = ['heading', 'unit', 'figure', 'hold']
const FIELDS = {
  story: ['v', 'title', 'source', 'covers', 'period', 'logText', 'colors', 'scenes'],
  path: ['kind', ...WORDS, 'rows', 'opening'], count: ['kind', ...WORDS, 'total', 'sizes'], grid: ['kind', ...WORDS, 'amount', 'noun'],
  split: ['kind', ...WORDS, 'parts'], columns: ['kind', ...WORDS, 'columns', 'noun'], field: ['kind', ...WORDS, 'part', 'whole', 'noun'],
  row: ['label', 'minutes', 'context', 'from', 'to', 'caption', 'marker'], marker: ['text', 'when'], figure: ['value', 'sub'],
  amount: ['low', 'high'], part: ['label', 'percent', 'tone'], column: ['label', 'amount', 'text', 'tone'],
}
/** more circles than this cannot be told apart */
const CIRCLES_MAX = 10_000

/** a field that is not what the film needs; the message names it */
class WrongField extends Error {}

/** Checks a story that a person may have edited: the first thing wrong, as one plain sentence that names the field. */
export class FilmStoryCheck {
  /** null when the story can be played */
  static problem(value: unknown): string | null {
    try {
      FilmStoryCheck.story(value)
      return null
    } catch (e) {
      if (e instanceof WrongField) return e.message
      throw e
    }
  }

  private static story(value: unknown): void {
    const s = FilmStoryCheck.object(value, 'the story')
    FilmStoryCheck.known(s, FIELDS.story, 'the story')
    if (s.v !== 1) throw new WrongField('v must be 1')
    FilmStoryCheck.text(s.title, 'title')
    FilmStoryCheck.oneOf(s.source, SOURCES, 'source')
    FilmStoryCheck.text(s.covers, 'covers', true)
    if (s.period !== undefined) FilmStoryCheck.text(s.period, 'period', true)
    if (s.logText !== undefined && (!Array.isArray(s.logText) || s.logText.some((t) => typeof t !== 'string'))) throw new WrongField('logText must be a list of texts')
    if (s.colors !== undefined) {
      for (const [name, color] of Object.entries(FilmStoryCheck.object(s.colors, 'colors'))) {
        FilmStoryCheck.oneOf(name, COLORS, 'each name in colors')
        if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new WrongField(`colors.${name} must be a colour like #2e7d32`)
      }
    }
    FilmStoryCheck.list(s.scenes, 'scenes').forEach((scene, i) => FilmStoryCheck.scene(scene, `scenes[${i}]`))
  }

  private static scene(value: unknown, at: string): void {
    const s = FilmStoryCheck.object(value, at)
    FilmStoryCheck.oneOf(s.kind, KINDS, `${at}.kind`)
    FilmStoryCheck.known(s, FIELDS[s.kind as FilmScene['kind']], at)
    FilmStoryCheck.words(s, at)
    if (s.kind === 'path') FilmStoryCheck.path(s, at)
    if (s.kind === 'count') FilmStoryCheck.count(s, at)
    if (s.kind === 'grid') {
      if (FilmStoryCheck.amount(s.amount, `${at}.amount`) === 0) throw new WrongField(`${at}.amount must be more than 0; leave the scene out when there is nothing to show`)
      FilmStoryCheck.text(s.noun, `${at}.noun`)
    }
    if (s.kind === 'split') FilmStoryCheck.split(s, at)
    if (s.kind === 'columns') {
      if (s.noun !== undefined) FilmStoryCheck.text(s.noun, `${at}.noun`)
      FilmStoryCheck.list(s.columns, `${at}.columns`).forEach((value, i) => {
        const here = `${at}.columns[${i}]`
        const c = FilmStoryCheck.object(value, here)
        FilmStoryCheck.known(c, FIELDS.column, here)
        FilmStoryCheck.text(c.label, `${here}.label`)
        FilmStoryCheck.amount(c.amount, `${here}.amount`)
        FilmStoryCheck.text(c.text, `${here}.text`)
        if (c.tone !== undefined) FilmStoryCheck.oneOf(c.tone, TONES, `${here}.tone`)
      })
    }
    if (s.kind === 'field') {
      const part = FilmStoryCheck.amount(s.part, `${at}.part`)
      if (part === 0) throw new WrongField(`${at}.part must be more than 0; leave the scene out when there is nothing to show`)
      if (FilmStoryCheck.number(s.whole, `${at}.whole`) < part) throw new WrongField(`${at}.whole must be at least as large as ${at}.part`)
      FilmStoryCheck.text(s.noun, `${at}.noun`)
    }
  }

  private static path(s: Fields, at: string): void {
    FilmStoryCheck.list(s.rows, `${at}.rows`).forEach((value, i) => {
      const here = `${at}.rows[${i}]`
      const r = FilmStoryCheck.object(value, here)
      FilmStoryCheck.known(r, FIELDS.row, here)
      FilmStoryCheck.text(r.label, `${here}.label`)
      if (FilmStoryCheck.number(r.minutes, `${here}.minutes`) < 1) throw new WrongField(`${here}.minutes must be 1 or more`)
      if (!Array.isArray(r.context)) throw new WrongField(`${here}.context must be a list of numbers, [] when not measured`)
      r.context.forEach((n, k) => FilmStoryCheck.number(n, `${here}.context[${k}]`))
      const [from, to] = [FilmStoryCheck.number(r.from, `${here}.from`), FilmStoryCheck.number(r.to, `${here}.to`)]
      if (to > 1 || from >= to) throw new WrongField(`${here}.from and ${here}.to must be shares from 0 to 1, with from before to`)
      if (r.caption !== undefined) FilmStoryCheck.text(r.caption, `${here}.caption`, true)
      if (r.marker !== undefined) {
        const m = FilmStoryCheck.object(r.marker, `${here}.marker`)
        FilmStoryCheck.known(m, FIELDS.marker, `${here}.marker`)
        // a bar without words is explained in the opening
        FilmStoryCheck.text(m.text, `${here}.marker.text`, true)
        FilmStoryCheck.oneOf(m.when, ['before', 'after'], `${here}.marker.when`)
      }
    })
    if (s.opening === undefined) return
    for (const [name, words] of Object.entries(FilmStoryCheck.object(s.opening, `${at}.opening`))) {
      FilmStoryCheck.oneOf(name, OPENING, `each name in ${at}.opening`)
      const beat = FilmStoryCheck.object(words, `${at}.opening.${name}`)
      FilmStoryCheck.known(beat, WORDS, `${at}.opening.${name}`)
      FilmStoryCheck.words(beat, `${at}.opening.${name}`)
    }
  }

  private static count(s: Fields, at: string): void {
    const total = FilmStoryCheck.number(s.total, `${at}.total`)
    if (!Number.isInteger(total) || total < 1 || total > CIRCLES_MAX) throw new WrongField(`${at}.total must be a whole number from 1 to ${CIRCLES_MAX}`)
    if (!Array.isArray(s.sizes)) throw new WrongField(`${at}.sizes must be a list of numbers, [] when no case has a size`)
    s.sizes.forEach((n, k) => FilmStoryCheck.number(n, `${at}.sizes[${k}]`))
    if (s.sizes.length > total) throw new WrongField(`${at}.sizes has ${s.sizes.length} numbers, more than ${at}.total (${total})`)
  }

  private static split(s: Fields, at: string): void {
    let sum = 0
    FilmStoryCheck.list(s.parts, `${at}.parts`).forEach((value, i) => {
      const here = `${at}.parts[${i}]`
      const p = FilmStoryCheck.object(value, here)
      FilmStoryCheck.known(p, FIELDS.part, here)
      FilmStoryCheck.text(p.label, `${here}.label`)
      const percent = FilmStoryCheck.number(p.percent, `${here}.percent`)
      if (!Number.isInteger(percent)) throw new WrongField(`${here}.percent must be a whole number`)
      sum += percent
      FilmStoryCheck.oneOf(p.tone, TONES, `${here}.tone`)
    })
    if (sum !== 100) throw new WrongField(`the percents in ${at}.parts must add up to 100, they add up to ${sum}`)
  }

  private static words(s: Fields, at: string): void {
    FilmStoryCheck.text(s.heading, `${at}.heading`)
    if (s.unit !== undefined) FilmStoryCheck.text(s.unit, `${at}.unit`, true)
    if (s.hold !== undefined && FilmStoryCheck.number(s.hold, `${at}.hold`) > 60) throw new WrongField(`${at}.hold must be 60 seconds or less`)
    if (s.figure === undefined) return
    const f = FilmStoryCheck.object(s.figure, `${at}.figure`)
    FilmStoryCheck.known(f, FIELDS.figure, `${at}.figure`)
    FilmStoryCheck.text(f.value, `${at}.figure.value`)
    FilmStoryCheck.text(f.sub, `${at}.figure.sub`, true)
  }

  /** its upper end */
  private static amount(value: unknown, at: string): number {
    const a = FilmStoryCheck.object(value, at)
    FilmStoryCheck.known(a, FIELDS.amount, at)
    const low = FilmStoryCheck.number(a.low, `${at}.low`)
    if (a.high === undefined) return low
    const high = FilmStoryCheck.number(a.high, `${at}.high`)
    if (high < low) throw new WrongField(`${at}.high must not be below ${at}.low`)
    return high
  }

  /** a misspelt field would be left out of the film without a word */
  private static known(s: Fields, names: string[], at: string): void {
    const odd = Object.keys(s).find((k) => !names.includes(k))
    if (odd === undefined) return
    const near = NearWord.of(odd, names)
    throw new WrongField(`${at} has a field "${odd}" that a film does not know, ${near !== null ? `did you mean "${near}"?` : `it can have: ${names.join(', ')}`}`)
  }

  private static object(value: unknown, at: string): Fields {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new WrongField(`${at} must be an object in { }`)
    return value as Fields
  }

  private static list(value: unknown, at: string): unknown[] {
    if (!Array.isArray(value) || value.length === 0) throw new WrongField(`${at} must be a list with at least one entry`)
    return value
  }

  private static text(value: unknown, at: string, empty = false): void {
    if (typeof value !== 'string' || (!empty && value.trim() === '')) throw new WrongField(`${at} must be text${empty ? '' : ', not empty'}`)
  }

  private static number(value: unknown, at: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new WrongField(`${at} must be a number, 0 or more`)
    return value
  }

  private static oneOf(value: unknown, allowed: string[], at: string): void {
    if (typeof value !== 'string' || !allowed.includes(value)) throw new WrongField(`${at} must be one of: ${allowed.join(', ')}`)
  }
}
