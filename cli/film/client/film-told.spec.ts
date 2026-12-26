import { describe, expect, test } from 'bun:test'

import type { FilmScene, FilmStory } from '../film-story'
import { CanvasFixture } from './canvas-fixture'
import { ColumnsPart } from './columns-part'
import { CountPart } from './count-part'
import { FieldPart } from './field-part'
import { Film } from './film'
import { FilmStories } from './film-stories-fixture'
import { Palette } from './palette'
import { UnitLine } from './unit-line'

const colors = new Palette()
const { row, path, story } = FilmStories

/** every text a film shows, with the largest size it was drawn at */
function told(s: FilmStory): Map<string, number> {
  const canvas = new CanvasFixture()
  const film = new Film(canvas.context, s)
  const seen = new Map<string, number>()
  for (let t = 0; t < film.end; t += 0.1) for (const x of canvas.frame(() => film.render(t)).texts) if (x.alpha > 0.3) seen.set(x.text, Math.max(seen.get(x.text) ?? 0, x.size))
  return seen
}

describe('title and period', () => {
  const scenes = FilmStories.all().full!.scenes
  const dated = story(scenes, { title: 'Detours in shop', period: '15 to 23 December, 68 tasks' })
  const canvas = new CanvasFixture()
  const film = new Film(canvas.context, dated)
  const plain = new Film(new CanvasFixture().context, story(scenes, { title: 'Detours in shop' }))
  const at = (t: number): Map<string, number> => new Map(canvas.frame(() => film.render(t)).texts.map((x) => [x.text, x.alpha]))

  test('stand in full on the first frame and leave as the first scene starts', () => {
    expect(at(0).get('Detours in shop')).toBe(1)
    expect(at(0).get('15 to 23 December, 68 tasks')).toBe(1)
    const lead = film.end - plain.end
    expect(lead).toBeGreaterThan(1.5)
    expect(at(lead + 0.3).has('Detours in shop')).toBe(false)
    expect(at(lead + 1).has('On track') || at(lead + 1).has('Work, on track')).toBe(true)
  })

  test('are back at the end, so the loop closes on them, and stand small under the last scene', () => {
    expect(at(film.end - 1 / 600).get('Detours in shop')).toBeGreaterThan(0.95)
    const last = film.parts.at(-1)!
    const under = canvas.frame(() => film.render(last.start + last.part.full)).texts.find((x) => x.text === 'Detours in shop · 15 to 23 December, 68 tasks')!
    expect(under.size).toBeLessThan(30)
    expect(under.y).toBeGreaterThan(1300)
  })

  test('a long title takes two lines before it is cut', () => {
    const long = new Film(canvas.context, story(scenes, { title: 'How the shop project lost its way in the week before the holidays', period: 'December' }))
    const texts = canvas.frame(() => long.render(0)).texts.map((x) => x.text)
    expect(texts.join(' ')).toContain('How the shop project lost its way in the week before the holidays')
  })

  test('without a period the title is not on the film', () => {
    expect([...told(story(scenes, { title: 'Detours in shop' })).keys()].some((s) => s.includes('Detours in shop'))).toBe(false)
  })
})

describe('words that fit any subject', () => {
  test('defaults name no kind of work, and none about context for own figures', () => {
    const words = [...told(story([path([row(20)])])).keys()]
    expect(words).toContain('On track')
    expect(words).toContain('Off track')
    expect(words).toContain('Back on track')
    expect(words.join()).not.toMatch(/Work, on|older work/)
  })

  test('context is not mentioned when no row has it, and named as missing when some have', () => {
    expect([...told(FilmStories.all().noContext!).keys()].join()).not.toContain('ontext')
    expect(told(story([path([row(20), row(9, { context: [] })])])).has('Context not measured')).toBe(true)
  })

  test('a fall of the context is told only inside the detour, with what it means', () => {
    const at = (drop: number): string[] => [...told(story([path([row(20, { context: FilmStories.context(60, drop), from: 0.4, to: 0.8 })])], { source: 'logs' })).keys()]
    expect(at(0.6)).toContain('Context shrinks')
    expect(at(0.6)).toContain("the agent's memory was cut to a summary")
    expect(at(0.2)).not.toContain('Context shrinks')
  })
})

describe('the opening keeps the context line in view', () => {
  test('its end never leaves the bottom of the film once drawn', () => {
    const flat = Array.from({ length: 60 }, (_, i) => (i < 50 ? 4_000 + i * 50 : 200_000))
    for (const rows of [[row(20, { context: flat })], [row(20, { context: flat }), row(8)], [row(20, { context: flat, marker: { text: 'Rule', when: 'before' } }), row(8), row(9)], [row(30)]]) {
      const canvas = new CanvasFixture()
      const film = new Film(canvas.context, story([path(rows)]))
      for (let t = 2.4; t < film.parts[0]!.length; t += 0.05) {
        const label = canvas.frame(() => film.render(t)).texts.find((x) => x.text === 'Context' && x.alpha > 0.1)
        if (label) expect({ t, y: Math.round(label.y), inside: label.y < 1345 }).toEqual({ t, y: Math.round(label.y), inside: true })
      }
    }
  })
})

describe('count scene', () => {
  const part = new CountPart({ kind: 'count', heading: '', total: 6, sizes: [4, 0, 9] }, colors, true)

  test('circles follow the list, a 0 is an empty one in its place, the rest are empty at the end', () => {
    expect(part.circles.map((c) => c.size)).toEqual([4, 0, 9, 0, 0, 0])
    for (let i = 1; i < part.circles.length; i++) {
      const [a, b] = [part.circles[i - 1]!, part.circles[i]!]
      expect(b.y > a.y || (b.y === a.y && b.x > a.x)).toBe(true)
    }
  })

  test('every case has its circle, around all of its dots', () => {
    let from = 0
    for (const c of part.circles) {
      for (const m of part.marks.slice(from, from + c.size)) expect(Math.hypot(m.x - c.x, m.y - c.y) + m.r).toBeLessThan(c.r)
      from += c.size
    }
    const canvas = new CanvasFixture()
    const film = new Film(canvas.context, story([{ kind: 'count', heading: 'Found', total: 6, sizes: [4, 0, 9] }]))
    expect(canvas.frame(() => film.render(film.poster)).calls.filter((c) => c.startsWith(`S${colors.neutral}`)).length).toBe(6)
  })

  test('says what a dot is', () => {
    const unit = (scene: Partial<FilmScene>, minutes: boolean): string => new CountPart({ kind: 'count', heading: '', total: 3, sizes: [4], ...scene } as never, colors, minutes).unit
    expect(unit({}, true)).toBe('1 circle = 1 case, 1 dot = 1 minute')
    expect(unit({ sizes: [300] }, true)).toBe('1 circle = 1 case, 1 dot = 5 minutes')
    expect(unit({ unit: '1 circle = 1 day, 1 dot = 1 cup' }, false)).toBe('1 circle = 1 day, 1 dot = 1 cup')
    expect(unit({ unit: '1 circle = 1 day, 1 dot = 1 cup', sizes: [400] }, false)).toBe('1 circle = 1 day, 1 dot = 5 cups')
    expect(unit({ unit: '1 circle = 1 day' }, false)).toBe('1 circle = 1 day, dots = its size')
    expect(unit({ sizes: [] }, true)).toBe('1 circle = 1 case')
  })
})

describe('columns and field', () => {
  const columns = (more: object, low = 9): string => new ColumnsPart({ kind: 'columns', heading: '', columns: [{ label: 'a', amount: { low }, text: `${low}` }], ...more } as never, colors, 0).unit()

  test('a dot is never only a number', () => {
    expect(columns({ noun: 'cups' })).toBe('1 dot = 1 cup')
    expect(columns({ noun: 'cups', unit: '1 dot = 1' })).toBe('1 dot = 1 cup')
    expect(columns({ noun: 'output tokens' }, 90_000)).toBe('1 dot = 500 output tokens')
    expect(columns({})).toBe('1 dot = 1 of the amount below')
    expect(columns({ unit: '1 dot = $1' })).toBe('1 dot = $1')
  })

  test('nouns are bent the right way', () => {
    expect(UnitLine.amount(1, 'cups of tea')).toBe('1 cup of tea')
    expect(UnitLine.amount(1, 'active minutes')).toBe('1 active minute')
    expect(UnitLine.amount(5, 'active minutes')).toBe('5 active minutes')
    expect(UnitLine.amount(5, 'glass')).toBe('5 glasses')
    expect(UnitLine.amount(1, 'people')).toBe('1 person')
  })

  test('what lies between low and high is neutral, and said to be not known', () => {
    const scene = { kind: 'field' as const, heading: 'Part', part: { low: 20, high: 50 }, whole: 400, noun: 'minutes' }
    const part = new FieldPart(scene, colors, 0)
    expect(part.marks.filter((m) => m.c === colors.bad).length).toBe(20)
    expect(part.marks.filter((m) => m.c === colors.neutral).length).toBe(30)
    expect(part.marks.filter((m) => m.c === colors.badLight).length).toBe(0)
    expect([...told(story([scene])).keys()].join('|')).toContain('1 dot = 1 minute, pale = not known')
  })
})

describe('split labels', () => {
  test('are at least 30 px, over two lines when needed', () => {
    const s = story([{ kind: 'split', heading: 'Where', parts: [{ label: 'Re-read context', percent: 97, tone: 'neutral' }, { label: 'Output, under 1%', percent: 1, tone: 'bad' }, { label: 'Input that was typed in, under 1%', percent: 1, tone: 'good' }, { label: 'Cached', percent: 1, tone: 'accent' }] }])
    const seen = told(s)
    expect(seen.get('Output, under 1%')).toBeGreaterThanOrEqual(30)
    expect(seen.has('Input that was typed in, under 1%')).toBe(false)
    const lines = [...seen].filter(([text]) => 'Input that was typed in, under 1%'.includes(text) && text.length > 3 && !text.endsWith('%') || text === 'under 1%')
    expect(lines.length).toBeGreaterThan(0)
    for (const [, size] of lines) expect(size).toBeGreaterThanOrEqual(30)
  })
})

describe('a very short detour', () => {
  const thin = (minutes: number): number => {
    const canvas = new CanvasFixture()
    const film = new Film(canvas.context, story([path([row(minutes)])], { source: 'logs' }))
    return canvas.frame(() => film.render(film.poster)).calls.filter((c) => c.startsWith(`S${colors.badLight}`)).length
  }

  test('has a thin curve under its dots, so they read as one', () => {
    for (const minutes of [1, 2, 5]) expect({ minutes, curves: thin(minutes) }).toEqual({ minutes, curves: 1 })
    expect(thin(48)).toBe(0)
  })
})

describe('own figures are not judged', () => {
  const drawn = (source: FilmStory['source'], scene: FilmScene, more: Partial<FilmStory> = {}): string => {
    const canvas = new CanvasFixture()
    const film = new Film(canvas.context, story([scene], { source, ...more }))
    let all = ''
    for (let t = 0; t < film.end; t += 0.5) all += canvas.frame(() => film.render(t)).calls.join()
    return all
  }
  const scenes: FilmScene[] = [
    path([row(20, { marker: { text: 'Rule', when: 'before' }, caption: 'a' }), row(2)]),
    { kind: 'count', heading: 'a', total: 2, sizes: [3, 4] },
    { kind: 'grid', heading: 'a', amount: { low: 5, high: 9 }, noun: 'cups' },
    { kind: 'columns', heading: 'a', columns: [{ label: 'a', amount: { low: 5, high: 7 }, text: '5' }] },
    { kind: 'field', heading: 'a', part: { low: 5, high: 8 }, whole: 60, noun: 'cups' },
  ]

  test('without a tone they are in the accent colour; figures from logs and samples stay red', () => {
    for (const s of scenes) {
      const own = drawn('own', s)
      expect({ kind: s.kind, accent: own.includes(colors.accent), red: own.includes(colors.bad) || own.includes(colors.badLight) }).toEqual({ kind: s.kind, accent: true, red: false })
      for (const source of ['logs', 'sample'] as const) expect(drawn(source, s)).toContain(colors.bad)
    }
  })

  test('the sea is neutral for own figures and green for logs', () => {
    expect(drawn('own', scenes[4]!)).not.toContain(colors.sea)
    expect(drawn('logs', scenes[4]!)).toContain(colors.sea)
  })

  test('a tone or a colour the story gives wins', () => {
    expect(drawn('own', { kind: 'columns', heading: 'a', columns: [{ label: 'a', amount: { low: 5 }, text: '5', tone: 'bad' }] })).toContain(colors.bad)
    expect(drawn('own', scenes[4]!, { colors: { accent: '#123456' } })).toContain('#123456')
  })
})

describe('sizes that can be read on a phone', () => {
  test('small columns fill their space', () => {
    for (const most of [1, 3, 6]) {
      const part = new ColumnsPart({ kind: 'columns', heading: '', noun: 'cups', columns: [1, most, 2].map((low) => ({ label: 'a', amount: { low }, text: `${low}` })) }, colors, 0)
      expect(part.step).toBe(1)
      for (const m of part.marks) expect(m.r).toBeGreaterThan(30)
    }
  })

  test('a long note after a detour takes two lines, not tiny letters', () => {
    const seen = told(story([path([row(25, { from: 0.3, to: 0.6, marker: { text: 'Never edit the schema by hand', when: 'after' } })])]))
    expect([...seen.keys()].some((s) => s.includes('…'))).toBe(false)
    for (const [text, size] of seen) if (/Never|hand/.test(text)) expect(size).toBeGreaterThanOrEqual(26)
  })

  test('the sample tag and the words on the rows', () => {
    const seen = told(story([path([row(20, { caption: 'Wrong file', marker: { text: 'Use the parser', when: 'before' } }), row(9, { caption: 'Wrong test', marker: { text: 'Test added', when: 'after' } })])], { source: 'sample' }))
    for (const text of ['Sample data', 'Dec 3', 'Wrong file', 'Wrong test', 'Test added', 'Context']) expect({ text, large: seen.get(text)! >= 30 }).toEqual({ text, large: true })
  })
})
