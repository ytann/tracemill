import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { OldTabScan } from '../../evidence/old-tab-scan'
import { AXIS_IDS, AXIS_LABELS } from '../../score/axis-id'
import { FixedGradeRule } from '../../score/fixed-grade-rule'
import { ModeWeightTable } from '../../score/mode-weight-table'
import { TASK_MODES } from '../../score/task-mode'
import { makeReportFixture } from '../fixtures/report-fixture'
import type { ReportData } from '../report-data'
import { DefaultPages } from './default-pages'
import { ReportShell } from './report-shell'
import { ScoreMethodText } from './score-method-text'
import { ScorePage } from './score-page'
import { ScoreBenchmarksPage } from './score-benchmarks-page'
import { ScoreMethodPage } from './score-method-page'
import { FakeDocument, FakeNode } from '../../viewer/fixtures/fake-dom'
import { RetiredRoute } from '../fixtures/retired-route'

RetiredRoute.open()

const g = globalThis as { document?: unknown; location?: unknown; localStorage?: unknown; window?: unknown }
let saved: [unknown, unknown, unknown, unknown]
let store: Map<string, string>

const all = (root: FakeNode, pred: (n: FakeNode) => boolean): FakeNode[] => [
  ...(pred(root) ? [root] : []),
  ...root.children.flatMap((c) => all(c, pred)),
]
const serialize = (n: FakeNode): string => {
  if (n.nodeName === '#text') return n.textContent
  const attrs = Object.entries(n.attributes).map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`).join('')
  return `<${n.nodeName}${attrs}>${n.children.map(serialize).join('')}</${n.nodeName}>`
}

function makeRegistry(): DefaultPages {
  return DefaultPages.create()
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
  const doc = new FakeDocument(['app'])
  const docEl = new FakeNode('html')
  ;(doc as unknown as { documentElement: FakeNode }).documentElement = docEl
  g.document = doc
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } }
  g.location = { hash: '#score/method' }
  g.window = { onkeydown: null, onhashchange: null }
})

afterEach(() => {
  ;[g.document, g.location, g.localStorage, g.window] = saved
})

describe('ScoreMethodPage', () => {
  test('shows which weight column each task type uses, in the type names Compare setups shows', () => {
    const text = renderAt('#score/method').textContent
    expect(text).not.toContain('as the table shows')
    expect(text).toContain('Bug fixes: Fix bugs.')
    expect(text).toContain('Tests: Build features.')
    expect(text).toContain('Other work: Build features when it changed code, otherwise Research.')
  })

  test('renders 4 steps, ModeWeightTable weights, FixedGradeRule cut-offs, self-preference note, and passes OldTabScan', () => {
    const root = renderAt('#score/method')
    const text = root.textContent
    expect(text).toContain('How the score is worked out')
    expect(text).toContain('The same way Google Lighthouse scores a web page: measure, compare, weight, add up.')
    expect(text).toContain('Measure')
    expect(text).toContain('Compare')
    expect(text).toContain('Weight')
    expect(text).toContain('Add up')
    expect(text).toContain('Lighthouse (Google)')
    expect(text).toContain('SPACE (Microsoft Research, GitHub)')
    expect(text).toContain('DORA (Google)')
    expect(text).toContain('Credit scores')
    expect(text).toContain('When Claude checks Claude')
    expect(text).toContain('Open the rule list')
    expect(all(root, (n) => n.nodeName === 'a' && n.attributes.href === '#problems/evidence?tag=rules').length).toBe(1)

    // Verify weights match ModeWeightTable directly
    const table = new ModeWeightTable()
    const rows = all(root, (n) => n.nodeName === 'tr' && n.attributes['data-axis-row'] !== undefined)
    expect(rows.length).toBe(AXIS_IDS.length)
    for (const axis of AXIS_IDS) {
      const row = rows.find((r) => r.attributes['data-axis-row'] === axis)!
      expect(row).toBeDefined()
      expect(row.textContent).toContain(AXIS_LABELS[axis])
      const cells = all(row, (n) => n.nodeName === 'td')
      TASK_MODES.forEach((mode, idx) => {
        const expected = table.weights(mode)[axis]
        const cellText = cells[idx]?.textContent
        expect(cellText).toBe(expected === 0 ? 'not used' : `${expected}%`)
      })
    }

    // Verify grade cut-offs align with FixedGradeRule
    const rule = new FixedGradeRule()
    expect(rule.grade(85, [60])).toBe('A')
    expect(rule.grade(70, [50])).toBe('B')
    expect(rule.grade(55, [0])).toBe('C')
    expect(rule.grade(40, [0])).toBe('D')
    expect(rule.grade(39, [0])).toBe('E')
    expect(text).toContain('85 or more, and no area under 60')
    expect(text).toContain('70 or more, and no area under 50')
    expect(text).toContain('55 or more')
    expect(text).toContain('40 or more')
    expect(text).toContain('under 40')

    expect(OldTabScan.find(serialize(root))).toEqual([])
  })

  test('Copy the method for an LLM matches ScoreMethodText.forLlm exactly (S-12)', async () => {
    const data = makeReportFixture()
    const llmText = ScoreMethodText.forLlm(data)
    // the grade curve is the shipped one (p10 40, p50 70, p90 90), not your history; your history gives only "vs your usual"
    expect(llmText).toContain('axis_i = curve(x_i, shipped anchors: p10 is 40, p50 is 70, p90 is 90)')
    expect(llmText).toContain('score = sum(w_i * axis_i) / sum(w_i)')
    expect(llmText).toContain('When Claude checks Claude')
    // no internal names, no build stage, no promise of a ranking that does not exist, no result that was not measured
    for (const t of [llmText, renderAt('#score/method', data).textContent]) {
      expect(t).not.toMatch(/ModeWeightTable|FixedGradeRule|Backend design|ranking|loop rule: 29\/30|29 were right|100 means your best/)
    }
    expect(llmText).toContain('default-v1')

    const root = renderAt('#score/method', data)
    const cmdCode = all(root, (n) => n.attributes.class === 'tm-cmd-code')[0]
    expect(cmdCode).toBeDefined()
    expect(cmdCode.textContent).toBe(llmText)
    const copyBtn = all(root, (n) => n.nodeName === 'button' && n.textContent === 'Copy the method for an LLM')[0]
    expect(copyBtn).toBeDefined()
    const own = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: () => Promise.resolve() } } })
    copyBtn.dispatch('click')
    for (let i = 0; i < 5; i++) await Promise.resolve()
    Object.defineProperty(globalThis, 'navigator', own)
    expect(copyBtn.textContent).toBe('Copied')
  })

  test('renders hostile judge label and curveVersion as literal text', () => {
    const hostile = '<script>alert(1)</script><img src=x onerror=alert(1)>'
    const base = makeReportFixture()
    const data = makeReportFixture({
      score: { ...base.score!, curveVersion: hostile },
      judge: { ...base.judge, activeLabel: hostile },
    })
    const root = renderAt('#score/method', data)
    expect(all(root, (n) => n.nodeName.toLowerCase() === 'script').length).toBe(0)
    expect(all(root, (n) => n.nodeName.toLowerCase() === 'img').length).toBe(0)
    expect(root.textContent).toContain(hostile)
  })

  test('the formula sits under a plain heading, closed until asked for', () => {
    const root = renderAt('#score/method')
    expect(root.textContent).not.toContain('For nerds')
    const d = all(root, (n) => n.nodeName === 'details' && n.textContent.includes('The exact formula'))[0]!
    expect(d.attributes.open).toBeUndefined()
  })
})

test('the method says, for each area, what it is measured from', () => {
  const text = renderAt('#score/method').textContent
  for (const line of [
    'Success: the share of tasks that were done. Your own mark decides first, then the logs (a commit, or passing tests where commits are not recorded; a test run counts as passed only when the log holds a count of passed tests), then a judge that passed your test.',
    'Reliability: the share of steps that neither failed nor made the same call again',
    'Focus: the share of steps not in a repeated failing step or redone work',
    'Efficiency: tokens and time per task against your usual',
    'Autonomy: steps for each time you stepped in',
    'Quality: tasks that ended without a correction, a revert or a failing test',
  ]) expect(text).toContain(line)
  // which tasks the areas average, by the score's own rule
  expect(text).toContain('Each area averages the scored tasks. A scored task finished (the task ended in a commit, or a test passed after its last failure, and you did not correct it) or ran at least 3 tool calls.')
})
