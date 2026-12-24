import { describe, expect, test } from 'bun:test'
import type { Fact, FactId } from '../../facts/fact'
import { FactCatalogue } from '../../facts/fact-catalogue'
import { FactTemplate } from '../../facts/fact-template'
import { FlowText } from './flow-words'

describe('FlowText fail callout', () => {
  test('says the agent keeps going back only when most failures were followed by an edit', () => {
    expect(FlowText.failCalloutTitle(8, 32, 1)).toBe('Tests fail in 25% of runs.')
    expect(FlowText.failCalloutTitle(8, 32, 5)).toBe('Tests fail in 25% of runs, and most failed runs are followed straight away by an edit.')
  })
  test('singular and plural runs read correctly', () => {
    // requirement change (report facts): the counts come from facts and the sentence says "test runs"
    const fact = (id: FactId, value: number): [FactId, Fact] => {
      const e = FactCatalogue.entry(id)
      return [id, { id, value, unit: e.unit, base: e.base, n: 31, rule: e.rule, template: e.template }]
    }
    const facts = new Map([fact('tests.failed', 8), fact('tests.runs', 31), fact('tests.failedPct', 26)])
    expect(FactTemplate.plain(FlowText.failCalloutDetail(1), facts)).toBe('8 of 31 test runs failed (26%). After 1 test run, the agent went straight back to editing.')
    expect(FactTemplate.plain(FlowText.failCalloutDetail(3), facts)).toContain('After 3 test runs,')
    expect(FactTemplate.plain(FlowText.failCalloutDetail(0), facts)).toBe('8 of 31 test runs failed (26%).')
  })
})
