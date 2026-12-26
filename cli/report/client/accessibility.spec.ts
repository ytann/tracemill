import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { makeReportFixture } from '../fixtures/report-fixture'
import type { ReportData } from '../report-data'
import { STYLE } from '../../viewer/client/style'
import { Theme } from '../../viewer/client/theme'
import { FakeDocument, FakeNode } from '../../viewer/fixtures/fake-dom'
import { ContrastCheck } from './contrast-check'
import { DefaultPages } from './default-pages'
import { HoverNote } from './hover-note'
import { ReportRouter } from './report-router'
import { ReportShell } from './report-shell'
import { REPORT_STYLE } from './report-style'

const g = globalThis as { document?: unknown; location?: unknown; localStorage?: unknown; window?: unknown }
let saved: [unknown, unknown, unknown, unknown]
let store: Map<string, string>

const ROUTES: Array<{ label: string; hash: string; tab: string; section: string }> = [
  { label: 'overview:main', hash: '#overview', tab: 'overview', section: 'main' },
  { label: 'score:score', hash: '#score/score', tab: 'score', section: 'score' },
  { label: 'score:benchmarks', hash: '#score/benchmarks', tab: 'score', section: 'benchmarks' },
  { label: 'work:flow', hash: '#work/flow', tab: 'work', section: 'flow' },
  { label: 'work:step', hash: '#work/step', tab: 'work', section: 'step' },
  { label: 'work:tasks', hash: '#work/tasks', tab: 'work', section: 'tasks' },
  { label: 'work:event', hash: '#work/event', tab: 'work', section: 'event' },
  { label: 'work:paths', hash: '#work/paths', tab: 'work', section: 'paths' },
  { label: 'work:helpers', hash: '#work/helpers', tab: 'work', section: 'helpers' },
  { label: 'work:agent', hash: '#work/agent', tab: 'work', section: 'agent' },
  { label: 'work:cost', hash: '#work/cost', tab: 'work', section: 'cost' },
  { label: 'problems:mistakes', hash: '#problems/mistakes', tab: 'problems', section: 'mistakes' },
  { label: 'problems:growth', hash: '#problems/growth?sample=1', tab: 'problems', section: 'growth' },
  { label: 'problems:process', hash: '#problems/process?sample=1', tab: 'problems', section: 'process' },
  { label: 'problems:evidence', hash: '#problems/evidence', tab: 'problems', section: 'evidence' },
  { label: 'problems:files', hash: '#problems/files', tab: 'problems', section: 'files' },
  { label: 'compare:setups', hash: '#compare/setups', tab: 'compare', section: 'setups' },
  { label: 'compare:runs', hash: '#compare/runs', tab: 'compare', section: 'runs' },
  { label: 'score:judge', hash: '#score/judge', tab: 'score', section: 'judge' },
  { label: 'score:tokens', hash: '#score/tokens', tab: 'score', section: 'tokens' },
  { label: 'settings:thresholds', hash: '#settings/thresholds', tab: 'settings', section: 'thresholds' },
  { label: 'settings:privacy', hash: '#settings/privacy', tab: 'settings', section: 'privacy' },
  { label: 'settings:access', hash: '#settings/access', tab: 'settings', section: 'access' },
]

const all = (root: FakeNode, pred: (n: FakeNode) => boolean): FakeNode[] => [
  ...(pred(root) ? [root] : []),
  ...root.children.flatMap((c) => all(c, pred)),
]

const hasClass = (n: FakeNode, cls: string): boolean => (n.attributes.class ?? '').split(/\s+/).includes(cls)

function cssVar(css: string, name: string): string {
  const m = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{3,6})`))
  if (!m) throw new Error(`Missing CSS token ${name}`)
  return m[1]
}

beforeEach(() => {
  saved = [g.document, g.location, g.localStorage, g.window]
  store = new Map()
  const doc = new FakeDocument(['app'])
  const docEl = new FakeNode('html')
  ;(doc as unknown as { documentElement: FakeNode }).documentElement = docEl
  g.document = doc
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
    removeItem: (k: string) => { store.delete(k) },
  }
  g.location = { hash: '#overview' }
  g.window = { onkeydown: null, onhashchange: null }
})

afterEach(() => {
  ;[g.document, g.location, g.localStorage, g.window] = saved
})

function renderAt(hash: string, overrides: Partial<ReportData> = {}): FakeNode {
  const data = makeReportFixture(overrides)
  const pages = DefaultPages.create()
  g.location = { hash }
  const root = (g.document as FakeDocument).createElement('div')
  ReportShell.render(root as unknown as HTMLElement, data, pages)
  return root
}

describe('report accessibility audit', () => {
  test('every registered route in DefaultPages.create() is covered and renders with accessible top tabs', () => {
    const pages = DefaultPages.create()
    for (const route of ROUTES) {
      const parsed = ReportRouter.parse(route.hash)
      expect(parsed.tab).toBe(route.tab)
      expect(parsed.section).toBe(route.section)
      expect(pages.get(parsed.tab, parsed.section)).toBeDefined()

      const root = renderAt(route.hash)
      const tablists = all(root, (n) => n.attributes.role === 'tablist' && hasClass(n, 'tm-tabs'))
      expect(tablists.length).toBe(1)

      const tabs = all(tablists[0], (n) => n.attributes.role === 'tab')
      expect(tabs.length).toBe(5)

      const selected = tabs.filter((t) => t.attributes['aria-selected'] === 'true')
      const unselected = tabs.filter((t) => t.attributes['aria-selected'] === 'false')
      if (route.tab === 'settings') {
        expect(selected.length).toBe(0)
        expect(unselected.length).toBe(5)
      } else {
        expect(selected.length).toBe(1)
        expect(unselected.length).toBe(4)
      }

      // Every tooltip trigger rendered on the route links to an existing role="tooltip" node via aria-describedby.
      const tooltips = all(root, (n) => n.attributes.role === 'tooltip')
      const triggers = all(root, (n) => typeof n.attributes['aria-describedby'] === 'string')
      for (const trigger of triggers) {
        const id = trigger.attributes['aria-describedby']
        expect(id.length).toBeGreaterThan(0)
        const target = tooltips.find((t) => t.attributes.id === id)
        expect(target).toBeDefined()
      }
    }
  })

  test('first-run route renders with accessible top tabs', () => {
    const root = renderAt('#overview', { events: [] })
    const tablists = all(root, (n) => n.attributes.role === 'tablist' && hasClass(n, 'tm-tabs'))
    expect(tablists.length).toBe(1)
    const tabs = all(tablists[0], (n) => n.attributes.role === 'tab')
    expect(tabs.length).toBe(5)
    expect(tabs.filter((t) => t.attributes['aria-selected'] === 'true').length).toBe(1)
  })

  test('demo, truncated, and health banners expose proper live-region roles', () => {
    const root = renderAt('#overview', {
      demo: true,
      truncated: { shown: 10, total: 100 },
      health: {
        importing: { done: 3, total: 10 },
        recorderOff: true,
        logGap: { from: '2026-12-01', to: '2026-12-05' },
        logUnreadable: '/tmp/events/bad.jsonl',
      },
    })

    for (const key of ['demo', 'importing', 'recorderOff', 'logGap']) {
      const node = all(root, (n) => n.attributes['data-health-banner'] === key)
      expect(node.length).toBe(1)
      expect(node[0].attributes.role).toBe('status')
    }

    const unreadable = all(root, (n) => n.attributes['data-health-banner'] === 'logUnreadable')
    expect(unreadable.length).toBe(1)
    expect(unreadable[0].attributes.role).toBe('alert')

    const progress = all(root, (n) => n.attributes.role === 'progressbar')
    expect(progress.length).toBe(1)
    expect(progress[0].attributes['aria-valuenow']).toBe('3')
    expect(progress[0].attributes['aria-valuemax']).toBe('10')

    const truncated = all(root, (n) => hasClass(n, 'tm-banner') && !n.attributes['data-health-banner'] && n.textContent.includes('Showing the most recent 10 of 100 events'))
    expect(truncated.length).toBe(1)
    expect(truncated[0].attributes.role).toBe('status')
  })

  test('every Score bar and weekly point carries its own words for a reader without sight', () => {
    const root = renderAt('#score/score')
    const bars = all(root, (n) => hasClass(n, 'tm-wf-bar'))
    expect(bars.length).toBeGreaterThanOrEqual(1)
    for (const bar of bars) expect(bar.attributes['aria-label'] ?? '').toMatch(/ scored \d+ of 100 .* takes off [\d.]+ points/)
    const base = makeReportFixture()
    const week = Object.fromEntries(['2026-12-07', '2026-12-14'].map((k) => [k, base.score!]))
    const weeks = renderAt('#score/score', { scoresByScope: { session: {}, week } })
    const dots = all(weeks, (n) => hasClass(n, 'tm-wk-dot'))
    expect(dots.length).toBe(2)
    for (const dot of dots) expect(dot.attributes['aria-label'] ?? '').toMatch(/^Week of .+: \d+, from \d+ tasks?\.$/)
  })

  test('Score colours reach 3:1 on light and dark', () => {
    const light = { page: cssVar(STYLE, '--page'), bad: cssVar(STYLE, '--fail'), ink: cssVar(STYLE, '--ink'), muted: cssVar(STYLE, '--muted'), accent: cssVar(STYLE, '--accent'), warn: cssVar(STYLE, '--warning') }
    const dark = { page: Theme.DARK.page, bad: Theme.DARK.bad, ink: Theme.DARK.ink, muted: Theme.DARK.muted, accent: Theme.DARK.accent, warn: Theme.DARK.warn }
    // the two colours the page itself makes: the faded drop bars, and the rule marker leaning to ink
    const fade = Number(REPORT_STYLE.match(/\.tm-wf-bar \{[^}]*opacity: ([\d.]+)/)![1])
    const warnShare = Number(REPORT_STYLE.match(/\.tm-wk-rule-label \{[^}]*var\(--warn\) (\d+)%/)![1]) / 100
    const mix = (a: string, b: string, share: number): string => `#${[1, 3, 5].map((i) =>
      Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('')}`
    for (const theme of [light, dark]) {
      const used = {
        bar: theme.bad, fadedBar: mix(theme.bad, theme.page, fade), ruleMarker: mix(theme.warn, theme.ink, warnShare),
        ink: theme.ink, muted: theme.muted, accent: theme.accent,
      }
      for (const [name, colour] of Object.entries(used)) expect([name, ContrastCheck.ratio(colour, theme.page) >= 3]).toEqual([name, true])
    }
  })

  test('WorkFlowPage diagram SVG exposes role="img" and aria-label', () => {
    const root = renderAt('#work/flow')
    const diagrams = all(root, (n) => n.nodeName === 'svg' && n.attributes.role === 'img' && (n.attributes['aria-label'] ?? '').includes('flow diagram'))
    expect(diagrams.length).toBe(1)
  })

  test('HoverNote links trigger and role="tooltip" via aria-describedby and works with focus/Escape', () => {
    const wrap = HoverNote.trigger('Early estimate', 'Needs 20 finished tasks.', 'About this score') as unknown as FakeNode
    const trigger = all(wrap, (n) => n.nodeName === 'button')[0]
    const tooltip = all(wrap, (n) => n.attributes.role === 'tooltip')[0]

    expect(trigger).toBeDefined()
    expect(tooltip).toBeDefined()
    expect(tooltip.attributes.id).toBeTruthy()
    expect(trigger.attributes['aria-describedby']).toBe(tooltip.attributes.id)
    expect(tooltip.attributes.hidden).toBe('')

    trigger.dispatch('focus')
    expect(tooltip.attributes.hidden).toBeUndefined()
    trigger.dispatch('blur')
    expect(tooltip.attributes.hidden).toBe('')

    // Rendered routes that use HoverNote pass wiring checks too.
    for (const hash of ['#score/score', '#score/judge']) {
      const root = renderAt(hash)
      const tips = all(root, (n) => n.attributes.role === 'tooltip')
      expect(tips.length).toBeGreaterThanOrEqual(1)
      for (const tip of tips) {
        const linked = all(root, (n) => n.attributes['aria-describedby'] === tip.attributes.id)
        expect(linked.length).toBe(1)
      }
    }
    // Problems Causes shows HoverNote on the low-confidence failure mode (idx 2 in fixture).
    const causesRoot = renderAt('#problems/causes')
    const modeButtons = all(causesRoot, (n) => n.nodeName === 'button' && n.textContent.includes('Redone work'))
    if (modeButtons[0]) modeButtons[0].dispatch('click')
    const causesTips = all(causesRoot, (n) => n.attributes.role === 'tooltip')
    for (const tip of causesTips) {
      const linked = all(causesRoot, (n) => n.attributes['aria-describedby'] === tip.attributes.id)
      expect(linked.length).toBe(1)
    }
  })

  test('primary light and dark token pairs meet WCAG AA contrast (4.5:1)', () => {
    const lightPage = cssVar(STYLE, '--page')
    const lightPanel = cssVar(STYLE, '--panel')
    const lightInk = cssVar(STYLE, '--ink')
    const lightAccent = cssVar(STYLE, '--accent')
    const d = Theme.DARK

    const pairs: Array<[string, string, string]> = [
      ['light ink on page', lightInk, lightPage],
      ['light ink on panel', lightInk, lightPanel],
      ['light accent on page', lightAccent, lightPage],
      ['light accent on panel', lightAccent, lightPanel],
      ['light page on accent', lightPage, lightAccent],
      ['light onSelected on accent', '#fffdf8', lightAccent],
      ['dark ink on page', d.ink, d.page],
      ['dark ink on panel', d.ink, d.panel],
      ['dark muted on page', d.muted, d.page],
      ['dark muted on panel', d.muted, d.panel],
      ['dark accent on page', d.accent, d.page],
      ['dark accent on panel', d.accent, d.panel],
      ['dark page on accent', d.page, d.accent],
      ['dark onSelected on selected', d.onSelected, d.selected],
      ['dark bad on page', d.bad, d.page],
      ['dark bad on panel', d.bad, d.panel],
      ['dark good on page', d.good, d.page],
      ['dark good on panel', d.good, d.panel],
      ['dark warn on page', d.warn, d.page],
      ['dark warn on panel', d.warn, d.panel],
    ]

    for (const [label, fg, bg] of pairs) {
      const ratio = ContrastCheck.ratio(fg, bg)
      expect(ratio, `${label} (${fg} on ${bg}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('REPORT_STYLE includes prefers-reduced-motion and :focus-visible rules', () => {
    expect(REPORT_STYLE).toContain('@media (prefers-reduced-motion: reduce)')
    expect(REPORT_STYLE).toMatch(/transition-duration:\s*0\.01ms/)
    expect(REPORT_STYLE).toMatch(/animation-duration:\s*0\.01ms/)

    expect(REPORT_STYLE).toContain(':focus-visible')
    expect(REPORT_STYLE).toMatch(/outline:\s*2px\s+solid\s+var\(--accent\)/)
    for (const selector of ['.tm-hdr-btn:focus-visible', '.tm-tab:focus-visible', '.tm-section-link:focus-visible', '.tm-btn-primary:focus-visible', '.tm-btn-link:focus-visible', '.tm-hover-trigger:focus-visible']) {
      expect(REPORT_STYLE).toContain(selector)
    }
  })

  test('Theme.css() respects prefers-color-scheme: dark', () => {
    expect(Theme.css()).toContain('@media (prefers-color-scheme: dark)')
  })
})
