import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { AxisId } from '../../score/axis-id'
import type { AxisScore } from '../../score/score-result'
import { OldTabScan } from '../../evidence/old-tab-scan'
import { JudgeFixture } from '../fixtures/judge-fixture'
import { makeReportFixture } from '../fixtures/report-fixture'
import type { ReportData } from '../report-data'
import { METHOD_STEPS } from './words/score-words'
import { SCORE_V093_WORDS } from './words/score-v093-words'
import { DefaultPages } from './default-pages'
import { OverviewPage } from './overview-page'
import { ReportShell } from './report-shell'
import { ScorePage } from './score-page'
import { ScoreBenchmarksPage } from './score-benchmarks-page'
import { ScoreMethodPage } from './score-method-page'
import { FakeDocument, FakeNode } from '../../viewer/fixtures/fake-dom'

const g = globalThis as { document?: unknown; location?: unknown; localStorage?: unknown; window?: unknown }
let saved: [unknown, unknown, unknown, unknown]
let store: Map<string, string>

const all = (root: FakeNode, pred: (n: FakeNode) => boolean): FakeNode[] => [
  ...(pred(root) ? [root] : []),
  ...root.children.flatMap((c) => all(c, pred)),
]
const cls = (root: FakeNode, name: string): FakeNode[] =>
  all(root, (n) => (n.attributes.class ?? '').split(' ').includes(name))
const serialize = (n: FakeNode): string => {
  if (n.nodeName === '#text') return n.textContent
  const attrs = Object.entries(n.attributes).map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`).join('')
  return `<${n.nodeName}${attrs}>${n.children.map(serialize).join('')}</${n.nodeName}>`
}

function makeRegistry(): DefaultPages {
  return DefaultPages.create()
    .register('overview', 'main', OverviewPage.render)
    .register('score', 'score', ScorePage.render)
    .register('score', 'benchmarks', ScoreBenchmarksPage.render)
    .register('score', 'method', ScoreMethodPage.render)
}

function renderAt(hash: string, data: ReportData = makeReportFixture()): FakeNode {
  g.location = { hash }
  const root = (g.document as FakeDocument).createElement('div')
  ReportShell.render(root as unknown as HTMLElement, data, makeRegistry())
  return root
}

beforeEach(() => {
  saved = [g.document, g.location, g.localStorage, g.window]
  store = new Map()
  g.document = new FakeDocument([])
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }
  g.window = {}
})
afterEach(() => { [g.document, g.location, g.localStorage, g.window] = saved })

const axis = (id: AxisId, score: number | null, weight: number, dropped: AxisScore['dropped'] = null): AxisScore =>
  ({ ...makeReportFixture().score!.axes[0]!, axis: id, score, weight, dropped, missingReason: undefined, floorApplied: false })

const lossy = (over: Partial<ReportData> = {}): ReportData => {
  const base = makeReportFixture()
  return makeReportFixture({
    score: { ...base.score!, composite: 89.7, grade: 'A', axes: [
      axis('success', 96.9, 23.529411764705884), axis('reliability', 75.8, 11.764705882352942), axis('focus', 62.1, 17.647058823529413),
      axis('efficiency', 73, 0), axis('autonomy', 100, 11.764705882352942), axis('quality', 100, 35.294117647058826),
    ] },
    ...over,
  })
}

const page = (root: FakeNode): FakeNode => cls(root, 'tm-page-host')[0]!

describe('ScorePage: from 100 down', () => {
  test('the headline names the biggest drop with both numbers', () => {
    const root = renderAt('#score', lossy())
    expect(cls(root, 'tm-answer-q')[0]!.textContent).toBe('What stands between me and 100?')
    expect(cls(root, 'tm-answer-h')[0]!.textContent).toBe('Focus takes 6.7 of the 10.3 points you lose.')
  })

  test('one row per drop, biggest first, each with a bar that says what it takes off', () => {
    const root = renderAt('#score', lossy())
    const rows = cls(root, 'tm-wf-drop')
    expect(rows.map((r) => cls(r, 'tm-wf-name')[0]!.textContent)).toEqual(['Focus', 'Reliability', 'Success'])
    expect(rows.map((r) => cls(r, 'tm-wf-points')[0]!.textContent)).toEqual(['−6.7', '−2.8', '−0.7'])
    const bar = cls(rows[0]!, 'tm-wf-bar')[0]!
    expect(bar.attributes.title).toBe('Focus scored 62 of 100 and is 18% of the score, so it takes off 6.7 points.')
    expect(bar.attributes['aria-label']).toBe(bar.attributes.title)
    expect(cls(rows[0]!, 'tm-wf-points')[0]!.attributes.title).toBe('What this part takes off the score: its weight times its gap to 100.')
  })

  test('the parts that take nothing off, and the one not counted, are said in one line', () => {
    const text = page(renderAt('#score', lossy())).textContent
    expect(text).toContain('Autonomy, Quality')
    expect(text).toContain('take nothing off.')
    expect(text).toContain('Efficiency is not counted.')
  })

  test('a part with no data is an outline labelled not measured and left out of the sum', () => {
    const data = lossy()
    data.score!.axes = data.score!.axes.map((a) => a.axis === 'success' ? axis('success', null, 0, 'no-data') : a)
    const root = renderAt('#score', data)
    const row = cls(root, 'tm-wf-missing')[0]!
    expect(row.textContent).toContain('Success')
    expect(row.textContent).toContain('not measured')
    expect(cls(row, 'tm-wf-outline').length).toBe(1)
    expect(cls(row, 'tm-wf-bar').length).toBe(0)
    expect(cls(row, 'tm-wf-points').length).toBe(0)
  })

  test('behind a drop: its causes from the report data, and how many repeat with a fix to try', () => {
    const data = lossy()
    const ids = data.events.filter((e) => e.event_type === 'tool_call').slice(0, 3).map((e) => e.id)
    data.failureModes = [{ ...data.failureModes[0]!, id: 'rework', name: 'Redone work (rework)', sessions: 3, stepIds: ids, fixOptions: [{ ...data.failureModes[0]!.fixOptions[0]!, planned: false }] }]
    const row = cls(renderAt('#score', data), 'tm-wf-drop')[0]!
    expect(row.textContent).toContain('3 steps redone or failing again, in ')
    expect(row.textContent).toContain('Redone work 3')
    expect(row.textContent).toContain('3 of 3 steps in a mistake that repeats')
  })

  test('the score bar, your usual and no letter grade', () => {
    const root = renderAt('#score', lossy())
    const end = cls(root, 'tm-wf-score')[0]!
    expect(end.textContent).toContain('90')
    expect(end.textContent).toContain('your usual is 66')
    expect(page(root).textContent).not.toMatch(/\ban? [A-E]\b|[Gg]rade/)
    expect(cls(root, 'tm-score-grade').length).toBe(0)
  })

  test('weekly scores are the scorer\'s per week, as whole numbers', () => {
    const base = makeReportFixture()
    const week = Object.fromEntries([['2026-11-30', 82.7], ['2026-12-07', 89.8], ['2026-12-14', 85.7]].map(([k, v]) => [k, { ...base.score!, composite: v as number }]))
    const root = renderAt('#score', lossy({ scoresByScope: { session: {}, week } }))
    expect(cls(root, 'tm-wk-value').map((n) => n.textContent)).toEqual(['83', '90', '86'])
    expect(cls(root, 'tm-wk-date').map((n) => n.textContent)).toEqual(['30 Nov', '7 Dec', '14 Dec'])
  })

  const ruled = (sides: boolean): ReportData => {
    const data = lossy()
    const times = data.events.map((e) => e.ts).sort((a, b) => a - b)
    const ts = times[Math.floor(times.length / 2)]!
    const week = Object.fromEntries(['2026-11-30', '2026-12-07', '2026-12-14'].map((k) => [k, data.score!]))
    return { ...data,
      scoresByScope: { session: {}, week },
      applied: [{ id: 'r1', text: 'Read a file before changing it.', target: 'CLAUDE.md', kinds: ['rework'], ts }],
      scoreExtras: { unsuccessful: [], rules: [{ id: 'r1', before: { score: 88.4, tasks: 76 }, after: sides ? { score: 89.9, tasks: 34 } : null }] },
    }
  }

  test('one line gives the score before and after a rule, and says that shows no cause', () => {
    const text = page(renderAt('#score', ruled(true))).textContent
    expect(text).toContain('“Read a file before changing it.”')
    expect(text).toContain('Score 88.4 before the rule, 89.9 after.')
    expect(text).toContain('That does not show the rule caused it.')
    expect(text).toContain('rule added')
  })

  test('with a score on one side only, there is no before and after line', () => {
    const text = page(renderAt('#score', ruled(false))).textContent
    expect(text).not.toContain('before the rule, ')
    expect(text).not.toContain('That does not show')
  })

  test('the method opens in the side panel', () => {
    const closed = renderAt('#score', lossy())
    expect(cls(closed, 'tm-side-panel').length).toBe(0)
    const link = all(closed, (n) => n.attributes['data-more'] === 'method')[0]!
    expect(link.textContent).toBe('How this is worked out ›')
    const open = renderAt('#score?more=method', lossy())
    const panel = cls(open, 'tm-side-panel')[0]!
    expect(panel.textContent).toContain('What each area is measured from')
    expect(panel.textContent).toContain('What counts most depends on the kind of work')
  })

  test('the side panel holds which score is shown, and the page says when it is not the usual one', () => {
    const base = makeReportFixture()
    const sId = base.events[0]!.session_id
    const data = lossy({ sessionNames: { [sId]: 'First session' }, scoresByScope: { session: { [sId]: { ...base.score!, composite: 61 } }, week: {} } })
    const root = renderAt('#score?more=method', data)
    all(root, (n) => n.attributes['data-scope'] === 'session')[0]!.dispatch('click')
    expect(page(root).textContent).toContain('Showing one session: First session.')
    expect(cls(root, 'tm-wf-score')[0]!.textContent).toContain('61')
    const mode = all(root, (n) => n.attributes['data-control'] === 'scoring-mode')[0]!
    mode.value = 'research'
    mode.dispatch('change')
    expect(page(root).textContent).toContain('scored as Research')
  })

  test('an early estimate and a small sample are said under the answer', () => {
    const base = makeReportFixture()
    const data = lossy()
    data.score = { ...data.score!, earlyEstimate: true, smallSample: true, counts: { ...base.score!.counts, finishedTotal: 19, neededTotal: 20 } }
    const root = renderAt('#score', data)
    expect(page(root).textContent).toContain('Early estimate')
    expect(page(root).textContent).toContain('small sample')
    expect(all(root, (n) => n.attributes.role === 'tooltip')[0]!.textContent).toContain('You have 19.')
  })

  test('no score shows the empty state', () => {
    const root = renderAt('#score', makeReportFixture({ score: null, scoresByMode: { build: null, fix: null, research: null, ops: null } }))
    expect(root.textContent).toContain('Not scored yet.')
    expect(cls(root, 'tm-wf-drop').length).toBe(0)
  })

  test('hostile names stay literal text, and no old tab is named', () => {
    const hostile = '<script>alert(1)</script>'
    const data = lossy()
    data.applied = [{ id: 'r1', text: hostile, target: 'x', kinds: [], ts: data.events[0]!.ts }]
    const root = renderAt('#score', data)
    expect(all(root, (n) => n.nodeName === 'script').length).toBe(0)
    expect(root.textContent).toContain(hostile)
    expect(OldTabScan.find(serialize(renderAt('#score', lossy())))).toEqual([])
  })
})


/** the side panel of one part, as a `?more=` link opens it */
const partPanel = (id: AxisId, data: ReportData): FakeNode => cls(renderAt(`#score?more=part-${id}`, data), 'tm-side-panel')[0]!

const weeksOf = (scores: Array<[string, number]>, n = 11): ReportData['scoresByScope']['week'] => {
  const base = makeReportFixture()
  return Object.fromEntries(scores.map(([k, v]) => [k, { ...base.score!, composite: v, axes: base.score!.axes.map((a) => ({ ...a, score: v, n })) }]))
}

describe('ScorePage: an unmeasured part is never a drop', () => {
  const noEvidence = (): ReportData => {
    const base = makeReportFixture()
    const events = base.events.filter((e) => e.event_type !== 'commit' && e.test_report === undefined && e.outcome.tests_passed === undefined && e.outcome.tests_failed === undefined && !(e.command_head === 'git' && e.command_sub === 'commit'))
    const axes = base.score!.axes.map((a) => a.axis === 'success' ? { ...a, raw: 0, score: 40, weight: 22, floorApplied: true } : a)
    return makeReportFixture({ events, score: { ...base.score!, axes } })
  }
  const successRow = (root: FakeNode): FakeNode => cls(root, 'tm-wf-missing').find((r) => r.textContent.includes('Success'))!

  test('Success held at the floor with no commit or test evidence is an outline, not measured, with the reason', () => {
    const root = renderAt('#score', noEvidence())
    const row = successRow(root)
    expect(row.textContent).toContain('not measured')
    expect(row.textContent).toContain('No commit or test result was recorded, so finishing cannot be checked.')
    expect(cls(row, 'tm-wf-outline').length).toBe(1)
    expect(cls(row, 'tm-wf-bar').length).toBe(0)
    expect(cls(row, 'tm-wf-points').length).toBe(0)
  })

  test('it is never in the headline, and the page says the score still counts its floor value', () => {
    const root = renderAt('#score', noEvidence())
    expect(cls(root, 'tm-answer-h')[0]!.textContent).not.toContain('Success')
    expect(cls(root, 'tm-wf-score')[0]!.textContent).toContain('The score still counts a fixed value for Success, which takes 13.2 points off.')
    expect(partPanel('success', noEvidence()).textContent).toContain('Success: not measured')
  })

  test('Success at the floor with commit evidence is still a drop', () => {
    const base = makeReportFixture()
    const axes = base.score!.axes.map((a) => a.axis === 'success' ? { ...a, raw: 0.1, score: 40, weight: 22, floorApplied: true } : a)
    const root = renderAt('#score', makeReportFixture({ score: { ...base.score!, axes } }))
    expect(cls(root, 'tm-wf-drop').map((r) => cls(r, 'tm-wf-name')[0]!.textContent)).toContain('Success')
  })

  test('any part with the data\'s own missingReason shows that reason and no drop', () => {
    const base = makeReportFixture()
    const axes = base.score!.axes.map((a) => a.axis === 'quality' ? { ...a, score: 30, weight: 30, missingReason: 'No test result was recorded for these tasks.' } : a)
    const root = renderAt('#score', makeReportFixture({ score: { ...base.score!, axes } }))
    const row = cls(root, 'tm-wf-missing').find((r) => r.textContent.includes('Quality'))!
    expect(row.textContent).toContain('No test result was recorded for these tasks.')
    expect(cls(row, 'tm-wf-bar').length).toBe(0)
    expect(cls(root, 'tm-answer-h')[0]!.textContent).not.toContain('Quality')
  })

  test('a dropped Success says why, and a part not used for the kind of work says so', () => {
    const data = lossy()
    data.score!.axes = data.score!.axes.map((a) => a.axis === 'success' ? axis('success', null, 0, 'no-data') : a)
    expect(renderAt('#score', data).textContent).toContain('needs commits, recorded from 0.9.0-beta.2')
    data.score!.axes = data.score!.axes.map((a) => a.axis === 'quality' ? axis('quality', null, 0, 'not-in-mode') : a)
    expect(page(renderAt('#score', data)).textContent).toContain('Not used for this kind of work: Quality.')
    expect(partPanel('quality', data).textContent).toContain('Quality not used in this mode.')
  })

  test('a gap too big to be rounding is not called rounding', () => {
    const data = lossy()
    data.score = { ...data.score!, composite: 72 }
    expect(page(renderAt('#score', data)).textContent).not.toContain('Parts are rounded')
    expect(page(renderAt('#score', lossy())).textContent).toContain('Parts are rounded, so they add up to 10.2 here.')
  })
})

describe('ScorePage: each part\'s detail is in its side panel', () => {
  const six: AxisId[] = ['success', 'reliability', 'focus', 'efficiency', 'autonomy', 'quality']

  test('every part can be opened from the page, under the hook the screenshot tool clicks', () => {
    const root = renderAt('#score', lossy())
    for (const id of six) {
      const open = all(root, (n) => n.attributes['data-more'] === `part-${id}`)
      expect([id, open.length]).toEqual([id, 1])
      expect(open[0]!.attributes.title).toStartWith(id === 'efficiency' ? 'It compares you only with yourself' : `${id[0]!.toUpperCase()}${id.slice(1)}:`)
      open[0]!.dispatch('click')
      expect(cls(root, 'tm-side-panel-title')[0]!.textContent.toLowerCase()).toStartWith(id)
    }
  })

  test('the source line says in words how the part was found', () => {
    const text = partPanel('focus', makeReportFixture()).textContent
    expect(text).toContain('Focus: 54 of 100')
    expect(text).toContain('How tightly steps stayed on the task goal')
    expect(text).toMatch(/Where Focus 54 comes from: \d+ tasks?, counted from your logs/)
    expect(text).not.toMatch(/tasks?, checked\./)
  })

  test('Focus names its loops and redone work, and links to the causes and to before and after', () => {
    const base = makeReportFixture()
    const failureModes = [
      ...base.failureModes.filter((m) => m.id !== 'loop' && m.id !== 'rework'),
      { ...base.failureModes[0]!, id: 'loop', count: 3 },
      { ...base.failureModes[0]!, id: 'rework', count: 14 },
    ]
    const panel = partPanel('focus', makeReportFixture({ failureModes }))
    expect(panel.textContent).toContain('3 repeated failing steps, 14 redone')
    const hrefs = all(panel, (n) => n.nodeName === 'a').map((n) => n.attributes.href)
    expect(hrefs).toContain('#problems/mistakes')
    expect(hrefs).toContain('#compare/runs')
  })

  test('autonomy shows its raw figure and how it maps to 0 to 100', () => {
    const base = makeReportFixture()
    const axes = base.score!.axes.map((a) => a.axis === 'autonomy' ? { ...a, raw: 7.25, score: 20, weight: 15, n: 11, dropped: null } : a)
    expect(partPanel('autonomy', makeReportFixture({ score: { ...base.score!, axes } })).textContent).toContain('Raw figure: 7.3 steps for each time you stepped in, across 11 scored tasks (capped at 100). On the 0 to 100 scale, 8 steps scores 40, 20 scores 70 and 50 or more scores 90 and up.')
  })

  test('autonomy quotes a correction you made, links to the corrections and tells denials apart', () => {
    const base = makeReportFixture()
    const axes = base.score!.axes.map((a) => a.axis === 'autonomy' ? { ...a, score: 32, weight: 10, dropped: null, n: 11 } : a)
    const events = [...base.events, { ...base.events[0]!, id: 'denied', event_type: 'friction' as const, friction_kind: 'permission_denial' as const }]
    const panel = partPanel('autonomy', makeReportFixture({ events, score: { ...base.score!, axes } }))
    expect(panel.textContent).toMatch(/You corrected it with: “[^”]+”/)
    expect(panel.textContent).toMatch(/rules? refusing (a )?calls?, not a prompt you answered/)
    const link = all(panel, (n) => n.nodeName === 'a' && /See your corrections/.test(n.textContent))[0]!
    expect(link.attributes.href).toContain('#work/tasks')
    expect(link.attributes.href).toContain('filter=correction')
  })

  test('the usual and the change against it, after 3 sessions, with what your usual means', () => {
    const base = makeReportFixture()
    const withAxis = (score: number) => ({ ...base.score!, axes: base.score!.axes.map((a) => a.axis === 'success' ? { ...a, score } : a) })
    const data = makeReportFixture({ scoresByScope: { session: { s1: withAxis(60), s2: withAxis(70), s3: withAxis(80) }, week: {} } })
    const text = partPanel('success', data).textContent
    expect(text).toContain('Your usual is 70')
    expect(text).toContain('+11 vs usual')
    expect(text).toContain(SCORE_V093_WORDS.usualMeans)
    expect(partPanel('success', makeReportFixture()).textContent).not.toContain('vs usual')
  })

  test('a part level with your usual but falling week on week does not say level with usual', () => {
    const base = makeReportFixture()
    const wk = (v: number) => ({ ...base.score!, axes: base.score!.axes.map((x) => x.axis === 'focus' ? { ...x, score: v } : x) })
    const data = makeReportFixture({ scoresByScope: { session: { s1: wk(54), s2: wk(54), s3: wk(54) }, week: { '2026-11-30': wk(70), '2026-12-07': wk(60), '2026-12-14': wk(54) } } })
    const text = partPanel('focus', data).textContent
    expect(text).not.toContain('level with usual')
    expect(text).toContain('falling')
  })

  test('each part has its weekly trend after 3 weeks, and says how many so far before that', () => {
    const one = lossy({ scoresByScope: { session: {}, week: weeksOf([['2026-12-14', 60]]) } })
    expect(partPanel('focus', one).textContent).toContain('Trend appears after 3 weeks with scores (1 so far).')
    const three = partPanel('focus', lossy({ scoresByScope: { session: {}, week: weeksOf([['2026-11-30', 70], ['2026-12-07', 51], ['2026-12-14', 34]]) } }))
    const svg = all(three, (n) => n.attributes.class === 'tm-score-trend-svg')[0]!
    const dots = all(svg, (n) => n.attributes.class === 'tm-score-trend-dot')
    const dates = all(svg, (n) => n.attributes.class === 'tm-score-trend-date')
    expect(dates.map((d) => d.textContent)).toEqual(['30 Nov', '7 Dec', '14 Dec'])
    dates.forEach((d, i) => expect(d.attributes.x).toBe(dots[i]!.attributes.cx))
    expect(all(three, (n) => n.attributes.class === 'tm-score-ref-label').map((t) => t.textContent)).toEqual(['70', '50'])
    const refs = all(svg, (n) => n.attributes.class === 'tm-score-ref').map((n) => Number(n.attributes.y1))
    for (const v of all(svg, (n) => n.attributes.class === 'tm-score-trend-val')) for (const r of refs) expect(Math.abs(Number(v.attributes.y) - 4 - r)).toBeGreaterThanOrEqual(6)
    expect(all(three, (n) => n.nodeName === 'table').length).toBe(1)
  })

  test('the trend says how many tasks each week comes from, and no two labels overlap with many weeks', () => {
    const few = partPanel('focus', lossy({ scoresByScope: { session: {}, week: weeksOf([['2026-11-30', 60], ['2026-12-07', 61], ['2026-12-14', 62]], 1) } }))
    expect(all(few, (n) => n.attributes.class === 'tm-score-trend-n').map((t) => t.textContent)).toEqual(['1 task', '1 task', '1 task'])
    for (const count of [4, 5, 9, 26]) {
      const keys = Array.from({ length: count }, (_, i): [string, number] => [new Date(Date.UTC(2026, 5, 1 + i * 7)).toISOString().slice(0, 10), 60])
      const panel = partPanel('focus', lossy({ scoresByScope: { session: {}, week: weeksOf(keys, 24) } }))
      const svg = all(panel, (n) => n.attributes.class === 'tm-score-trend-svg')[0]!
      const dots = all(svg, (n) => n.attributes.class === 'tm-score-trend-dot')
      expect(dots.length).toBe(count)
      for (const row of ['date', 'n', 'val']) {
        const labels = all(svg, (n) => n.attributes.class === `tm-score-trend-${row}`)
        const spans = labels.map((n) => {
          const x = Number(n.attributes.x)
          const w = n.textContent.length * (row === 'val' ? 7 : 5.4)
          return n.attributes['text-anchor'] === 'start' ? [x, x + w] : n.attributes['text-anchor'] === 'end' ? [x - w, x] : [x - w / 2, x + w / 2]
        })
        for (let i = 1; i < spans.length; i++) expect([count, row, spans[i]![0]! > spans[i - 1]![1]!]).toEqual([count, row, true])
        expect(labels.at(-1)!.attributes.x).toBe(dots.at(-1)!.attributes.cx)
      }
    }
  })
})

describe('ScorePage: the link to the judge', () => {
  const link = (data: ReportData): FakeNode => all(cls(renderAt('#score', data), 'tm-score-links')[0]!, (n) => n.nodeName === 'a')[0]!

  test('one link beside the method says which judge runs, or that it is off', () => {
    expect(link(JudgeFixture.data('off')).textContent).toBe('Judge: off ›')
    expect(link(JudgeFixture.data('not-asked')).textContent).toBe('Judge: off ›')
    expect(link(JudgeFixture.data('passed')).textContent).toBe('Judge: Claude Haiku ›')
    expect(link(JudgeFixture.data('passed')).attributes.href).toBe('#score/judge')
    const box = cls(renderAt('#score', JudgeFixture.data('off')), 'tm-score-links')[0]!
    expect(box.children.map((n) => n.textContent)).toEqual(['How this is worked out ›', 'Judge: off ›', 'Token efficiency ›'])
    expect(all(box, (n) => n.nodeName === 'a')[1]!.attributes.href).toBe('#score/tokens')
  })

  test('another judge is named by the report', () => {
    const data = JudgeFixture.data('passed')
    const named = (active: string, activeLabel: string): string => link({ ...data, judge: { ...data.judge, active, activeLabel } }).textContent
    expect(named('agy', 'Gemini Hydrogen (your agy)')).toBe('Judge: Gemini Hydrogen ›')
    expect(named('jev', 'Jev 1.14.0 (TypeSafe)')).toBe('Judge: Jev 1.14.0 ›')
    expect(named('claude', 'claude-haiku-9 (your Claude)')).toBe('Judge: claude-haiku-9 ›')
  })
})

test('the Success panel says who decided its tasks once more than the logs did', () => {
  const data = lossy()
  data.score!.axes = data.score!.axes.map((a) => a.axis === 'success' ? { ...a, n: 110, settled: { counts: { mark: 30, logs: 79, judge: 1, open: 0 }, disagreements: [] } } : a)
  expect(partPanel('success', data).textContent).toContain('110 tasks: 30 by your own marks, 79 by the logs, 1 by the judge.')
})

describe('ScorePage: what moved into the method panel', () => {
  const panel = (root: FakeNode): FakeNode => cls(root, 'tm-side-panel')[0]!

  test('with the judge off it says so, with a link to turn it on', () => {
    const data = lossy()
    data.score = { ...data.score!, judgeId: '' }
    data.judge = { ...data.judge, active: '', activeLabel: 'Off' }
    const root = renderAt('#score?more=method', data)
    expect(panel(root).textContent).toContain('The judge is off, so the parts it would judge are left out.')
    expect(all(panel(root), (n) => n.nodeName === 'a' && n.attributes.href === '#score/judge').length).toBeGreaterThan(0)
  })

  test('with the judge on but not counted yet, it never says the judge is off', () => {
    const data = lossy()
    data.score = { ...data.score!, judgeId: '' }
    const text = panel(renderAt('#score?more=method', data)).textContent
    expect(text).toContain('The judge is on, but its answers do not count here yet')
    expect(text).not.toContain('The judge is off')
  })

  test('a judge that counts only in Success is described by its test on whole tasks', () => {
    const data = lossy()
    data.score = { ...data.score!, judgeId: 'j', axes: data.score!.axes.map((a) => ({ ...a, judgeId: a.axis === 'success' ? 'j' : null })) }
    data.judge = { ...data.judge, tasks: { counts: { mark: 1, logs: 1, judge: 1, open: 0 }, by: {}, disagreements: [], judged: 3, marked: { sure: 30, needed: 30 }, test: { right: 28, of: 30, low: 0.79, high: 0.98 }, standing: 'passed' } }
    const text = panel(renderAt('#score?more=method', data)).textContent
    expect(text).toContain('Tested on 30 whole tasks: 28 right (want 27)')
    expect(text).not.toContain('Not tested yet')
  })

  test('on the demo the judge line says its answers are samples; on a real report it does not', () => {
    const line = (demo: boolean): string => {
      const data = lossy({ demo })
      data.score = { ...data.score!, judgeId: 'j' }
      return panel(renderAt('#score?more=method', data)).textContent
    }
    expect(line(true)).toContain('AI-judged with sample answers · ')
    expect(line(false)).toContain('AI-judged · ')
  })

  test('the session picker changes the score shown', () => {
    const base = makeReportFixture()
    const s1 = base.events[0]!.session_id
    const data = lossy({ sessionNames: { [s1]: 'First session', two: 'Second session' }, scoresByScope: { week: {}, session: { [s1]: { ...base.score!, composite: 61, computedAt: 2 }, two: { ...base.score!, composite: 79, computedAt: 1 } } } })
    const root = renderAt('#score?more=method', data)
    all(root, (n) => n.attributes['data-scope'] === 'session')[0]!.dispatch('click')
    const picker = all(root, (n) => n.attributes['data-control'] === 'session-pick')[0]!
    expect(all(picker, (n) => n.nodeName === 'option').map((o) => o.textContent)).toContain('Second session')
    picker.value = 'two'
    picker.dispatch('change')
    expect(cls(root, 'tm-wf-number')[0]!.textContent).toBe('79')
    expect(page(root).textContent).toContain('Showing one session: Second session.')
  })

  test('the week picker lists the newest first and changes the score shown', () => {
    const data = lossy({ scoresByScope: { session: {}, week: weeksOf([['2026-12-07', 58], ['2026-12-14', 79]]) } })
    const root = renderAt('#score?more=method', data)
    all(root, (n) => n.attributes['data-scope'] === 'week')[0]!.dispatch('click')
    const picker = all(root, (n) => n.attributes['data-control'] === 'week-pick')[0]!
    expect(all(picker, (n) => n.nodeName === 'option')[0]!.attributes.value).toBe('2026-12-14')
    picker.value = '2026-12-07'
    picker.dispatch('change')
    expect(cls(root, 'tm-wf-number')[0]!.textContent).toBe('58')
    expect(page(root).textContent).toContain('Showing the week of 7 Dec.')
  })

  test('the grades text says Score itself shows no letter', () => {
    expect(panel(renderAt('#score?more=method', lossy())).textContent).toContain('Score shows no letter. The grade is on Overview.')
  })

  test('hostile judge name, period and session name stay literal text', () => {
    const hostile = '<script>alert(1)</script><img src=x onerror=alert(1)>'
    const base = makeReportFixture()
    const sId = base.events[0]!.session_id
    const data = lossy({ periodLabel: hostile, sessionNames: { [sId]: hostile }, judge: { ...base.judge, activeLabel: hostile }, scoresByScope: { week: {}, session: { [sId]: base.score! } } })
    const root = renderAt('#score?more=method', data)
    all(root, (n) => n.attributes['data-scope'] === 'session')[0]!.dispatch('click')
    expect(all(root, (n) => n.nodeName === 'script' || n.nodeName === 'img').length).toBe(0)
    expect(root.textContent).toContain(hostile)
  })

  test('no early estimate note at the needed number of tasks', () => {
    const data = lossy()
    data.score = { ...data.score!, earlyEstimate: false }
    expect(cls(renderAt('#score', data), 'tm-score-notes').length).toBe(0)
  })
})

test('on a windowed report the page says the lines behind a drop come from the recent events only', () => {
  const root = renderAt('#score', lossy({ truncated: { shown: 10, total: 100 } }))
  expect(cls(root, 'tm-wf-head')[0]!.textContent).toContain('behind it, from the most recent 10 of 100 events')
})

test('efficiency that counts is not described as left out', () => {
  const data = lossy()
  data.score!.axes = data.score!.axes.map((a) => a.axis === 'efficiency' ? axis('efficiency', 60, 10) : a)
  const root = renderAt('#score?more=part-efficiency', data)
  expect(root.textContent).toContain('Efficiency: tokens and time per task against your usual.')
  expect(root.textContent).not.toContain('not counted in the score')
})

test('where "your usual" appears, one line says what it is, on a part of Score and on Overview', () => {
  const means = 'Your usual is the middle of your per-session scores in this project.'
  const base = makeReportFixture()
  const sessions = { s1: base.score!, s2: base.score!, s3: base.score! }
  expect(partPanel('focus', makeReportFixture({ scoresByScope: { session: sessions, week: {} } })).textContent).toContain(means)
  // Overview keeps method text in its side panel
  expect(renderAt('#overview?more=method').textContent).toContain(means)
})

test('the scoring mode dropdown changes the number at once, to the score for that kind of work', () => {
  const root = renderAt('#score?more=method')
  const shown = (): string => cls(root, 'tm-wf-number')[0]!.textContent
  expect(shown()).toBe('72')
  const select = all(root, (n) => n.attributes['data-control'] === 'scoring-mode')[0]!
  select.value = 'research'
  select.dispatch('change')
  expect(shown()).toBe('70')
})

describe('ScorePage autonomy: prompts and denials are told apart', () => {
  test('a denial by a rule is named and said not to count, since you were not asked', () => {
    const line = SCORE_V093_WORDS.autonomyPulls(3, 0, 1, 1)
    expect(line).toContain('3 corrections, 0 permission prompts and 1 question.')
    expect(line).toContain('The 1 permission denial on Evidence was a rule refusing a call, not a prompt you answered, so it is not counted here.')
  })

  test('without denials the sentence says nothing about them', () => {
    expect(SCORE_V093_WORDS.autonomyPulls(3, 0, 1, 0)).not.toContain('denial')
    expect(SCORE_V093_WORDS.autonomyPulls(3, 0, 1)).not.toContain('denial')
  })

  test('the autonomy panel gives the counts sentence', () => {
    const base = makeReportFixture()
    const axes = base.score!.axes.map((a) => a.axis === 'autonomy' ? { ...a, score: 32, weight: 10, dropped: null, n: 11 } : a)
    const text = partPanel('autonomy', makeReportFixture({ score: { ...base.score!, axes } })).textContent
    expect(text).toMatch(/\d+ corrections?, \d+ permission prompts? and \d+ questions?/)
    expect(text).not.toContain('No single pattern pulls Autonomy down')
  })
})

test('no filler: a part nothing names says so plainly, and the source line reads as a sentence', () => {
  // the row names corrected tasks, and the panel repeats the row: only without them is there nothing to name
  const events = makeReportFixture().events.filter((e) => e.prompt_tag !== 'correction' && !(e.command_head === 'git' && ['revert', 'restore'].includes(e.command_sub)))
  const text = partPanel('quality', makeReportFixture({ events })).textContent
  expect(text).toContain('No single pattern pulls Quality down.')
  expect(text).not.toContain('recorded for this area')
  expect(text).not.toMatch(/steps, counted\./)
})

test('trend values are whole numbers, and the table names its Tasks column', () => {
  const data = lossy({ scoresByScope: { session: {}, week: weeksOf([['2026-11-30', 70.4], ['2026-12-07', 51.6], ['2026-12-14', 34.5]]) } })
  const panel = partPanel('focus', data)
  const values = all(panel, (n) => n.attributes.class === 'tm-score-trend-val').map((n) => n.textContent)
  expect(values).toEqual(['70', '52', '35'])
  expect(all(panel, (n) => n.nodeName === 'th').map((n) => n.textContent)).toEqual(['Week', 'Focus', 'Tasks'])
})

describe('ScorePage: a part\'s panel and its row on the page say the same', () => {
  const says = (text: string): string => text.toLowerCase().replace(/[^a-z0-9 ]/g, '')
  test.each(['success', 'reliability', 'quality'] as const)('%s: the panel repeats the row\'s count', (id) => {
    const data = makeReportFixture()
    const row = cls(renderAt('#score', data), 'tm-wf-drop').find((r) => says(cls(r, 'tm-wf-name')[0]!.textContent) === id)
    if (row === undefined) throw new Error(`no row for ${id}`)
    const title = cls(row, 'tm-wf-title')[0]!.textContent
    expect(title.length).toBeGreaterThan(0)
    const panel = partPanel(id, data).textContent
    expect(says(panel)).toContain(says(title))
    expect(panel).not.toContain('No single pattern')
  })
})

test('overview and score page of a result with null grade contain no grade and never null or undefined', () => {
  const base = makeReportFixture()
  const note = 'No grade: 3 of 3 tasks that could be judged ended in a commit that no test, mark or check confirmed. A commit shows the work was saved, not that it was right.'
  const data = makeReportFixture({
    score: { ...base.score!, composite: 82.4, grade: null, gradeHeld: 'unconfirmed', notes: [note] },
  })
  const overviewText = page(renderAt('#overview', data)).textContent
  expect(overviewText).toContain('82')
  expect(overviewText).toContain('no grade')
  expect(overviewText).toContain('not whether the result is right')
  expect(METHOD_STEPS.at(-1)!.body).toContain('not whether the result is right')
  expect(overviewText).not.toContain('null')
  expect(overviewText).not.toContain('undefined')
  const scoreText = page(renderAt('#score', data)).textContent
  expect(scoreText).toContain('82')
  expect(scoreText).toContain('no grade')
  expect(scoreText).not.toContain('null')
  expect(scoreText).not.toContain('undefined')
})
