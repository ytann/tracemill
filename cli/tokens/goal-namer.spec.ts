import { expect, test } from 'bun:test'

import { MadeUpHistory } from './history.fixture'
import type { GoalTokens } from './token-efficiency'
import { TokenEfficiencyMeter } from './token-efficiency-meter'
import { TokenWords } from './token-words'

const goals = (h: MadeUpHistory): GoalTokens[] => TokenEfficiencyMeter.measure(h.input()).goals.sort((a, b) => a.since! - b.since!)
const names = (h: MadeUpHistory): string[] => goals(h).map((g) => g.name)
const DAY = 86_400_000
const later = (h: MadeUpHistory, from: number, ms: number): MadeUpHistory => {
  h.events.slice(from).forEach((e) => { e.ts += ms })
  return h
}
const summary = 'This session is being continued from a previous conversation that ran out of context.'

test('a task the recorder started goes on with the goal before it, and so does one started with "go"', () => {
  const h = new MadeUpHistory().ask('build the invoice page').edit('src/a.ts', 50, '').commit()
    .ask(summary).edit('src/b.ts', 40, '').commit()
    .ask('go').edit('src/c.ts', 30, '').commit()
    .ask('<task-notification> <task-id>a1</task-id>').edit('src/d.ts', 20, '')
    .ask('add a dark theme').edit('src/e.ts', 10, '').commit()
  expect(goals(h).map((g) => [g.key, g.name, g.taskIds.length])).toEqual([['g1', 'build the invoice page', 4], ['g2', 'add a dark theme', 1]])
})

test('a goal takes the first request that says something', () => {
  expect(names(new MadeUpHistory().ask('go').edit('src/a.ts', 5, '').ask('A').ask('build the invoice page').edit('src/a.ts', 50, '').commit())).toEqual(['build the invoice page'])
})

test('without a request it is called after a commit that built something, else after the files changed most, with its date', () => {
  const work = (): MadeUpHistory => new MadeUpHistory().ask(summary).edit('/work/shop/src/report-shell.ts', 9, '').edit('/work/shop/src/report-shell.ts', 9, '').edit('/work/shop/src/page.ts', 9, '')
  const day = TokenWords.day(work().events[0]!.ts)
  const commit = (intent: string) => ({ event_type: 'commit' as const, commit_sha: 'abc1234', intent })
  expect(names(work().step(commit('docs: plan approved, build started'), 0, '').edit('src/x.ts', 1, '').step(commit('feat: invoice page with totals'), 0, ''))).toEqual([`feat: invoice page with totals, ${day}`])
  expect(names(work().step(commit('docs: plan approved, build started'), 0, ''))).toEqual([`docs: plan approved, build started, ${day}`])
  expect(names(work().commit())).toEqual([`work on report-shell.ts and page.ts, ${day}`])
})

test('no two goals have one name: the date tells them apart, then the key', () => {
  const twice = (): MadeUpHistory => new MadeUpHistory().ask('tidy the invoice page').edit('src/a.ts', 5, '').commit().ask('tidy the invoice page').edit('src/b.ts', 5, '').commit()
  const [first, second] = [0, 3 * DAY].map((ms) => TokenWords.day(twice().events[0]!.ts + ms))
  expect(names(later(twice(), 3, 3 * DAY))).toEqual([`tidy the invoice page, ${first}`, `tidy the invoice page, ${second}`])
  expect(names(twice())).toEqual([`tidy the invoice page, ${first}, g1`, `tidy the invoice page, ${first}, g2`])
})
