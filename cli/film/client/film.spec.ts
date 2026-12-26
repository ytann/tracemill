import { describe, expect, test } from 'bun:test'

import { CanvasFixture, type DrawnText } from './canvas-fixture'
import { Film } from './film'
import { FilmStories } from './film-stories-fixture'

const overlaps = (a: DrawnText, b: DrawnText): boolean =>
  a.left < b.right - 1 && b.left < a.right - 1 && Math.abs(a.y - b.y) < Math.min(a.size, b.size) * 0.8

for (const [name, story] of Object.entries(FilmStories.all())) {
  describe(`film: ${name}`, () => {
    const canvas = new CanvasFixture()
    const film = new Film(canvas.context, story)
    const at = (t: number): CanvasFixture => canvas.frame(() => film.render(t))

    test('draws every moment without an error, and text stays apart and on the film', () => {
      for (let t = 0; t < film.end; t += 0.1) {
        const seen = at(t).texts.filter((s) => s.alpha > 0.35)
        for (const s of canvas.texts.filter((s) => s.alpha > 0.08)) {
          const inside = s.left >= 8 && s.right <= 1072 && s.y >= 30 && s.y <= 1342
          if (!inside) throw new Error(`${t.toFixed(1)} s: "${s.text}" leaves the film: ${Math.round(s.left)} to ${Math.round(s.right)}, at ${Math.round(s.y)}`)
        }
        // the glow marks the head of the line: never under the heading, whose cover is solid down to 200, by its own radius, and never below the film
        for (const d of canvas.dots.filter((d) => d.alpha === 0.18)) {
          if (d.y < 225 || d.y > 1330) throw new Error(`${t.toFixed(1)} s: the head of the line is at ${Math.round(d.x)}, ${Math.round(d.y)}`)
        }
        for (const [i, a] of seen.entries()) for (const b of seen.slice(i + 1)) {
          if (overlaps(a, b)) throw new Error(`${t.toFixed(1)} s: "${a.text}" runs into "${b.text}"`)
        }
      }
    })

    test('a finished scene stays long enough to read, unless the story sets how long', () => {
      for (const [i, { part, start, length }] of film.parts.entries()) {
        const { kind, hold } = story.scenes[i]!
        if (hold !== undefined) continue
        const read = (t: number): string => at(t).texts.filter((s) => s.alpha > 0.6 && s.text !== 'Sample data').map((s) => s.text).join(' ')
        const words = (s: string): number => s.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length
        const all = read(start + part.full)
        let from = start + part.full
        while (from > start && read(from - 0.05) === all) from -= 0.05
        // what stood there half a second earlier is being read already
        const late = words(all) - words(read(Math.max(0, from - 0.5)))
        const stays = Number((start + length - from).toFixed(2))
        const need = kind === 'path' || film.end > 44.9 ? 1.5 : Math.min(4, 1.5 + 0.12 * late)
        expect({ kind, late, stays, enough: stays >= need - 0.1 }).toEqual({ kind, late, stays, enough: true })
      }
    })

    test('is 45 seconds or less when the story sets no hold and has up to 6 scenes', () => {
      if (story.scenes.length > 6 || story.scenes.some((s) => s.hold !== undefined)) return
      expect(film.end).toBeLessThanOrEqual(45.001)
    })

    test('a frame depends on its time only', () => {
      const t = film.end * 0.61
      const first = [...at(t).calls]
      at(film.end * 0.2)
      at(film.end * 0.95)
      expect(at(t).calls).toEqual(first)
      expect(new Film(new CanvasFixture().context, story).end).toBe(film.end)
    })

    test('the end is the beginning', () => {
      const visible = (t: number): string[] => [...new Set(at(t).dots.filter((d) => d.r > 1 && d.alpha > 0.05 && d.x > -40 && d.x < 1120)
        .map((d) => `${Math.round(d.x)} ${Math.round(d.y)} ${d.color}`))].sort()
      const start = visible(0)
      const end = visible(film.end - 1 / 600)
      expect(end.filter((d) => !start.includes(d))).toEqual([])
      expect(start.filter((d) => !end.includes(d))).toEqual([])
    })

    test('no more than about 2,500 dots', () => {
      for (const { part } of film.parts) expect(part.marks.length).toBeLessThanOrEqual(2600)
    })
  })
}

describe('film', () => {
  test('sample data is named on every frame, other data never', () => {
    const canvas = new CanvasFixture()
    const { one, full } = FilmStories.all()
    const sample = new Film(canvas.context, one!)
    for (let t = 0; t < sample.end; t += 1) expect(canvas.frame(() => sample.render(t)).texts.some((s) => s.text === 'Sample data')).toBe(true)
    const own = new Film(canvas.context, full!)
    expect(canvas.frame(() => own.render(3)).texts.some((s) => s.text === 'Sample data')).toBe(false)
  })

  test('scenes follow the pacing of the film it was made after', () => {
    const film = new Film(new CanvasFixture().context, FilmStories.all().full!)
    expect(film.end).toBeGreaterThan(40)
    expect(film.end).toBeLessThan(42.5)
    expect(film.parts.slice(1).map((p) => Number(p.length.toFixed(1)))).toEqual([3, 3.4, 3, 4.2, 3.4])
  })

  test('the longest holds are shortened first, none under 1.5 s, and a hold the story sets is kept', () => {
    const full = FilmStories.all().full!
    const rows = Array.from({ length: 3 }, () => FilmStories.row(30, { marker: { text: 'Rule', when: 'before' } }))
    const scenes = [FilmStories.path(rows), ...full.scenes.slice(1)].map((s) => ({ ...s, hold: undefined }))
    const film = new Film(new CanvasFixture().context, FilmStories.story(scenes, { period: 'December' }))
    const holds = film.parts.slice(1).map((p) => p.part.hold)
    expect(film.end).toBeLessThanOrEqual(45.001)
    for (const h of holds) expect(h.seconds).toBeGreaterThanOrEqual(1.5)
    const free = new Film(new CanvasFixture().context, FilmStories.story(scenes.slice(1)))
    for (const [i, p] of free.parts.entries()) expect(p.part.hold.seconds).toBeGreaterThanOrEqual(holds[i]!.seconds)
    // four rows, an instruction, a fall and a title leave nothing to shorten: the path keeps its pacing, so this one runs over
    const heavy = new Film(new CanvasFixture().context, FilmStories.story([FilmStories.path([...rows, rows[0]!]), ...scenes.slice(1)], { period: 'December' }))
    for (const p of heavy.parts) expect(p.part.hold.seconds).toBeCloseTo(p.part.hold.least)
    expect(heavy.end).toBeLessThan(45.5)
    const kept = new Film(new CanvasFixture().context, FilmStories.story(scenes.map((s, i) => (i === 3 ? { ...s, hold: 6 } : s))))
    expect(kept.parts[3]!.part.hold.seconds).toBe(6)
  })

  test('four labels under columns can be read for 2.5 s or more', () => {
    const film = new Film(new CanvasFixture().context, FilmStories.all().cups!)
    // the last label is there at 2.15 s
    expect(film.parts[0]!.length - 2.15).toBeGreaterThanOrEqual(2.5)
  })

  test('a row without measured context says so', () => {
    const canvas = new CanvasFixture()
    const film = new Film(canvas.context, FilmStories.story([FilmStories.path([FilmStories.row(20), FilmStories.row(9, { context: [] })])]))
    expect(canvas.frame(() => film.render(film.poster)).texts.map((s) => s.text)).toContain('Context not measured')
  })

  test('rows that do not fit are counted on the film', () => {
    const canvas = new CanvasFixture()
    const film = new Film(canvas.context, FilmStories.all().sixty!)
    expect(canvas.frame(() => film.render(film.poster)).texts.map((s) => s.text)).toContain('56 more not drawn')
  })
})
