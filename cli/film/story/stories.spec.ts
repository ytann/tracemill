import { describe, expect, test } from 'bun:test'

import type { ProcessEvent } from '../../../hooks/process/event'
import type { GoalTokens, TokenEfficiency } from '../../tokens/token-efficiency'
import type { FilmScene, FilmStory } from '../film-story'
import { OwnLines } from '../own-lines'
import { DetourStory } from './detour-story'
import { FilmStoryCheck } from './film-story-check'
import { FilmDemo } from './film-demo'
import { MinuteDots } from './minute-dots'
import { MistakeNames } from './mistake-names'
import { MistakeStory } from './mistake-story'
import { PercentParts } from './percent-parts'
import { StoryAgreement } from './story-agreement'
import type { StoryDraft, StoryInput } from './story-draft'
import { StoryFixture } from './story-fixture'
import { StoryLog } from './story-log'
import { StoryWords } from './story-words'
import { TokenStory } from './token-story'

const CALL = { input: 10, output: 500, cache_read: 100_000, cache_write: 2000 }
const input = (events: ProcessEvent[]): StoryInput => ({ caseName: 'shop', events, source: 'logs' })
const storyOf = (d: StoryDraft): FilmStory => {
  if (d.story === null) throw new Error(d.reason)
  expect(FilmStoryCheck.problem(d.story)).toBeNull()
  return d.story
}
const scene = <K extends FilmScene['kind']>(s: FilmStory, kind: K): Extract<FilmScene, { kind: K }> => s.scenes.find((x) => x.kind === kind) as Extract<FilmScene, { kind: K }>
const kinds = (s: FilmStory): string[] => s.scenes.map((x) => x.kind)

describe('DetourStory', () => {
  const four = (): StoryFixture => {
    const s = new StoryFixture()
    for (const n of [4, 20, 8, 12]) s.ask('build it').work(n, CALL).ask(`no, wrong after ${n}`, 'correction').work(3, CALL)
    return s
  }

  test('the largest three first, then all, time, tokens and the whole', () => {
    const s = storyOf(DetourStory.make(input(four().ask('now the menu').work(9).events)))
    expect(kinds(s)).toEqual(['path', 'count', 'grid', 'split', 'field'])
    expect(scene(s, 'path').rows.map((r) => r.minutes)).toEqual([23, 15, 11])
    expect(scene(s, 'path').rows[0]!.caption).toBe('“no, wrong after 20”')
    expect(scene(s, 'count')).toMatchObject({ total: 4, sizes: [23, 15, 11, 7] })
    expect(scene(s, 'grid').amount).toEqual({ low: 56 })
    expect(scene(s, 'grid').figure).toEqual({ value: '56 min', sub: '44 min before the correction, 12 min after it' })
    expect(scene(s, 'field')).toMatchObject({ part: { low: 56 }, whole: 65 })
    expect(s.covers).toContain('until work is back on plan')
  })

  test('scenes without data are left out, never drawn as 0', () => {
    const s = storyOf(DetourStory.make(input(new StoryFixture().ask('build').work(9).ask('no, wrong', 'correction').events)))
    expect(kinds(s)).toEqual(['path', 'grid'])
    expect(s.covers).toContain('Context size was not measured')
  })

  test('a detour without times is counted, not timed', () => {
    const s = four()
    s.ask('build')
    for (let i = 0; i < 4; i++) s.wait(9).add({})
    s.ask('no, wrong', 'correction')
    const c = scene(storyOf(DetourStory.make(input(s.events))), 'count')
    expect([c.total, c.sizes.length, c.figure!.sub]).toEqual([5, 4, 'detours you corrected, 4 with a time'])
  })

  test('says what it covers, which words were typed and what a detour is', () => {
    const s = storyOf(DetourStory.make(input(four().events)))
    expect(s.period).toBe('5 December, 4 tasks')
    expect(s.logText).toEqual(['no, wrong after 20', 'no, wrong after 12', 'no, wrong after 8'])
    expect(scene(s, 'count').figure!.sub).toBe('detours, each with a correction from you')
    expect(scene(s, 'path').opening!.leave!.unit).toContain('a detour:')
  })

  test('a detour that ends its session does not say work went on', () => {
    const s = storyOf(DetourStory.make(input(new StoryFixture().ask('x').work(9, CALL).ask('build it').work(9, CALL).ask('no, wrong', 'correction').work(3, CALL).events)))
    expect(scene(s, 'path').rows[0]!.to).toBe(1)
    expect(scene(s, 'path').opening!.back!.heading).toBe('The detour ends')
    expect(s.covers).toContain('only finish the line')
  })

  test('too little, or no detour, gives a reason', () => {
    expect(DetourStory.make(input(new StoryFixture().ask('build').work(3).ask('no, wrong', 'correction').events))).toEqual({ story: null, reason: 'Too little to tell in shop: 1 detour, 3 minutes in all.' })
    expect(DetourStory.make(input(new StoryFixture().ask('x').work(9).events))).toMatchObject({ story: null, reason: expect.stringContaining('No detours') })
  })

  test('60 detours', () => {
    const s = new StoryFixture()
    for (let i = 0; i < 60; i++) s.ask('build').work(5, CALL).ask('no, wrong', 'correction')
    expect(scene(storyOf(DetourStory.make(input(s.events))), 'count').total).toBe(60)
  })
})

describe('a percent is worked out from the numbers shown', () => {
  test('26 of 337 is 7.7%', () => {
    const s = new StoryFixture().ask('build').work(26, CALL, {}).ask('no, wrong', 'correction').ask('now the rest').work(311)
    // seconds that round away would make it 7.8%
    for (const e of s.events.slice(27)) e.ts += 20_000
    const f = scene(storyOf(DetourStory.make(input(s.events))), 'field')
    expect([f.part.low, f.whole, f.figure!.value]).toEqual([26, 337, '7.7%'])
  })
})

describe('MistakeStory', () => {
  const fail = { outcome: { status: 'fail' as const } }

  test('only mistakes that came back, inside all steps', () => {
    const s = new StoryFixture().ask('a').work(3, {}, fail).work(5).ask('b').work(2, {}, fail).ask('c').work(1, {}, { ...fail, raw_tool: 'Write' })
    const story = storyOf(MistakeStory.make(input(s.events)))
    expect(kinds(story)).toEqual(['columns', 'count', 'field'])
    expect(scene(story, 'count')).toMatchObject({ total: 1, sizes: [5] })
    expect(scene(story, 'field')).toMatchObject({ part: { low: 5 }, whole: 11 })
  })

  test('steps that read the same are one mistake; 2 dots are no film', () => {
    const slow = { ...fail, error_kind: 'timeout' as const }
    const both = (s: StoryFixture): StoryFixture => s.work(2, {}, { ...slow, raw_tool: 'mcp__maps__find' }).work(1, {}, { ...slow, raw_tool: 'mcp__maps__route' })
    const story = storyOf(MistakeStory.make(input(both(both(new StoryFixture().ask('a')).ask('b')).work(9).events)))
    expect(scene(story, 'count')).toMatchObject({ total: 1, sizes: [6] })
    expect(scene(story, 'columns')).toMatchObject({ noun: 'times', columns: [{ label: 'Maps took too long', amount: { low: 6 }, text: '6 times' }] })
    const two = new StoryFixture().ask('a').work(1, {}, fail).ask('b').work(1, {}, fail).work(9)
    expect(MistakeStory.make(input(two.events))).toEqual({ story: null, reason: 'Too little to tell in shop: 1 repeated mistake, 2 times in all.' })
  })

  test('none', () => expect(MistakeStory.make(input(new StoryFixture().ask('a').work(3).events)).story).toBeNull())
})

describe('TokenStory', () => {
  const goal = (name: string, from: GoalTokens['from'], reached: number, unproven: number, failed: number): GoalTokens => {
    const counted = reached + unproven + failed
    return { id: name, name, from, proof: 'commit', tally: { reached, unproven, aside: 0, wasted: { failed, repeated: 0, redone: 0, corrected: 0, dropped: 0 } }, low: counted ? reached / counted : null, high: counted ? (reached + unproven) / counted : null, taskIds: [], worst: [] }
  }
  const efficiency = (project: GoalTokens, goals: GoalTokens[] = []): TokenEfficiency => ({ method: 1, project, goals, aside: [], tasks: { total: 9, measured: 7 } })
  const events = new StoryFixture().ask('a').work(2).events

  const two = [goal('feature/cart', 'branch', 3000, 500, 500), goal('add a cart', 'outcome', 1000, 500, 0)]

  test('leads with what is proven; waste is only what is known to be waste', () => {
    const s = storyOf(TokenStory.make(input(events), efficiency(goal('all', 'outcome', 2800, 6900, 300), two)))
    expect(kinds(s)).toEqual(['split', 'columns', 'columns'])
    expect(scene(s, 'split').figure).toEqual({ value: '28%', sub: 'of 10k output tokens traced to a commit, passing tests or your approval' })
    expect(scene(s, 'split').parts.map((p) => [p.label, p.percent])).toEqual([['Traced to a result', 28], ['No trace to a result', 69], ['Known waste', 3]])
    expect(s.scenes[2]).toMatchObject({ columns: [{ amount: { low: 300 } }], figure: { value: '3%', sub: 'known waste. No trace is not waste: the log does not say' } })
    expect(JSON.stringify(s)).not.toMatch(/28 to|97%/)
    expect(s.period).toBe('5 December, 9 tasks')
  })

  test('a goal is as high as its number, and the words of a prompt are no name', () => {
    const s = storyOf(TokenStory.make(input(events), efficiency(goal('all', 'outcome', 4000, 1000, 0), two)))
    expect(scene(s, 'columns')).toMatchObject({ noun: 'output tokens', columns: [{ label: 'feature/cart', amount: { low: 3000 }, text: '3k' }, { label: 'Goal 2', amount: { low: 1000 }, text: '1k' }] })
    expect(s.logText).toEqual(['add a cart'])
    expect(JSON.stringify(s.scenes)).not.toContain('add a cart')
    expect(scene(s, 'split').unit).toBe('1 dot = 1% of the output tokens, 7 of 9 tasks had tokens recorded · no trace is not waste: the log does not say')
    expect(kinds(s)).toEqual(['split', 'columns'])
  })

  test('nothing traced is 0%, not left out', () => expect(scene(storyOf(TokenStory.make(input(events), efficiency(goal('all', 'outcome', 0, 900, 100)))), 'split').figure!.value).toBe('0%'))

  test('one task is too little', () => expect(TokenStory.make(input(events), { ...efficiency(goal('all', 'outcome', 5, 5, 0)), tasks: { total: 1, measured: 1 } })).toMatchObject({ reason: expect.stringContaining('Too little to tell') }))

  test('nothing counted is not measured', () => expect(TokenStory.make(input(events), efficiency(goal('all', 'outcome', 0, 0, 0)))).toMatchObject({ story: null, reason: expect.stringContaining('not measured') }))
})

describe('PercentParts', () => {
  const of = (...n: number[]) => PercentParts.of(n.map((amount, i) => ({ label: `p${i}`, amount, tone: 'good' as const })))
  const parts = (...n: number[]) => of(...n).parts
  test.each([[[1, 1, 1]], [[9999, 1]], [[1_000_000, 1, 1, 1]], [[995, 5]], [[5]], [[33.4, 33.3, 33.3]]])('%p adds up to 100', (n) => {
    expect(parts(...n).reduce((s, p) => s + p.percent, 0)).toBe(100)
    expect(parts(...n).every((p) => p.percent > 0)).toBe(true)
  })
  test('small shares become one Other with its true number, or are named as left out', () => {
    expect(parts(970, 9, 9, 0)).toEqual([{ label: 'p0', percent: 98, tone: 'good' }, { label: 'Other', percent: 2, tone: 'neutral' }])
    expect(of(9999, 1)).toEqual({ parts: [{ label: 'p0', percent: 100, tone: 'good' }], left: ['p1'] })
    expect(PercentParts.note(['Input'])).toEqual(['Under 1% and not drawn: input.'])
  })
})

describe('StoryWords', () => {
  test('a caption is redacted before it is cut', () => {
    const c = StoryWords.caption(`no, the key is sk-${'a'.repeat(80)} and it is wrong`)
    expect(c).toContain('[redacted]')
    expect(c).not.toContain('aaaa')
    expect(Array.from(StoryWords.caption('x'.repeat(200))).length).toBeLessThanOrEqual(60)
  })
  test('a dot is named only where the player will not scale it', () => {
    expect(StoryWords.circles('detour', 'minute', [4, 9])).toBe('1 circle = 1 detour, 1 dot = 1 minute')
    expect(StoryWords.circles('detour', 'minute', [400])).toBe('1 circle = 1 detour')
  })
  test('the line under the title', () => {
    const at = (...d: [number, number, number][]): ProcessEvent[] => d.map(([y, m, n]) => new StoryFixture('s', new Date(y, m - 1, n, 12).getTime()).add({}).events[0]!)
    expect(StoryWords.span(at([2026, 12, 15], [2026, 12, 23]), 68)).toBe('15 to 23 December, 68 tasks')
    expect(StoryWords.span(at([2026, 11, 28], [2026, 12, 3]), 1)).toBe('28 November to 3 December, 1 task')
    expect(StoryWords.span(at([2026, 12, 28], [2027, 1, 3]), 2)).toBe('28 December 2026 to 3 January 2027, 2 tasks')
  })
  test('sizes and shares', () => {
    expect([950, 1500, 23_100, 999_700, 4_200_000].map((n) => StoryWords.size(n))).toEqual(['950', '1.5k', '23k', '1M', '4.2M'])
    expect(StoryWords.share(1, 5000)).toBe('under 0.1%')
  })
})

describe('MinuteDots', () => {
  test('parts add up to the rounded total; under a minute is still 1', () => {
    expect(MinuteDots.of([9.5, 2.3, 1.1].map((m) => m * 60_000))).toEqual([10, 2, 1])
    expect(MinuteDots.of([0.2, 0.2].map((m) => m * 60_000))).toEqual([1, 1])
  })
})

describe('FilmDemo', () => {
  test('its film has every scene, a context cut and no number of a real log', () => {
    const demo = FilmDemo.build()
    const s = storyOf(DetourStory.make({ caseName: demo.caseName, events: demo.events, source: 'sample' }))
    expect(kinds(s)).toEqual(['path', 'count', 'grid', 'split', 'field'])
    expect(scene(s, 'path').rows.map((r) => r.minutes)).toEqual([41, 24, 17])
    expect(scene(s, 'path').opening!.drop).toBeDefined()
  })
})

describe('StoryLog', () => {
  test('a resumed session is counted once, and a task needs work in it', () => {
    const old = new StoryFixture('s1').ask('a').work(3).ask('b').work(2)
    const copy = old.events.map((e) => ({ ...e, id: e.id.replace('s1', 's2'), session_id: 's2' }))
    const more = new StoryFixture('s2', copy.at(-1)!.ts).ask('hello')
    const once = StoryLog.once([...old.events, ...copy, ...more.events.map((e) => ({ ...e, id: `s2:x${e.id}`, task_id: 'T-9' }))])
    expect(once.length).toBe(old.events.length + 1)
    expect(StoryLog.tasks(once)).toBe(2)
  })
})

describe('MistakeNames', () => {
  test.each([
    ['tool_error|mcp__penpot__execute_code||||timeout', 'tool_error', 'Penpot took too long'],
    ['failed|Bash|git|commit|', 'failed', 'git commit failed'],
    ['failed|Bash|cat||', 'failed', 'cat command failed'],
    ['failed|Bash|python3|||not_found', 'failed', 'python3: file not found'],
    ['failed|Bash|cat|||tests_failed', 'failed', 'Tests failed'],
    ['failed|Write|||ts', 'failed', 'Writing .ts failed'],
    ['denied|', 'denied', 'A step was denied'],
    ['failed|Bash|git|cherry-pick||conflict', 'failed', 'git: merge conflict'],
    ['failed|a_tool_with_a_very_long_name||||network', 'failed', 'No connection'],
  ] as const)('%s', (signature, kind, name) => expect(MistakeNames.of({ signature, kind })).toBe(name))
})

describe('StoryAgreement', () => {
  const made = (): FilmStory => storyOf(DetourStory.make(input(new StoryFixture().ask('a').work(20, CALL).ask('no, wrong', 'correction').ask('b').work(9, CALL).ask('no, wrong', 'correction').ask('c').work(4, CALL).ask('no, wrong', 'correction').ask('d').work(40).events)))
  const change = (f: (s: FilmStory) => void): string => {
    const s = made()
    f(s)
    return StoryAgreement.notes(s).join('\n')
  }
  test('a story as made agrees, also with parts under a minute', () => {
    expect(StoryAgreement.notes(made())).toEqual([])
    const demo = FilmDemo.build()
    for (const make of [DetourStory, MistakeStory]) expect(StoryAgreement.notes(storyOf(make.make({ caseName: 'x', events: demo.events, source: 'sample' })))).toEqual([])
  })
  test('a line taken out, a size, a time or a figure changed', () => {
    expect(change((s) => scene(s, 'path').rows.pop())).toContain('scenes[0].rows has 2 lines, but scenes[1].total is 3')
    expect(change((s) => { scene(s, 'count').sizes[0] = 50 })).toMatch(/minutes is 20.*\n.*sizes add up to 63, but scenes\[2\].amount is 33/)
    expect(change((s) => { scene(s, 'grid').figure!.value = '99 min' })).toContain('scenes[2].figure.value says "99 min", but scenes[2].amount is 33')
    expect(change((s) => { scene(s, 'field').figure!.value = '80%' })).toContain('says "80%", but 33 of')
    expect(change((s) => { scene(s, 'count').figure!.value = '7' })).toContain('says "7"')
  })
  test('rounded, ranged and other texts are left alone', () => {
    const columns = (text: string, low: number, high?: number): string[] => StoryAgreement.notes({ v: 1, title: 't', source: 'own', covers: '', scenes: [{ kind: 'columns', heading: 'h', noun: 'minutes', columns: [{ label: 'a', amount: { low, ...(high === undefined ? {} : { high }) }, text }] }] })
    for (const [text, low] of [['1.7M', 1_701_530], ['5.6 hours', 337], ['$4', 4], ['a lot', 9], ['1,200', 1200]] as const) expect(columns(text, low)).toEqual([])
    expect(columns('$27 to 47', 27, 47)).toEqual([])
    expect(columns('1.9M', 1_701_530)).toHaveLength(1)
  })
})

describe('OwnLines', () => {
  test('knows every line the story makers write', () => {
    const demo = FilmDemo.build()
    const sick = new StoryFixture().ask('build').work(300, CALL).ask('no, wrong', 'correction')
    for (let i = 0; i < 4; i++) sick.wait(9).add({})
    sick.ask('no, wrong', 'correction')
    const quiet = new StoryFixture('s1', new Date(2026, 10, 28, 12).getTime()).ask('a').work(9).ask('no, wrong', 'correction').wait(60 * 24 * 60).ask('b').work(9).ask('no, wrong', 'correction')
    const fail = { outcome: { status: 'fail' as const } }
    const bad = new StoryFixture().ask('a').work(3, {}, fail).add({ event_type: 'friction', friction_kind: 'permission_denial' }).ask('b').work(3, {}, fail).add({ event_type: 'friction', friction_kind: 'permission_denial' }).work(9)
    const waste = { failed: 5, repeated: 1, redone: 2, corrected: 9, dropped: 3 }
    const tally = (reached: number, unproven: number, wasted: typeof waste, aside = 0): GoalTokens => ({ id: 'g', name: 'main', from: 'branch', proof: null, tally: { reached, unproven, wasted, aside }, low: 0, high: 0, taskIds: [], worst: [] })
    const none = { failed: 0, repeated: 0, redone: 0, corrected: 0, dropped: 0 }
    const e = (project: GoalTokens, total: number): TokenEfficiency => ({ method: 1, project, goals: [tally(9, 9, none), { ...tally(5, 5, none), from: 'outcome' }], aside: [], tasks: { total, measured: 9 } })
    const stories = [demo.events, sick.events, quiet.events, bad.events].flatMap((events) => [DetourStory, MistakeStory].map((m) => m.make({ caseName: 'my shop', events, source: 'logs' })))
    stories.push(TokenStory.make(input(quiet.events), e(tally(5000, 9000, waste, 1500), 12)), TokenStory.make(input(demo.events), e(tally(5000, 9, none), 9)))
    const names: string[] = []
    let seen = 0
    for (const d of stories) {
      if (d.story === null) continue
      seen++
      const s = d.story
      const mistakes = s.title.startsWith('Repeated')
      const said = s.scenes.flatMap((x) => [x.heading, x.unit, x.figure?.sub, x.figure?.value, ...('noun' in x ? [x.noun] : []),
        ...(x.kind === 'path' ? [...x.rows.map((r) => r.label), ...Object.values(x.opening ?? {}).flatMap((o) => [o.heading, o.unit])] : []),
        ...(x.kind === 'split' ? x.parts.map((p) => p.label) : []), ...(x.kind === 'columns' ? x.columns.flatMap((c) => [c.text, ...(mistakes || c.label === 'main' ? [] : [c.label])]) : [])])
      for (const line of [s.title, s.period, ...OwnLines.sentences(s.covers), ...said]) if (line !== undefined && OwnLines.name(line) === null) names.push(line)
    }
    expect(names).toEqual([])
    expect(seen).toBeGreaterThan(6)
  })
})
