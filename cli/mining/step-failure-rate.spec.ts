import { expect, test } from 'bun:test'

import { call, frictionOf, trace } from './mining-test-data'
import { StepFailureRates } from './step-failure-rate'

test('step failure rate: empty log gives an empty map', () => {
  expect(StepFailureRates.of([]).size).toBe(0)
})

test('step failure rate: leaves out calls with unknown outcome and non-tool events', () => {
  const commit = { ...call({ tool: 'Bash', head: 'git', sub: 'commit' }), event_type: 'commit' as const, commit_sha: 'abc' }
  const t = trace('t1', [
    call({ tool: 'Read', path: 'a.ts', status: 'ok' }),
    call({ tool: 'Read', path: 'a.ts', status: 'unknown' }),
    call({ tool: 'Read', path: 'a.ts', status: 'fail' }),
    call({ tool: 'Edit', path: 'a.ts', status: 'unknown' }),
    commit,
  ])
  const rates = StepFailureRates.of([t])
  expect(rates.size).toBe(1)
  const r = rates.get('Read|||ts')!
  expect(r.tries).toBe(2)
  expect(r.failed).toBe(1)
  expect(r.rate).toBe(0.5)
  expect(r.low).toBeLessThan(0.5)
  expect(r.high).toBeGreaterThan(0.5)
  expect(r.smoothed).toBe(0.5)
})

test('step failure rate: a single signature falls back to its pooled rate', () => {
  const t = trace('t1', [
    call({ tool: 'Edit', path: 'a.ts', status: 'fail' }),
    call({ tool: 'Edit', path: 'a.ts', status: 'ok' }),
    call({ tool: 'Edit', path: 'a.ts', status: 'ok' }),
    call({ tool: 'Edit', path: 'a.ts', status: 'ok' }),
  ])
  const r = StepFailureRates.of([t]).get('Edit|||ts')!
  expect([r.tries, r.failed, r.rate, r.smoothed]).toEqual([4, 1, 0.25, 0.25])
})

test('step failure rate: all steps ok gives zero rate and zero smoothed', () => {
  const t = trace('t1', [
    call({ tool: 'Read', path: 'a.ts', status: 'ok' }),
    call({ tool: 'Edit', path: 'a.ts', status: 'ok' }),
  ])
  const rates = StepFailureRates.of([t])
  expect(rates.get('Read|||ts')!.smoothed).toBe(0)
  expect(rates.get('Edit|||ts')!.smoothed).toBe(0)
  expect(rates.get('Read|||ts')!.rate).toBe(0)
})

test('step failure rate: no spread beyond chance falls back to pooled rate', () => {
  // Both signatures fail 50% of the time (2 of 4 each), so there is no spread beyond chance
  const t = trace('t1', [
    ...Array.from({ length: 2 }, () => call({ tool: 'Read', path: 'a.ts', status: 'fail' })),
    ...Array.from({ length: 2 }, () => call({ tool: 'Read', path: 'a.ts', status: 'ok' })),
    ...Array.from({ length: 2 }, () => call({ tool: 'Edit', path: 'a.ts', status: 'fail' })),
    ...Array.from({ length: 2 }, () => call({ tool: 'Edit', path: 'a.ts', status: 'ok' })),
  ])
  const rates = StepFailureRates.of([t])
  expect(rates.get('Read|||ts')!.smoothed).toBe(0.5)
  expect(rates.get('Edit|||ts')!.smoothed).toBe(0.5)
})

test('step failure rate: 1 of 1 ranks below 40 of 80 on smoothed rate when fit succeeds', () => {
  const events = [
    ...Array.from({ length: 10 }, () => call({ tool: 'Read', path: 'a.ts', status: 'fail' })),
    ...Array.from({ length: 990 }, () => call({ tool: 'Read', path: 'a.ts', status: 'ok' })),
    ...Array.from({ length: 20 }, () => call({ tool: 'Edit', path: 'a.ts', status: 'fail' })),
    ...Array.from({ length: 380 }, () => call({ tool: 'Edit', path: 'a.ts', status: 'ok' })),
    ...Array.from({ length: 5 }, () => call({ tool: 'Bash', head: 'grep', status: 'fail' })),
    ...Array.from({ length: 195 }, () => call({ tool: 'Bash', head: 'grep', status: 'ok' })),
    ...Array.from({ length: 2 }, () => call({ tool: 'Bash', head: 'cat', status: 'fail' })),
    ...Array.from({ length: 98 }, () => call({ tool: 'Bash', head: 'cat', status: 'ok' })),
    ...Array.from({ length: 40 }, () => call({ tool: 'Bash', head: 'bun', sub: 'test', status: 'fail' })),
    ...Array.from({ length: 40 }, () => call({ tool: 'Bash', head: 'bun', sub: 'test', status: 'ok' })),
    call({ tool: 'Bash', head: 'deploy', status: 'fail' }),
  ]
  const rates = StepFailureRates.of([trace('t1', events)])
  const rare = rates.get('Bash|deploy||')!
  const frequent = rates.get('Bash|bun|test|')!
  expect(rare.rate).toBe(1)
  expect(frequent.rate).toBe(0.5)
  expect(rare.smoothed).toBeLessThan(frequent.smoothed)
})

test('step failure rate: pooled fallback when only 1 of 1 and 40 of 80 exist', () => {
  const events = [
    call({ tool: 'Bash', head: 'deploy', status: 'fail' }),
    ...Array.from({ length: 40 }, () => call({ tool: 'Bash', head: 'bun', sub: 'test', status: 'fail' })),
    ...Array.from({ length: 40 }, () => call({ tool: 'Bash', head: 'bun', sub: 'test', status: 'ok' })),
  ]
  const rates = StepFailureRates.of([trace('t1', events)])
  const pooled = 41 / 81
  expect(rates.get('Bash|deploy||')!.smoothed).toBeCloseTo(pooled, 10)
  expect(rates.get('Bash|bun|test|')!.smoothed).toBeCloseTo(pooled, 10)
})

test('step failure rate: counts steps that fail only as blocked or denied', () => {
  const blocked = call({ tool: 'Bash', head: 'rm', status: 'ok' })
  const denied = call({ tool: 'Bash', head: 'git', sub: 'push', status: 'ok', friction: 'permission_denial' })
  const t = trace('t1', [
    blocked,
    frictionOf(blocked, 'hook_block'),
    denied,
    call({ tool: 'Bash', head: 'rm', status: 'ok' }),
  ])
  const rates = StepFailureRates.of([t])
  expect([rates.get('Bash|rm||')!.failed, rates.get('Bash|rm||')!.tries]).toEqual([1, 2])
  expect([rates.get('Bash|git|push|')!.failed, rates.get('Bash|git|push|')!.tries]).toEqual([1, 1])
})

test('a step the user stopped neither worked nor failed', () => {
  const stopped = call({ tool: 'Bash', head: 'build', status: 'fail', error: 'cancelled' })
  expect([...StepFailureRates.of([trace('t', [stopped, call({ tool: 'Bash', head: 'build' })])]).values()].map((r) => [r.tries, r.failed])).toEqual([[1, 0]])
})
