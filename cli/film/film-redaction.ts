import type { FilmScene, FilmStory, SceneText } from './film-story'
import { OwnLines } from './own-lines'
import { TypedWords } from './typed-words'

export interface Redacted {
  story: FilmStory
  /** captions taken out; they go whatever they say */
  captions: number
  /** fields that held typed text and got a neutral one, as scenes[2].columns[0].label */
  changed: string[]
  /** fields that share a telling word with a typed text, and stay */
  near: string[]
  /** false when the story does not list which texts were typed, so only captions and what repeats them could go */
  listed: boolean
}

const HEADINGS: Record<FilmScene['kind'], string> = {
  path: 'What happened', count: 'Every one found', grid: 'The total', split: 'The shares', columns: 'Side by side', field: 'Inside the whole',
}
const BEATS: Record<string, string> = { start: 'On track', marker: 'An instruction', leave: 'Off track', away: 'Still off track', drop: 'Context shrinks', back: 'Back on track' }

/**
 * A story without the words that came from the user's prompts, wherever they stand. A field that holds three or more of
 * them in a row is replaced as a whole: what is left around a quote often gives it away, or makes no sense.
 */
export class FilmRedaction {
  private readonly words: TypedWords
  private readonly listed: boolean
  private readonly changed: string[] = []
  private readonly near: string[] = []
  private readonly names = new Map<string, string>()
  private readonly taken: Set<string>
  private captions = 0

  private constructor(story: FilmStory) {
    const listed = story.logText ?? []
    this.listed = !new TypedWords(listed).none
    // a caption is a quote, also when the list was emptied
    this.words = new TypedWords([...listed, ...story.scenes.flatMap((s) => (s.kind === 'path' ? s.rows.map((r) => r.caption ?? '') : []))])
    this.taken = new Set(story.scenes.flatMap((s) => (s.kind === 'columns' ? s.columns : s.kind === 'split' ? s.parts : s.kind === 'path' ? s.rows : []).map((x) => x.label.trim().toLowerCase())))
  }

  static of(story: FilmStory): Redacted {
    const r = new FilmRedaction(story)
    const clean = r.story(story)
    return { story: clean, captions: r.captions, changed: r.changed, near: r.near, listed: r.listed }
  }

  private story(s: FilmStory): FilmStory {
    const { logText: _, period, ...rest } = s
    const line = this.field(period, 'period')
    return {
      ...rest,
      title: this.field(s.title, 'title') ?? 'A film from the log',
      covers: this.covers(s.covers),
      ...(line === undefined ? {} : { period: line }),
      scenes: s.scenes.map((scene, i) => this.scene(scene, `scenes[${i}]`)),
    }
  }

  private scene(scene: FilmScene, at: string): FilmScene {
    const s = this.said(scene, HEADINGS[scene.kind], at)
    switch (s.kind) {
      case 'path': return {
        ...s,
        rows: s.rows.map(({ caption, ...row }, i) => {
          if ((caption ?? '').trim() !== '') this.captions++
          const here = `${at}.rows[${i}]`
          return { ...row, label: this.name('Row', row.label, i, here), ...(row.marker ? { marker: { ...row.marker, text: this.field(row.marker.text, `${here}.marker.text`) ?? '' } } : {}) }
        }),
        ...(s.opening ? { opening: Object.fromEntries(Object.entries(s.opening).map(([beat, said]) => [beat, said && this.said(said, BEATS[beat] ?? '', `${at}.opening.${beat}`)])) } : {}),
      }
      case 'columns': {
        const noun = this.field(s.noun, `${at}.noun`)
        const { noun: _, ...rest } = s
        return {
          ...rest, ...(noun === undefined ? {} : { noun }),
          columns: s.columns.map((c, i) => ({ ...c, label: this.name('Goal', c.label, i, `${at}.columns[${i}]`), text: this.field(c.text, `${at}.columns[${i}].text`) ?? c.amount.low.toLocaleString('en-US') })),
        }
      }
      case 'split': return { ...s, parts: s.parts.map((p, i) => ({ ...p, label: this.name('Part', p.label, i, `${at}.parts[${i}]`) })) }
      case 'grid':
      case 'field': return { ...s, noun: this.field(s.noun, `${at}.noun`) ?? 'items' }
      case 'count': return s
    }
  }

  private said<T extends SceneText>(s: T, instead: string, at: string): T {
    const { unit, figure, ...rest } = s
    const line = this.field(unit, `${at}.unit`)
    const value = this.field(figure?.value, `${at}.figure.value`)
    const sub = this.field(figure?.sub, `${at}.figure.sub`)
    return {
      ...rest,
      heading: this.field(s.heading, `${at}.heading`) ?? instead,
      ...(line === undefined ? {} : { unit: line }),
      ...(value === undefined ? {} : { figure: { value, sub: sub ?? '' } }),
    } as T
  }

  /** a label that held typed words gets a number; the same label gets the same name in every scene */
  private name(kind: string, label: string, i: number, at: string): string {
    if (this.field(label, `${at}.label`) !== undefined) return label
    const key = `${kind} ${label.trim().toLowerCase()}`
    let name = this.names.get(key)
    for (let n = i + 1; name === undefined; n++) if (!this.taken.has(`${kind} ${n}`.toLowerCase())) name = `${kind} ${n}`
    this.names.set(key, name)
    this.taken.add(name.toLowerCase())
    return name
  }

  /** the text as it is, or undefined when it holds typed words */
  private field(text: string | undefined, at: string): string | undefined {
    if (text === undefined || text === '') return text
    const project = OwnLines.name(text)
    if (this.words.in(project ?? text)) {
      this.changed.push(at)
      return undefined
    }
    if (project === null && this.words.near(text)) this.near.push(at)
    return text
  }

  /** long text loses only the sentences that hold typed words; when a run crosses from one into the next, all a person wrote goes */
  private covers(text: string): string {
    const all = OwnLines.sentences(text).map((s) => ({ s, project: OwnLines.name(s) }))
    let kept = all.filter((x) => !this.words.in(x.project ?? x.s))
    const typed = (): string => kept.filter((x) => x.project === null).map((x) => x.s).join(' ')
    if (this.words.in(typed())) kept = kept.filter((x) => x.project !== null)
    if (kept.length < all.length) this.changed.push('covers')
    if (this.words.near(typed())) this.near.push('covers')
    return kept.length === all.length ? text : kept.map((x) => x.s).join(' ')
  }
}
