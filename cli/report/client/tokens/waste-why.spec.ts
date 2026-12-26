import { expect, test } from 'bun:test'
import { TaskTags } from '../../../../hooks/process/analysis/task-tags'
import { HISTORIES } from '../../../tokens/histories.fixture'
import { TokenEfficiencyMeter } from '../../../tokens/token-efficiency-meter'
import { WasteWhy } from './waste-why'

test('every wasted step of the made-up histories gets a reason; what decided it is a step of the log', () => {
  const linked = new Map<string, number>()
  for (const make of Object.values(HISTORIES)) {
    const h = make()
    const why = new WasteWhy(h.events, new Set(h.events.map((e) => e.session_id)))
    const byId = new Map(h.events.map((e) => [e.id, e]))
    for (const s of TokenEfficiencyMeter.sort(h.input()).steps.filter((x) => x.use === 'wasted')) {
      const step = byId.get(s.stepId)!
      const cause = why.of(step, s.reason!)
      expect(cause.text).not.toBe('')
      if (!cause.by) continue
      const by = byId.get(cause.by.stepId)!
      linked.set(s.reason!, (linked.get(s.reason!) ?? 0) + 1)
      if (s.reason === 'corrected') expect([by.event_type, by.prompt_tag, by.ts > step.ts]).toEqual(['user_prompt', 'correction', true])
      if (s.reason === 'redone') expect([by.raw_tool, by.ts > step.ts]).toEqual(['Write', true])
      if (s.reason === 'repeated') expect([TaskTags.key(by), by.ts <= step.ts || by.id !== step.id]).toEqual([TaskTags.key(step), true])
    }
  }
  for (const reason of ['corrected', 'redone', 'repeated']) expect(linked.get(reason) ?? 0, reason).toBeGreaterThan(0)
})

test('a step the report does not hold gets its reason and no link', () => {
  expect(new WasteWhy([], new Set()).of(undefined, 'corrected')).toEqual({ text: 'You turned it down', by: null })
  expect(new WasteWhy([], new Set()).of(undefined, 'redone').by).toBeNull()
})
