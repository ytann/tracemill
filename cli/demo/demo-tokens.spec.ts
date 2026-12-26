import { expect, test } from 'bun:test'

import { TokenEfficiencyMeter } from '../tokens/token-efficiency-meter'
import { DemoData } from './demo-data'
import { DemoHistory } from './demo-history'
import { DemoOffTopic } from './demo-off-topic'
import { DemoTokens } from './demo-tokens'

const sum = (events: { tokens: { output: number } }[]): number => events.reduce((n, e) => n + e.tokens.output, 0)

test('moving the output to the calls keeps the total of every task', () => {
  const before = DemoData.build().events
  const after = DemoTokens.spread(before)
  const totals = (events: typeof before): Record<string, number> => {
    const out: Record<string, number> = {}
    for (const e of events) out[`${e.session_id}/${e.task_id}`] = (out[`${e.session_id}/${e.task_id}`] ?? 0) + e.tokens.output
    return out
  }
  expect(totals(after)).toEqual(totals(before))
  expect(after.every((e) => e.tokens.output >= 0)).toBe(true)
  expect(sum(after.filter((e) => e.event_type === 'tool_call'))).toBeGreaterThan(0)
  expect(DemoData.build().events).toEqual(before)
})

// a repeated call would lower the demo's Reliability score, so the demo has none: the labelled histories in cli/tokens cover it
test('the demo shows every use of a token and every kind of waste but a repeated call', () => {
  const demo = DemoOffTopic.add(DemoHistory.build())
  expect(new Set(demo.events.map((e) => e.id)).size).toBe(demo.events.length)
  expect(demo.events.every((e, i) => i === 0 || e.ts >= demo.events[i - 1]!.ts)).toBe(true)
  const { project, aside } = TokenEfficiencyMeter.measure({ events: demo.events, sessionBranches: demo.sessionBranches, marks: { 'demo-i/t6': 'not_done' } })
  expect([project.tally.reached, project.tally.unproven, project.tally.aside].every((n) => n > 0)).toBe(true)
  expect(Object.entries(project.tally.wasted).filter(([, n]) => n === 0).map(([reason]) => reason)).toEqual(['repeated'])
  expect(aside.map((a) => a.name)).toEqual(['what should I cook tonight with rice, eggs and spinach'])
})
