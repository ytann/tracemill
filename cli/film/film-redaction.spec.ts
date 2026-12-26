import { describe, expect, test } from 'bun:test'

import { FilmPage } from './film-page'
import { FilmRedaction } from './film-redaction'
import type { FilmStory } from './film-story'

const TYPED = ['No, the receipt goes under the violet basket, not beside it…', 'why isn’t Größe on the lantern page?', 'you didn\'t keep R2 zebra order']
const text = { heading: 'What happened', unit: '1 dot = 1 cup', figure: { value: '5', sub: 'in all' } }
const story = (): FilmStory => ({
  v: 1, title: 'Two days', source: 'logs', covers: 'Monday and Tuesday. Nothing is left out.', period: '1 to 2 May, 5 tasks', logText: TYPED,
  scenes: [
    { ...structuredClone(text), kind: 'path', rows: [{ label: 'May 1', minutes: 5, context: [], from: 0.2, to: 0.6, caption: `“${TYPED[0]}”`, marker: { text: 'A rule', when: 'after' } }], opening: { start: { heading: 'Go', unit: 'x' }, drop: { heading: 'Cut' } } },
    { ...structuredClone(text), kind: 'count', total: 2, sizes: [5] },
    { ...structuredClone(text), kind: 'grid', amount: { low: 5 }, noun: 'cups' },
    { ...structuredClone(text), kind: 'split', parts: [{ label: 'a', percent: 100, tone: 'good' }] },
    { ...structuredClone(text), kind: 'columns', noun: 'cups', columns: [{ label: 'main', amount: { low: 5 }, text: '5' }, { label: 'Goal 1', amount: { low: 2 }, text: '2' }] },
    { ...structuredClone(text), kind: 'field', part: { low: 5 }, whole: 9, noun: 'cups' },
  ],
})
/** every text field of a story, with a way to set it */
const fields = (s: FilmStory): { at: string; set: (t: string) => void; get: () => string }[] => {
  const out: ReturnType<typeof fields> = []
  const walk = (o: Record<string, unknown>, at: string): void => {
    for (const [k, v] of Object.entries(o)) {
      const here = Array.isArray(o) ? `${at}[${k}]` : at === '' ? k : `${at}.${k}`
      if (['source', 'logText', 'kind', 'tone', 'when'].includes(k)) continue
      if (typeof v === 'string') out.push({ at: here, set: (t) => { o[k] = t }, get: () => o[k] as string })
      else if (typeof v === 'object' && v !== null) walk(v as Record<string, unknown>, here)
    }
  }
  walk(s as unknown as Record<string, unknown>, '')
  return out
}
const plain = (t: string): string => ` ${(t.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase().toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')} `
const kept = (html: string): string => html.slice(0, html.lastIndexOf('<script>'))

describe('FilmRedaction', () => {
  test('no piece of three or more typed words is left in the page, in any field, whatever the case and marks', async () => {
    let seed = 7
    const upTo = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    const count = fields(story()).length
    for (let round = 0; round < 1200; round++) {
      const words = TYPED[upTo(TYPED.length)]!.split(/\s+/)
      const n = 3 + upTo(words.length - 2)
      const from = upTo(words.length - n + 1)
      const piece = words.slice(from, from + n)
      const written = [piece.join(' '), piece.join(' ').toUpperCase(), piece.join(' - '), `${piece.join('  ')}…`, piece.join('\n'), piece.join('. ')][upTo(6)]!
      const s = story()
      const field = fields(s)[round % count]!
      field.set([written, `He said: ${written}`, `${written}, or so`, `${field.get()} (${written}) ${field.get()}`][upTo(4)]!)
      const page = plain(kept(await FilmPage.html(s, { captions: false })))
      for (let i = 0; i + 3 <= piece.length; i++) {
        const run = plain(piece.slice(i, i + 3).join(' '))
        if (page.includes(run)) throw new Error(`${field.at} left "${run}" of "${written}"`)
      }
    }
  }, 60_000)

  test('a field with a quote in it becomes neutral as a whole, and is named', () => {
    const s = { ...story(), title: 'He said: under the violet basket' }
    s.scenes[0]!.heading = 'receipt goes under the violet'
    s.scenes[2]!.figure!.sub = 'THE RECEIPT GOES UNDER'
    const r = FilmRedaction.of(s)
    expect(r.story.title).toBe('A film from the log')
    expect(r.story.scenes[0]!.heading).toBe('What happened')
    expect(r.changed).toEqual(['title', 'scenes[0].heading', 'scenes[2].figure.sub'])
    expect([r.captions, r.listed]).toEqual([1, true])
  })

  test('a hidden goal does not take the name of another', () => {
    const s = story()
    const scene = s.scenes[4]!
    if (scene.kind === 'columns') scene.columns[0]!.label = 'under the violet'
    const out = FilmRedaction.of(s).story.scenes[4]!
    expect(out.kind === 'columns' && out.columns.map((c) => c.label)).toEqual(['Goal 2', 'Goal 1'])
  })

  test('a shorter overlap stays and is named; the lines of the tool never are', () => {
    const s = { ...story(), title: 'The violet week', logText: [...TYPED, 'you had to correct the work, how many times'] }
    s.scenes[1]!.heading = 'The work goes off'
    s.scenes[1]!.figure!.sub = 'detours, each with a correction from you'
    const r = FilmRedaction.of(s)
    expect(r.near).toEqual(['title'])
    expect(r.changed).toEqual([])
  })

  test('covers loses only the sentence with typed words', () => {
    const r = FilmRedaction.of({ ...story(), covers: 'Two days in May. He wrote: the lantern page, again. Not measured: money.' })
    expect(r.story.covers).toBe('Two days in May. Not measured: money.')
  })

  test.each([[undefined], [[]], [['', ' … ']]])('without a list (%j) only captions go, and it says so', (logText) => {
    for (const source of ['logs', 'own'] as const) {
      const r = FilmRedaction.of({ ...story(), logText, source })
      expect([r.listed, r.captions, r.changed.length]).toEqual([false, 1, 0])
      expect(JSON.stringify(r.story)).not.toContain('violet')
      const quoted = FilmRedaction.of({ ...story(), logText, source, title: 'He said: goes under the VIOLET' })
      expect(quoted.changed).toEqual(['title'])
    }
  })

  test('scripts without spaces and letters nobody sees', () => {
    const s = { ...story(), logText: ['请把按钮放在左边', 'move the button left'], title: '按钮放在', covers: 'move the but\u200Bton left' }
    expect(FilmRedaction.of(s).changed).toEqual(['title', 'covers'])
  })
})
