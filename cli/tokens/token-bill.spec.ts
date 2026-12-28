import { describe, expect, test } from 'bun:test'

import type { ProcessEvent } from '../../hooks/process/event'
import { TokenBill } from './token-bill'

const event = (id: string, session: string, ts: number, tokens: Partial<ProcessEvent['tokens']>, agentType?: string): ProcessEvent => ({
  v: 1,
  id: `${session}:${id}`,
  ts,
  run_id: 'r',
  session_id: session,
  task_id: 'T-1',
  case: 'demo',
  stage: 'build',
  event_type: 'tool_call',
  raw_tool: 'Read',
  command_head: '',
  command_sub: '',
  file_paths: [],
  actor: agentType ? { kind: 'agent', agent_type: agentType } : { kind: 'main' },
  intent: '',
  outcome: { status: 'ok' },
  tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0, ...tokens },
  duration_ms: 0,
  commit_sha: '',
  source: 'live',
  approximate: false,
})

describe('TokenBill.of', () => {
  test('returns null total and empty rows when no event has tokens', () => {
    const res = TokenBill.of([event('e1', 's1', 1000, {})], null)
    expect(res).toEqual({ total: null, rows: [], weighted: null })
    expect(TokenBill.of([], { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 })).toEqual({ total: null, rows: [], weighted: null })
  })

  test('sums all four token kinds across events', () => {
    const events = [
      event('e1', 's1', 1000, { input: 100, output: 50, cache_read: 800, cache_write: 200 }),
      event('e2', 's1', 2000, { input: 40, output: 30, cache_read: 200, cache_write: 100 }),
    ]
    const res = TokenBill.of(events, null)
    expect(res.total).toEqual({ who: 'total', input: 140, output: 80, cacheRead: 1000, cacheWrite: 300 })
    expect(res.rows).toEqual([{ who: 'main', input: 140, output: 80, cacheRead: 1000, cacheWrite: 300 }])
    expect(res.weighted).toBeNull()
  })

  test('counts copied steps from a resumed session only once', () => {
    const events = [
      event('e1', 's1', 1000, { input: 10, output: 20, cache_read: 100, cache_write: 30 }),
      event('e1', 's2', 1000, { input: 10, output: 20, cache_read: 100, cache_write: 30 }),
      event('e2', 's2', 2000, { input: 5, output: 15, cache_read: 50, cache_write: 0 }),
    ]
    const res = TokenBill.of(events, null)
    expect(res.total).toEqual({ who: 'total', input: 15, output: 35, cacheRead: 150, cacheWrite: 30 })
  })

  test('orders agent rows with main first, then by total size descending, dropping zero rows', () => {
    const events = [
      event('e1', 's1', 1000, { input: 10, output: 10 }),
      event('e2', 's1', 2000, { cache_read: 500, output: 100 }, 'Explore'),
      event('e3', 's1', 3000, { cache_read: 100, output: 50 }, 'Plan'),
      event('e4', 's1', 4000, { cache_read: 100, output: 50 }, 'Alpha'),
      event('e5', 's1', 5000, {}, 'Idle'),
    ]
    const res = TokenBill.of(events, null)
    expect(res.rows.map((r) => r.who)).toEqual(['main', 'Explore', 'Alpha', 'Plan'])
    expect(res.total).toEqual({ who: 'total', input: 10, output: 210, cacheRead: 700, cacheWrite: 0 })
  })

  test('computes weighted shares that sum to 1', () => {
    const events = [event('e1', 's1', 1000, { input: 100, output: 200, cache_read: 1000, cache_write: 400 })]
    const weights = { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 }
    const res = TokenBill.of(events, weights)
    // weighted: input=100, output=1000, cacheRead=100, cacheWrite=500 -> sum=1700
    expect(res.weighted).not.toBeNull()
    const s = res.weighted!.shares
    expect(s.input).toBeCloseTo(100 / 1700, 12)
    expect(s.output).toBeCloseTo(1000 / 1700, 12)
    expect(s.cacheRead).toBeCloseTo(100 / 1700, 12)
    expect(s.cacheWrite).toBeCloseTo(500 / 1700, 12)
    expect(s.input + s.output + s.cacheRead + s.cacheWrite).toBeCloseTo(1, 12)
    expect(res.weighted!.weights).toEqual(weights)
  })

  test('returns null weighted when weights only cover zero-count kinds', () => {
    const events = [event('e1', 's1', 1000, { output: 50 })]
    const res = TokenBill.of(events, { input: 0, output: 0, cacheRead: 1, cacheWrite: 1 })
    expect(res.total).not.toBeNull()
    expect(res.weighted).toBeNull()
  })

  test('ignores damaged negative or non-finite token counts', () => {
    const events = [
      event('e1', 's1', 1000, { input: -5, output: Number.NaN, cache_read: 100, cache_write: Number.POSITIVE_INFINITY }),
    ]
    const res = TokenBill.of(events, null)
    expect(res.total).toEqual({ who: 'total', input: 0, output: 0, cacheRead: 100, cacheWrite: 0 })
  })
})

describe('TokenBill.weights', () => {
  test('parses valid weight strings', () => {
    expect(TokenBill.weights('input=1,output=5,cache-read=0.1,cache-write=1.25')).toEqual({
      input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25,
    })
    expect(TokenBill.weights('cache-write=2, input=0, output=3.5, cache-read=.25')).toEqual({
      input: 0, output: 3.5, cacheRead: 0.25, cacheWrite: 2,
    })
  })

  test('rejects missing, repeated, unknown, negative, non-numeric, empty, or all-zero weights', () => {
    const bad = [
      '',
      'input=1,output=5,cache-read=0.1',
      'input=1,output=5,cache-read=0.1,cache-write=1.25,extra=1',
      'input=1,input=2,output=5,cache-read=0.1,cache-write=1.25',
      'input=1,output=5,cache-read=0.1,cache-write=1.25,',
      'input=1,output=5,cache-read=0.1,cache-write=1.25=2',
      'input=1,output=5,cache-read=0.1,foo=1.25',
      'input=-1,output=5,cache-read=0.1,cache-write=1.25',
      'input=1,output=abc,cache-read=0.1,cache-write=1.25',
      'input=1,output=,cache-read=0.1,cache-write=1.25',
      'input=NaN,output=5,cache-read=0.1,cache-write=1.25',
      'input=Infinity,output=5,cache-read=0.1,cache-write=1.25',
      'input=0x1,output=5,cache-read=0.1,cache-write=1.25',
      'input=0,output=0,cache-read=0,cache-write=0',
      'input=1,output=5,cache-read=0.1,cache-write',
    ]
    for (const s of bad) expect(TokenBill.weights(s), JSON.stringify(s)).toBeNull()
  })
})

test('weights of any size give the same shares: only their relation counts', () => {
  const e = event('1', 's1', 1000, { input: 100, output: 50, cache_read: 200, cache_write: 10 })
  const of = (w: number) => TokenBill.of([e], { input: w, output: w, cacheRead: w, cacheWrite: w }).weighted!.shares
  expect(of(1e308)).toEqual(of(1))
})
