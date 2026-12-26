import { describe, expect, test } from 'bun:test'

import { FilmProgress } from './film-progress'

describe('film progress', () => {
  test('says how long it takes in plain words', () => {
    const said: string[] = []
    new FilmProgress((s) => said.push(s), null).start(41, 4)
    expect(said).toEqual(['Saving a 41 s film takes about a minute.'])
    expect(FilmProgress.wait(4, 4)).toBe('less than a minute')
    expect(FilmProgress.wait(41, 1)).toBe('about 4 minutes')
  })

  test('writes each percent once on a terminal and nothing without one', () => {
    const live: string[] = []
    const p = new FilmProgress(() => {}, (s) => live.push(s))
    for (let i = 0; i <= 1000; i++) p.step(i, 1000)
    p.end()
    expect(live.length).toBe(102)
    expect(live[50]).toContain('50%')
    expect(() => new FilmProgress(() => {}, null).step(1, 2)).not.toThrow()
  })
})
