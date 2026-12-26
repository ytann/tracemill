import { describe, expect, test } from 'bun:test'

import { ColumnsPart } from './columns-part'
import { Counting } from './counting'
import { CountPart } from './count-part'
import { DotScale } from './dot-scale'
import { FieldPart } from './field-part'
import { FilmStories } from './film-stories-fixture'
import { GridPart } from './grid-part'
import { Palette } from './palette'
import { PathPart } from './path-part'
import { SplitPart } from './split-part'
import { TextFit } from './text-fit'
import { UnitLine } from './unit-line'
import { VideoSaver } from './video-saver'
import { Warp } from './warp'

const colors = new Palette()

describe('Warp', () => {
  test('passes its knots, never runs backwards, and filmAt undoes at', () => {
    const warp = new Warp([[0, 0], [2, 0.5], [4, 3], [6, 3.2], [8, 6]])
    expect(warp.at(4)).toBeCloseTo(3)
    expect(warp.at(10)).toBeCloseTo(8)
    for (let t = 0; t < 9; t += 0.05) expect(warp.at(t + 0.05)).toBeGreaterThanOrEqual(warp.at(t))
    expect(warp.at(warp.filmAt(3.1))).toBeCloseTo(3.1)
  })
})

describe('DotScale and UnitLine', () => {
  test('minutes grow in steps people use', () => {
    expect(DotScale.step(55, 60, { minutes: true })).toBe(1)
    expect(DotScale.step(300, 60, { minutes: true })).toBe(5)
    expect(DotScale.step(60_000, 2500, { minutes: true })).toBe(30)
  })

  test('other amounts grow in 1, 2, 5; amounts under one are still drawn', () => {
    expect(DotScale.step(72e6, 400)).toBe(200_000)
    expect(DotScale.step(0.42, 200)).toBeLessThan(0.05)
    expect(DotScale.dots(0, 1)).toBe(0)
    expect(DotScale.dots(0.2, 1)).toBe(1)
  })

  test("the story's own step is kept when it is large enough", () => {
    expect(DotScale.step(500, 400, { minutes: true, declared: 5 })).toBe(5)
    expect(DotScale.step(5000, 400, { minutes: true, declared: 5 })).toBe(15)
  })

  test('the unit line always states the step in use', () => {
    expect(UnitLine.write(undefined, 1, 'minutes')).toBe('1 dot = 1 minute')
    expect(UnitLine.write(undefined, 60, 'minutes')).toBe('1 dot = 1 hour')
    expect(UnitLine.write('1 dot = 1 minute, active time', 5, 'minutes')).toBe('1 dot = 5 minutes, active time')
    expect(UnitLine.write('1 dot = $1, list price', 10, '')).toBe('1 dot = $10, list price')
    expect(UnitLine.write('1 dot = 1 minute', 1, 'minutes')).toBe('1 dot = 1 minute')
    expect(UnitLine.write('green = on plan', 5, 'minutes')).toBe('green = on plan · 1 dot = 5 minutes')
    expect(UnitLine.write('1 dot = 1M tokens', 2, 'tokens')).toBe('1 dot = 2M tokens')
  })
})

describe('TextFit', () => {
  const fit = new TextFit((s, size) => [...s].length * size * 0.5)
  test('shrinks first, then cuts', () => {
    expect(fit.fit('short', 50, 600, 1000, 30)).toEqual({ text: 'short', size: 50 })
    expect(fit.fit('x'.repeat(50), 50, 600, 1000, 30)).toEqual({ text: 'x'.repeat(50), size: 40 })
    const cut = fit.fit('x'.repeat(500), 50, 600, 1000, 30)
    expect(cut.size).toBe(30)
    expect(cut.text.endsWith('…')).toBe(true)
    expect([...cut.text].length * 15).toBeLessThanOrEqual(1000)
  })
})

describe('layouts', () => {
  const apart = (marks: { x: number; y: number; r: number }[]): boolean => marks.every((a, i) => marks.slice(i + 1).every((b) => Math.hypot(a.x - b.x, a.y - b.y) > (a.r + b.r) * 0.9))

  test('grid, split, columns, count and field keep their dots apart and on the film', () => {
    const { full, noPath, sixty, longWords } = FilmStories.all()
    for (const story of [full!, noPath!, sixty!, longWords!]) for (const s of story.scenes) {
      const part = s.kind === 'grid' ? new GridPart(s, colors) : s.kind === 'split' ? new SplitPart(s, colors) : s.kind === 'columns' ? new ColumnsPart(s, colors, 100)
        : s.kind === 'count' ? new CountPart(s, colors, true) : s.kind === 'field' ? new FieldPart(s, colors, 100) : null
      if (!part) continue
      expect({ kind: s.kind, apart: part.marks.length > 1000 || apart(part.marks) }).toEqual({ kind: s.kind, apart: true })
      for (const m of part.marks) expect(m.x > 20 && m.x < 1060 && m.y > 190 && m.y < 1120).toBe(true)
    }
  })

  test('a range is solid up to low and light up to high', () => {
    const grid = new GridPart({ kind: 'grid', heading: '', amount: { low: 60, high: 100 }, noun: 'minutes' }, colors)
    expect(grid.marks.filter((m) => m.c === colors.bad).length).toBe(60)
    expect(grid.marks.filter((m) => m.c === colors.badLight).length).toBe(40)
  })

  test('shares always add up to their rounded total', () => {
    expect(SplitPart.share([33.3, 33.3, 33.4])).toEqual([33, 33, 34])
    expect(SplitPart.share([50, 60]).reduce((a, b) => a + b)).toBe(100)
    expect(SplitPart.share([99.8, 0.2])).toEqual([100, 0])
  })

  test('detour dots do not run into each other, however long the detour', () => {
    const { fiveHours, sixty } = FilmStories.all()
    for (const story of [fiveHours!, sixty!]) {
      const part = new PathPart(story.scenes[0] as never, colors)
      expect(part.step).toBeGreaterThan(1)
      for (const line of part.lines) for (let i = 1; i < line.loop.length; i++) {
        expect(Math.hypot(line.loop[i]!.x - line.loop[i - 1]!.x, line.loop[i]!.y - line.loop[i - 1]!.y)).toBeGreaterThan(10)
      }
    }
  })

  test('a figure counts up and ends on its exact text', () => {
    expect(Counting.at('60–100', 0.5)).toBe('30–50')
    expect(Counting.at('1,281 min', 0.5)).toBe('641 min')
    expect(Counting.at('$1.10', 1)).toBe('$1.10')
  })
})

describe('Palette', () => {
  test('takes hex colours and leaves out what it cannot blend', () => {
    const p = new Palette({ page: '#111', bad: 'red' })
    expect(p.page).toBe('#111111')
    expect(p.bad).toBe('#C8432B')
  })
})

describe('VideoSaver', () => {
  test('prefers mp4, falls back to webm, and says when neither works', () => {
    expect(VideoSaver.type(() => true)).toStartWith('video/mp4')
    expect(VideoSaver.type((t) => t.includes('webm'))).toStartWith('video/webm')
    expect(VideoSaver.type(() => false)).toBeNull()
  })
})
