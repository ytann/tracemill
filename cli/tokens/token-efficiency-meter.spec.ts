import { expect, test } from 'bun:test'

import type { ProcessEvent } from '../../hooks/process/event'
import { HISTORIES } from './histories.fixture'
import { MadeUpHistory } from './history.fixture'
import type { TokenEfficiency, TokenTally } from './token-efficiency'
import { TokenEfficiencyMeter } from './token-efficiency-meter'

const total = (t: TokenTally): number => TokenEfficiencyMeter.counted(t) + t.aside

for (const [name, make] of Object.entries(HISTORIES)) {
  test(`every token of "${name}" gets the use the definition gives it`, () => {
    const h = make()
    const got = new Map(TokenEfficiencyMeter.sort(h.input()).steps.map((s) => [s.stepId, s.reason ?? s.use]))
    const seen = Object.fromEntries(h.events.map((e) => [e.id, got.get(e.id) ?? '']))
    expect(seen).toEqual(Object.fromEntries(h.expected) as typeof seen)
  })
}

test('the share is reached over counted at least, and reached with unproven over counted at most', () => {
  const r = TokenEfficiencyMeter.measure(new MadeUpHistory()
    .ask('add a label to the map').edit('src/label.ts', 60, 'reached').fail('Edit', 'src/label.ts', 20).commit()
    .ask('add a legend to the map').edit('src/legend.ts', 20, 'unproven').input())
  expect([r.project.low, r.project.high]).toEqual([0.6, 0.8])
  expect(r.goals.map((g) => [g.name, g.from, g.proof, g.low, g.high])).toEqual([['add a label to the map', 'outcome', 'commit', 0.75, 0.75]])
  expect(r.project.worst.map((w) => [w.reason, w.tokens])).toEqual([['failed', 20]])
})

test('with no tokens in the log nothing is measured, and it is never 0', () => {
  const r = TokenEfficiencyMeter.measure(HISTORIES['no tokens recorded']!().input())
  expect([r.project.low, r.project.high, r.tasks]).toEqual([null, null, { total: 1, measured: 0 }])
  expect(TokenEfficiencyMeter.measure({ events: [] }).project.low).toBeNull()
})

test('sessions on one branch are one goal, and two branches are two', () => {
  const goals = TokenEfficiencyMeter.measure(HISTORIES['two features on two branches']!().input()).goals
  expect(goals.map((g) => [g.id, g.taskIds, g.proof])).toEqual([
    ['branch:feat/search', ['s1/T-1', 's3/T-1'], 'commit'],
    ['branch:feat/theme', ['s2/T-1'], null],
  ])
})

test('off-topic work is out of both parts of the share, and the user has the last word', () => {
  const h = HISTORIES['off-topic chat']!()
  const measure = (saved?: { aside?: string[]; keep?: string[] }): TokenEfficiency =>
    TokenEfficiencyMeter.measure({ ...h.input(), saved: { goals: [], aside: saved?.aside ?? [], keep: saved?.keep ?? [] } })
  expect(measure().aside).toEqual([{ taskId: 's1/T-2', name: 'what should I cook tonight with leftover rice', tokens: 600, by: 'rule' }])
  expect(measure().project.low).toBe(1)
  const back = measure({ keep: ['s1/T-2'] })
  expect([back.aside, back.project.tally.reached]).toEqual([[], 871])
  expect(measure({ keep: ['s1/T-2'], aside: ['s1/T-1'] }).aside.map((a) => [a.taskId, a.by])).toEqual([['s1/T-1', 'user']])
})

test('a goal the user named beats the branch and the outcome', () => {
  const h = HISTORIES['two features on two branches']!()
  const r = TokenEfficiencyMeter.measure({ ...h.input(), saved: { goals: [{ name: 'Search', taskIds: ['s1/T-1', 's2/T-1'] }], aside: [], keep: [] } })
  expect(r.goals.map((g) => [g.name, g.from, g.taskIds])).toEqual([['Search', 'user', ['s1/T-1', 's2/T-1']], ['feat/search', 'branch', ['s3/T-1']]])
})

test('a message with several calls is wasted only when every call was', () => {
  const h = new MadeUpHistory().ask('change the map').fail('Edit', 'src/a.ts', 50).edit('src/b.ts', 0, '').commit()
  expect(TokenEfficiencyMeter.measure(h.input()).project.tally.wasted.failed).toBe(0)
})

test('a commit taken back with git revert proves nothing', () => {
  const h = new MadeUpHistory().ask('change the map').edit('src/a.ts', 50, 'unproven').commit().bash('git revert', 9, 'unproven')
  expect(TokenEfficiencyMeter.measure(h.input()).project.tally).toMatchObject({ reached: 0, unproven: 59 })
})

test('a "no" to an idea in a discussion wastes nothing', () => {
  const h = new MadeUpHistory().ask('how do we name the map page').say(70, 'reached').correct('no, that is wrong, shorter').say(30, 'reached').edit('src/map.ts', 10, 'reached').commit()
  expect(TokenEfficiencyMeter.measure(h.input()).project.tally).toMatchObject({ reached: 110, unproven: 0 })
})

test('calls that only look alike because the log is thin are not repeats', () => {
  const h = new MadeUpHistory().ask('change the map')
  for (let i = 0; i < 3; i++) h.step({ raw_tool: 'mcp__browser__click' }, 5, '').bash('python3 fill', 5, '', { file_paths: ['src/map.ts'] }).bash('git log', 5, '', { intent: '' }).bash('git log', 5, '', { intent: '' })
  expect(TokenEfficiencyMeter.measure(h.input()).project.tally.wasted.repeated).toBe(0)
})

test('a follow-up without a word of the project stays in', () => {
  const work = (): MadeUpHistory => new MadeUpHistory().ask('add a label to the map').edit('src/label.ts', 60, '').commit().say(9, '', 'The lookback window is heavy here.')
  for (const text of ['explain the reasoning behind heavy caching', 'is lookback expensive for laptops', 'also mention sponsors somewhere visible', 'did you check this on phones']) {
    expect(TokenEfficiencyMeter.measure(work().ask(text).say(50, '').input()).aside, text).toEqual([])
  }
  expect(TokenEfficiencyMeter.measure(work().ask('recommend a good science fiction novel').say(50, '').input()).aside.length).toBe(1)
})

test('a test run that ended well without a count proves nothing', () => {
  const h = new MadeUpHistory().ask('change the map').edit('src/a.ts', 50, '').bash('bun test', 9, '')
  expect(TokenEfficiencyMeter.measure(h.input()).project.tally).toMatchObject({ reached: 0, unproven: 59 })
})

test('goals and the row of work in no goal add up to the project, whatever the history', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const r = TokenEfficiencyMeter.measure({ events: randomEvents(seed, 120), sessionBranches: { s1: 'feat/x' } })
    const rows = [...r.goals, ...(r.rest ? [r.rest] : [])]
    for (const pick of [(t: TokenTally) => t.reached, (t: TokenTally) => t.unproven, (t: TokenTally) => t.wasted.corrected, TokenEfficiencyMeter.counted]) {
      expect(rows.reduce((sum, g) => sum + pick(g.tally), 0)).toBe(pick(r.project.tally))
    }
    expect(new Set(r.goals.map((g) => g.key)).size).toBe(r.goals.length)
    expect(new Set(r.goals.map((g) => g.name.toLowerCase())).size).toBe(r.goals.length)
  }
})

test('the largest work without a trace is named by what it did, largest first, and the proofs are counted', () => {
  const h = new MadeUpHistory().ask('add a label to the map').edit('src/label.ts', 60, '').tests(3, 0, 5, '').commit()
  for (let i = 1; i <= 6; i++) h.ask(`look into map idea number ${i}`).write(`docs/idea-${i}.md`, i * 10, '')
  h.step({ event_type: 'agent_spawn', raw_tool: 'Agent', agent_id: 'a1', agent_task: 'Compare map libraries' }, 0, '').say(500, '')
  h.events.at(-1)!.actor = { kind: 'subagent', agent_id: 'a1' }
  const r = TokenEfficiencyMeter.measure(h.input())
  expect(r.project.unproven!.map((u) => [u.name, u.tokens])).toEqual([['Compare map libraries', 500], ['work on idea-6.md', 60], ['work on idea-5.md', 50], ['work on idea-4.md', 40], ['work on idea-3.md', 30]])
  expect(r.rest!.unproven!.length).toBe(5)
  expect(r.proofs).toEqual({ commits: 1, countedTestPasses: 1, approvals: 0, marks: 0 })
  expect([r.goals[0]!.since, r.goals[0]!.until]).toEqual([h.events[0]!.ts, h.events[3]!.ts])
  expect(TokenEfficiencyMeter.measure(new MadeUpHistory().ask('add a label').edit('src/a.ts', 5, '').commit().input()).rest).toBeNull()
})

/** a repeatable stream of numbers from 0 to 1 */
function dice(seed: number): () => number {
  let x = seed
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648
    return x / 2147483648
  }
}

function randomEvents(seed: number, n: number): ProcessEvent[] {
  const roll = dice(seed)
  const pick = <T>(list: T[]): T => list[Math.floor(roll() * list.length)]!
  const h = new MadeUpHistory()
  h.in('s0').ask('start the map')
  for (let i = 0; i < n; i++) {
    const tokens = Math.floor(roll() * 900)
    const file = `src/f${Math.floor(roll() * 9)}.ts`
    pick([
      () => h.in(`s${Math.floor(roll() * 4)}`).ask(pick(['build the map', 'what is a good soup for cold evenings', 'why', 'start over with the map'])),
      () => h.correct(pick(['no, wrong', "changed my mind, let's do lists instead", 'use a list instead', "don't stop"])),
      () => h.approve(pick(['yes', 'looks good', 'go'])),
      () => h.read(file, tokens, ''), () => h.edit(file, tokens, ''), () => h.write(file, tokens, ''), () => h.edit(file, 0, ''),
      () => h.fail('Edit', file, tokens), () => h.bash('git status', tokens, ''), () => h.tests(2, roll() > 0.5 ? 1 : 0, tokens, ''),
      () => h.say(tokens, ''), () => h.commit(),
      () => h.step({ event_type: 'agent_spawn', raw_tool: 'Agent', agent_id: `a${i}` }, tokens, ''),
    ])()
  }
  return h.events
}

test('no token is lost or counted twice, whatever the history', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const events = randomEvents(seed, 120)
    const wrote = events.reduce((sum, e) => sum + e.tokens.output, 0)
    const saved = { goals: [{ name: 'Mine', taskIds: ['s1/T-1'] }], aside: ['s2/T-1'], keep: ['s3/T-1'] }
    const r = TokenEfficiencyMeter.measure({ events, saved, sessionBranches: { s1: 'feat/x' }, marks: { 's0/T-1': 'not_done' } })
    expect(total(r.project.tally)).toBe(wrote)
    expect(r.aside.reduce((sum, a) => sum + a.tokens, 0)).toBe(r.project.tally.aside)
    for (const g of [r.project, ...r.goals]) if (g.low !== null) expect(g.low <= g.high! && g.low >= 0 && g.high! <= 1).toBe(true)
  }
})

test('100,000 steps take less than two seconds', () => {
  const events = randomEvents(7, 100_000)
  const start = performance.now()
  TokenEfficiencyMeter.measure({ events })
  expect(performance.now() - start).toBeLessThan(2000)
})
