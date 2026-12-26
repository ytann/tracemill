import { expect, test } from 'bun:test'

import { DemoHistory } from '../demo/demo-history'
import { ReportBuilder } from '../report/report-builder'
import type { ReportBuildInput } from '../report/report-data'
import { TokenEfficiencyMeter } from './token-efficiency-meter'

const input = (over: Partial<ReportBuildInput> = {}): ReportBuildInput => {
  const demo = DemoHistory.build()
  return {
    caseName: demo.caseName, periodLabel: 'all', dbPath: '', events: demo.events, config: demo.config, dismissed: [], sessionBranches: demo.sessionBranches,
    generatedAt: 1, maxEvents: 10, cliPath: 'cli/main.ts', eventsRoot: '/none', pipelineDir: '/none', demo: true, ...over,
  }
}

test('the report data carries the measure over the whole log, in the demo too', async () => {
  const demo = input()
  const { tokenEfficiency } = await ReportBuilder.collect(demo)
  const all = TokenEfficiencyMeter.counted(tokenEfficiency!.project.tally) + tokenEfficiency!.project.tally.aside
  expect(all).toBe(demo.events.reduce((sum, e) => sum + e.tokens.output, 0))
  expect(tokenEfficiency!.goals.length).toBeGreaterThan(0)
})

test('it is left out when the marks of the user cannot be read', async () => {
  const data = await ReportBuilder.collect(input({ taskMarks: { load: async () => { throw new Error('not valid') } } }))
  expect(data.tokenEfficiency).toBeUndefined()
})
