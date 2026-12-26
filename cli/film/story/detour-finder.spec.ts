import { describe, expect, test } from 'bun:test'

import { DetourFinder } from './detour-finder'
import { StoryFixture } from './story-fixture'
import { WorkClock } from './work-clock'

const CALL = { input: 10, output: 5, cache_read: 1000, cache_write: 20 }

describe('WorkClock', () => {
  test('leaves out waits for the user and silences over 5 minutes, and keeps sessions apart', () => {
    const a = new StoryFixture('a').ask('x').work(3).wait(5).work(1).wait(3).ask('y').work(2)
    const b = new StoryFixture('b').ask('x').work(4)
    expect(WorkClock.active([...a.events, ...b.events])).toBe(9 * 60_000)
  })
})

describe('DetourFinder', () => {
  test('runs from the request, past the correction, until the next prompt that is no correction', () => {
    const s = new StoryFixture().ask('first').work(5, CALL).ask('build the page').work(12, CALL).wait(30).ask('no, not like this', 'correction').work(3, CALL).ask('now the footer').work(2, CALL)
    const [d, ...rest] = DetourFinder.find(s.events)
    expect(rest).toEqual([])
    expect([d!.wrong.activeMs, d!.repair.activeMs]).toEqual([12 * 60_000, 3 * 60_000])
    expect(d!.words).toBe('no, not like this')
    expect(d!.wrong.tokens).toEqual({ input: 120, output: 60, cache_read: 12_000, cache_write: 240 })
    expect(d!.repair.tokens.output).toBe(15)
    expect(d!.context).toHaveLength(22)
    expect(d!.from).toBeCloseTo(5 / 21)
    expect(d!.to).toBeCloseTo(19 / 21)
    expect(d!.drop).toBeNull()
  })

  test('a question answered in between is passed over', () => {
    const s = new StoryFixture().ask('build the page').work(6).ask('what is this?').ask('no, wrong', 'correction')
    expect(DetourFinder.find(s.events)[0]!.startId).toBe('s1:0')
  })

  test('talk without work is no detour', () => {
    expect(DetourFinder.find(new StoryFixture().ask('which name?').work(2).ask('no, wrong', 'correction').events)).toEqual([])
  })

  test('corrections in a row are one detour; the words are those of the first', () => {
    const s = new StoryFixture().ask('build').work(6).ask('no, wrong', 'correction').work(4).ask('<task-notification> done').ask('no, still wrong', 'correction').work(2).ask('good, now the menu').work(9)
    const found = DetourFinder.find(s.events)
    expect(found.map((d) => [d.wrong.activeMs / 60_000, d.repair.activeMs / 60_000, d.words])).toEqual([[6, 6, 'no, wrong']])
  })

  test('without a next prompt the repair ends with its task', () => {
    const s = new StoryFixture().ask('build').work(6).ask('no, wrong', 'correction').work(4).work(5, {}, { task_id: 'T-9' })
    expect(DetourFinder.find(s.events)[0]!.repair.activeMs).toBe(4 * 60_000)
  })

  test('two detours share no step', () => {
    const s = new StoryFixture().ask('build').work(6).ask('no, wrong', 'correction').work(4).ask('now the menu').work(5).ask('no, wrong', 'correction').work(1)
    expect(DetourFinder.find(s.events).map((d) => [d.wrong.activeMs / 60_000, d.repair.activeMs / 60_000])).toEqual([[6, 4], [5, 1]])
  })

  test('one written file is work', () => {
    const s = new StoryFixture().ask('specs').work(6).ask('write it all down').work(1, {}, { raw_tool: 'Write' }).ask('no, all of it', 'correction')
    expect(DetourFinder.find(s.events)[0]!.startId).toBe('s1:7')
  })

  test('without token records there is no context line', () => {
    const [d] = DetourFinder.find(new StoryFixture().ask('build').work(6).ask('no, wrong', 'correction').events)
    expect(d!.context).toEqual([])
    expect(d!.from).toBeLessThan(d!.to)
  })

  test('a recorded context loss inside it is the drop', () => {
    const s = new StoryFixture().ask('build').work(4, CALL).add({ event_type: 'context_loss' }).work(4, { cache_read: 300 }).ask('no, wrong', 'correction')
    expect(DetourFinder.find(s.events)[0]!.drop).toBe(4)
  })
})
