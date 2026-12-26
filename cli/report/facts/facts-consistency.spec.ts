import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { DefaultPages } from '../client/default-pages'
import { FactsView } from '../client/facts-view'
import { ReportShell } from '../client/report-shell'
import { FactFixture } from '../fixtures/fact-fixture'
import type { ReportData } from '../report-data'
import { FakeDocument, FakeNode } from '../../viewer/fixtures/fake-dom'
import { Format } from '../../viewer/client/format'
import type { FactId } from './fact'
import { FactFormat } from './fact-format'
import { ReportFacts } from './report-facts'
import { OverviewCallField } from '../client/overview-call-field'
import { WorkFlowModel } from '../client/work-flow-model'
import { FailureModeTaxonomy } from '../../failure-modes/failure-mode-taxonomy'

const g = globalThis as { document?: unknown; location?: unknown; localStorage?: unknown; window?: unknown }
let saved: [unknown, unknown, unknown, unknown]

const ROUTES = [
  '#overview', '#score/score', '#score/benchmarks', '#score/tokens', '#score/score?more=method', '#work/flow', '#work/tasks', '#work/paths', '#work/helpers', '#work/cost',
  '#problems/mistakes', '#problems/evidence', '#problems/evidence?tag=rules', '#problems/files',
  '#compare/setups', '#compare/runs',
  '#problems/growth', '#overview?more=method', '#settings/judge', '#settings/thresholds', '#settings/privacy', '#settings/access',
]

/** where each moved figure must show, as a fact span */
const EXPECTED: Record<string, FactId[]> = {
  '#overview?more=method': ['tasks.all', 'sessions.all', 'calls.failedPct', 'tokens.output', 'time.loopShare', 'findings.total'],
  '#work/flow': ['time.loopShare', 'time.testsShare', 'tests.failed', 'tests.runs', 'tests.failedPct'],
  '#score/score': ['tasks.scored'],
  '#work/paths': ['tasks.committed', 'tasks.all'],
}

const all = (root: FakeNode, pred: (n: FakeNode) => boolean): FakeNode[] => [
  ...(pred(root) ? [root] : []),
  ...root.children.flatMap((c) => all(c, pred)),
]

/** the fixture with its facts built the way the report builder builds them */
const factFixture = (): ReportData => FactFixture.data()

function renderAt(hash: string, data: ReportData): FakeNode {
  g.location = { hash }
  const root = (g.document as FakeDocument).createElement('div')
  ReportShell.render(root as unknown as HTMLElement, data, DefaultPages.create())
  return root
}

beforeEach(() => {
  saved = [g.document, g.location, g.localStorage, g.window]
  const store = new Map<string, string>()
  const doc = new FakeDocument(['app'])
  ;(doc as unknown as { documentElement: FakeNode }).documentElement = new FakeNode('html')
  g.document = doc
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } }
  g.window = { onkeydown: null, onhashchange: null }
})

afterEach(() => {
  ;[g.document, g.location, g.localStorage, g.window] = saved
})

describe('one fact, one figure, on every page', () => {
  test('the same fact id always shows the same text, and that text is the fact as formatted', () => {
    const data = factFixture()
    const facts = ReportFacts.byId(data.facts!.facts)
    const seen = new Map<string, Set<string>>()
    for (const hash of ROUTES) {
      for (const n of all(renderAt(hash, data), (x) => x.attributes['data-fact'] !== undefined)) {
        const id = n.attributes['data-fact']
        const set = seen.get(id) ?? new Set<string>()
        set.add(n.textContent)
        seen.set(id, set)
      }
    }
    for (const [id, texts] of seen) {
      expect({ id, texts: [...texts] }).toEqual({ id, texts: [FactFormat.figure(facts.get(id as FactId)!)] })
    }
  })

  test('each moved figure is shown from its fact on its page', () => {
    const data = factFixture()
    for (const [hash, ids] of Object.entries(EXPECTED)) {
      const shown = new Set(all(renderAt(hash, data), (x) => x.attributes['data-fact'] !== undefined).map((n) => n.attributes['data-fact']))
      for (const id of ids) expect({ hash, id, shown: shown.has(id) }).toEqual({ hash, id, shown: true })
    }
  })

  test('no page says "% of the time" without naming what the time is', () => {
    const data = factFixture()
    for (const hash of ROUTES) {
      const text = renderAt(hash, data).textContent
      expect({ hash, bare: text.match(/\d+% of the time\b/g) ?? [] }).toEqual({ hash, bare: [] })
    }
  })

  test('a filtered view counts with the same rules: its figures are the facts computed on the filtered events', () => {
    const data = factFixture()
    const session = data.events[0].session_id
    const events = data.events.filter((e) => e.session_id === session)
    const view = FactsView.of({ data, events })
    const direct = ReportFacts.byId(ReportFacts.compute(ReportFacts.inputOf(data, events)))
    expect(view.get('tasks.all')!.value).toBe(direct.get('tasks.all')!.value)
    expect(view.get('sessions.all')!.value).toBe(1)
    // with no filter the page uses the set built with the report
    expect(FactsView.of({ data, events: [...data.events] }).get('tasks.all')).toBe(data.facts!.facts.find((f) => f.id === 'tasks.all')!)
  })
})

describe('the same quantity has one number across pages', () => {
  test('failed calls: the call dots, the facts and the Tasks filter count the same calls', () => {
    const data = factFixture()
    const facts = ReportFacts.byId(data.facts!.facts)
    const failed = facts.get('calls.failed')!.value
    expect(OverviewCallField.model(data.events).failed).toBe(failed!)
    expect(OverviewCallField.model(data.events).total).toBe(facts.get('calls.total')!.value!)
    const tasks = renderAt('#work/tasks', data).textContent
    expect(tasks).toContain(`Failures ${failed}`)
  })

  test('every call is in the picture: the Work legend gives drawn plus not drawn as the calls fact, the same total as the call dots', () => {
    const data = factFixture()
    const total = ReportFacts.byId(data.facts!.facts).get('calls.total')!.value!
    const flow = WorkFlowModel.build(data.events, data.config)
    expect(flow.calls).toBe(total)
    const text = renderAt('#work/flow?more=how', data).textContent
    // the footnote now names the left-out calls once: "hold D of the T calls. The other N are not drawn"
    expect(text).toContain(`hold ${total - (flow.other ?? 0)} of the ${total} calls`)
    expect(text).toContain(`The other ${flow.other ?? 0} `)
  })

  test('every failed call is in the picture: failed steps plus failed calls not drawn add up to the failed calls', () => {
    const data = factFixture()
    const facts = ReportFacts.byId(data.facts!.facts)
    const flow = WorkFlowModel.build(data.events, data.config)
    const drawn = flow.steps.reduce((sum, s) => sum + s.events.filter((e) => e.outcome.status === 'fail' && e.event_type !== 'friction').length, 0)
    expect(drawn + (flow.otherFailed ?? 0)).toBe(facts.get('calls.failed')!.value!)
    expect(renderAt('#work/flow?more=how', data).textContent).toContain(`${flow.otherFailed} of them failed`)
  })

  test('Before and after never ends a sentence on a bare verdict: a measure that was 0 says what it became', () => {
    const text = renderAt('#compare/runs', factFixture()).textContent
    expect(text).not.toMatch(/(from zero|up from none)\./)
  })

  test('the Overview strip says how many go-backs it leaves out, so it never disagrees with Work', () => {
    const data = factFixture()
    const flow = WorkFlowModel.build(data.events, data.config)
    const backs = flow.edges.filter(WorkFlowModel.wentBack).length
    const root = renderAt('#overview?more=method', data)
    const arcs = all(root, (n) => (n.attributes.class ?? '').split(' ').includes('tm-ofs-arc')).length
    const text = root.textContent
    const hidden = backs - arcs
    if (hidden > 0) expect(text).toContain(`${hidden} smaller ${hidden === 1 ? 'go-back is' : 'go-backs are'} left out here.`)
    else expect(text).not.toContain('left out here')
  })

  test('Evidence names its kinds as Mistakes does, and gives for each the same step count', () => {
    const data = factFixture()
    const counts = all(renderAt('#problems/evidence?more=how', data), (n) => (n.attributes.class ?? '').split(' ').includes('tm-evd-counts'))
    const text = counts.map((n) => n.textContent).join(' ')
    for (const m of data.failureModes.filter((x) => x.id === 'rework' || x.id === 'loop')) {
      if (m.count === 0) continue
      const short = m.name.replace(/ \(.*\)$/, '')
      expect(text).toContain(short)
      expect(text).toContain(`holding ${m.count} ${m.count === 1 ? 'step' : 'steps'}.`)
    }
    expect(text).not.toContain('Causes')
    expect(text).not.toMatch(/\bRework \d|\bLoop \d|Off track/)
  })

  test('the word loop means one thing: the repeated failing step is not called a loop', () => {
    for (const m of FailureModeTaxonomy.MODES) {
      expect(m.name.toLowerCase()).not.toContain('loop')
      expect(m.why_template.join(' ').toLowerCase()).not.toContain('loop')
    }
  })

  test('the problems on Overview count steps, add up to the findings fact, and link to the page that lists the same problems', () => {
    const data = factFixture()
    const facts = ReportFacts.byId(data.facts!.facts)
    const total = data.failureModes.reduce((sum, m) => sum + m.count, 0)
    expect(facts.get('findings.total')!.value).toBe(total)
    const root = renderAt('#overview?more=method', data)
    const link = all(root, (n) => (n.attributes.class ?? '').includes('tm-otp-all'))[0]
    expect(link.attributes.href).toBe('#problems/mistakes')
    expect(link.textContent).toBe(`See all ${total} ${total === 1 ? 'step' : 'steps'} with a problem in Mistakes ›`)
    for (const stat of all(root, (n) => (n.attributes.class ?? '').includes('tm-otp-stat'))) expect(stat.textContent).not.toMatch(/\d+ times?\b/)
  })

  test('the four numbers on Overview are the figures of the report: score, time lost, tokens per finished task, finished of asked', () => {
    const data = factFixture()
    const [first, second] = data.failureModes
    const timed = data.events.filter((e) => e.event_type === 'tool_call' && e.duration_ms > 0).slice(0, 3)
    // two mistakes share a step: it is lost once
    data.failureModes = [{ ...first!, stepIds: [timed[0]!.id, timed[1]!.id] }, { ...second!, stepIds: [timed[1]!.id, timed[2]!.id] }]
    const facts = ReportFacts.byId(data.facts!.facts)
    const finished = facts.get('tasks.finished')!.value!
    const shown = all(renderAt('#overview', data), (n) => (n.attributes.class ?? '').split(' ').includes('tm-num')).map((n) => n.textContent)
    expect(shown.slice(0, 4)).toEqual([
      `${Math.round(data.score!.composite!)}${data.score!.grade}`,
      Format.duration(timed.reduce((sum, e) => sum + e.duration_ms, 0)),
      Format.count(Math.round(facts.get('tokens.output')!.value! / finished)),
      `${finished} of ${facts.get('tasks.all')!.value}`,
    ])
  })

  test('a friction event (a blocked or refused call) is no fix: Fixes are edits after a failed test run', () => {
    const data = factFixture()
    const flow = WorkFlowModel.build(data.events, data.config)
    const fixes = flow.steps.find((s) => s.id === 'Fixes')
    for (const item of fixes?.failedItems ?? []) {
      expect(data.events.find((e) => e.id === item.id)!.event_type).not.toBe('friction')
    }
  })

  test("step time shares have one base, the agent's step time, which leaves out waiting for you", () => {
    const data = factFixture()
    const facts = ReportFacts.byId(data.facts!.facts)
    const flow = WorkFlowModel.build(data.events, data.config)
    const tests = flow.steps.find((s) => s.id === 'Runs tests')!
    const ask = flow.steps.find((s) => s.id === 'You ask')!
    expect(ask.timeShare).toBeNull()
    const agentMs = flow.steps.filter((s) => s.timeShare !== null).reduce((sum, s) => sum + s.totalMs, 0)
    expect(agentMs).toBeLessThanOrEqual(flow.agentMs)
    expect(Math.round((tests.totalMs / flow.agentMs) * 100)).toBe(facts.get('time.testsShare')!.value!)
    // the Overview strip shows the same share for the same step
    const overview = renderAt('#overview?more=method', data).textContent
    expect(overview.replace(/\s+/g, ' ')).toMatch(new RegExp(`Runs tests ?${tests.count} ?\\S+ ?${facts.get('time.testsShare')!.value}%`))
  })

  test('test runs again after a failure: the arc, the finding and its method give one number', () => {
    const data = factFixture()
    const flow = WorkFlowModel.build(data.events, data.config)
    const page = renderAt('#work/flow?more=how', data).textContent.replace(/\s+/g, ' ')
    const rounds = flow.loopBand!.rounds
    const counts = [...page.matchAll(/(\d+) times?, a failed test run was followed by another run/g)].map((m) => Number(m[1]))
    expect(counts.length).toBeGreaterThan(1)
    expect(new Set(counts)).toEqual(new Set([rounds]))
  })
})

describe('one word, one meaning', () => {
  // "loop" is only the test, fix, test loop; a failing step run again unchanged is a "repeated failing step"
  test('every page uses "loop" only for the test loop', () => {
    const data = factFixture()
    const bad: string[] = []
    for (const hash of ROUTES) {
      const text = renderAt(hash, data).textContent
      for (const m of text.matchAll(/loop/gi)) {
        const before = text.slice(Math.max(0, m.index! - 16), m.index!)
        const after = text.slice(m.index!, m.index! + 24)
        const ok = /test(, fix, test)? $/i.test(before) || /^loop is test, fix, test/i.test(after) || /^loopCount/.test(after)
        if (!ok) bad.push(`${hash}: ${text.slice(Math.max(0, m.index! - 30), m.index! + 20)}`)
      }
    }
    expect(bad).toEqual([])
  })
})

describe('golden text', () => {
  const dir = join(import.meta.dir, 'golden')
  const update = process.env.UPDATE_GOLDEN === '1'

  test('every page reads exactly as its stored text; a change in wording or numbers is made on purpose (UPDATE_GOLDEN=1)', () => {
    const data = factFixture()
    if (update) mkdirSync(dir, { recursive: true })
    const missing: string[] = []
    for (const hash of ROUTES) {
      const file = join(dir, `${hash.slice(1).replace(/[^a-z0-9]+/gi, '-')}.txt`)
      const text = renderAt(hash, data).textContent.replace(/\s+/g, ' ').trim() + '\n'
      if (update) writeFileSync(file, text)
      else if (!existsSync(file)) missing.push(file)
      else expect({ hash, text }).toEqual({ hash, text: readFileSync(file, 'utf8') })
    }
    expect(missing).toEqual([])
  })
})
