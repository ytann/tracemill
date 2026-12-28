import { describe, expect, test } from 'bun:test'

import { CiResults } from './ci-results'

const A = '1'.repeat(40)
const B = '2'.repeat(40)
const C = '3'.repeat(40)
const D = '4'.repeat(40)
const E = '5'.repeat(40)
const F = '6'.repeat(40)

describe('CiResults.parse', () => {
  test('maps all completed conclusions and ignores unfinished runs', () => {
    const data = [
      { headSha: A, status: 'completed', conclusion: 'success' },
      { headSha: B, status: 'completed', conclusion: 'failure' },
      { headSha: C, status: 'completed', conclusion: 'timed_out' },
      { headSha: D, status: 'completed', conclusion: 'cancelled' },
      { headSha: D, status: 'completed', conclusion: 'skipped' },
      { headSha: D, status: 'completed', conclusion: 'neutral' },
      { headSha: E, status: 'in_progress', conclusion: 'failure' },
      { headSha: E, status: 'queued', conclusion: '' },
      { headSha: F, status: 'completed', conclusion: null },
    ]
    const ci = CiResults.parse(JSON.stringify(data))
    expect(ci.of(A)).toBe('passed')
    expect(ci.of(B)).toBe('failed')
    expect(ci.of(C)).toBe('failed')
    expect(ci.of(D)).toBe('other')
    expect(ci.of(E)).toBeNull()
    expect(ci.of(F)).toBeNull()
  })

  test('applies precedence: failed over passed over other', () => {
    const data = [
      { headSha: A, status: 'completed', conclusion: 'success' },
      { headSha: A, status: 'completed', conclusion: 'failure' },
      { headSha: B, status: 'completed', conclusion: 'cancelled' },
      { headSha: B, status: 'completed', conclusion: 'success' },
      { headSha: C, status: 'completed', conclusion: 'timed_out' },
      { headSha: C, status: 'completed', conclusion: 'success' },
      { headSha: D, status: 'completed', conclusion: 'neutral' },
      { headSha: D, status: 'completed', conclusion: 'skipped' },
    ]
    const ci = CiResults.parse(JSON.stringify(data))
    expect(ci.of(A)).toBe('failed')
    expect(ci.of(B)).toBe('passed')
    expect(ci.of(C)).toBe('failed')
    expect(ci.of(D)).toBe('other')
  })

  test('accepts empty array and handles missing status when conclusion is present', () => {
    expect(CiResults.parse('[]').of(A)).toBeNull()
    const ci = CiResults.parse(JSON.stringify([{ headSha: A, conclusion: 'success' }]))
    expect(ci.of(A)).toBe('passed')
  })

  test('matches short shas of 7 or more hex chars and ignores shorter ones', () => {
    const ci = CiResults.parse(JSON.stringify([{ headSha: 'abcdef0123456789' + '0'.repeat(24), status: 'completed', conclusion: 'success' }]))
    expect(ci.of('abcdef0')).toBe('passed')
    expect(ci.of('abcdef')).toBeNull()
    expect(ci.of('9'.repeat(40))).toBeNull()
  })

  test('rejects malformed json and wrong shapes', () => {
    expect(() => CiResults.parse('{not json')).toThrow()
    expect(() => CiResults.parse('{}')).toThrow()
    expect(() => CiResults.parse('[null]')).toThrow()
    expect(() => CiResults.parse('[{"status":"completed"}]')).toThrow()
    expect(() => CiResults.parse('[{"headSha":123,"status":"completed","conclusion":"success"}]')).toThrow()
  })
})

describe('CiResults.parse with untidy input', () => {
  test('takes a byte order mark, spaces and capitals', () => {
    const rows = [
      { headSha: ` ${'A'.repeat(40)} `, status: 'COMPLETED', conclusion: 'success' },
      { headSha: B, status: 'completed', conclusion: 'startup_failure' },
      { headSha: C, status: 'completed', conclusion: 'action_required' },
    ]
    const ci = CiResults.parse(`\uFEFF${JSON.stringify(rows)}`)
    expect(ci.of('a'.repeat(40))).toBe('passed')
    expect(ci.of(B)).toBe('failed')
    expect(ci.of(C)).toBe('other')
  })

  test('ignores a row whose status is not a string', () => {
    const ci = CiResults.parse(JSON.stringify([
      { headSha: A, status: 123, conclusion: 'failure' },
      { headSha: B, status: null, conclusion: 'failure' },
    ]))
    expect(ci.of(A)).toBeNull()
    expect(ci.of(B)).toBeNull()
  })
})
