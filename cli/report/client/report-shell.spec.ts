import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { ReportShell } from './report-shell'
import { OldTabScan } from '../../evidence/old-tab-scan'
import { DemoData } from '../../demo/demo-data'
import { FakeDocument, FakeNode } from '../../viewer/fixtures/fake-dom'
import type { ReportData } from '../report-data'

const demo = DemoData.build()
const g = globalThis as { document?: unknown; location?: unknown; localStorage?: unknown; window?: unknown }
let saved: [unknown, unknown, unknown, unknown]
let store: Map<string, string>

function makeData(overrides: Partial<ReportData> = {}): ReportData {
  return {
    caseName: 'demo-shop',
    periodLabel: 'last 30 days',
    generatedAt: Date.UTC(2026, 11, 20),
    cliPath: '/tmp/cli/main.ts',
    eventsRoot: '/tmp/events',
    pipelineDir: '/tmp/pipeline',
    events: demo.events,
    config: demo.config,
    dismissed: [],
    sessionNames: demo.sessionNames,
    sessionBranches: demo.sessionBranches,
    truncated: null,
    score: null,
    scoresByMode: { build: null, fix: null, research: null, ops: null },
    scoresByScope: { session: {}, week: {} },
    usualScore: null,
    hotspots: { all: { case_name: 'demo-shop', window: 'all', generatedAt: 0, totalFiles: 0, rankedFiles: 0, files: [], signalsMissing: [] }, d30: { case_name: 'demo-shop', window: '30d', generatedAt: 0, totalFiles: 0, rankedFiles: 0, files: [], signalsMissing: [] } },
    failures: { kind: 'failures', columns: [], rows: [], total: 0, cut: false, note: null, content: 'off', notices: [] },
    failureModes: [],
    benchmarks: null,
    judge: { active: 'claude', activeLabel: 'Your Claude (Haiku)', localFound: null, rows: [], tokensUsed: 0 },
    dbStats: null,
    health: undefined,
    demo: false,
    evidenceAudit: { shown: 0, total: 0, missing: [] },
    contentOn: false,
    ...overrides,
  }
}

const all = (root: FakeNode, pred: (n: FakeNode) => boolean): FakeNode[] => [...(pred(root) ? [root] : []), ...root.children.flatMap((c) => all(c, pred))]
const cls = (root: FakeNode, name: string): FakeNode[] => all(root, (n) => (n.attributes.class ?? '').split(' ').includes(name))
const serialize = (n: FakeNode): string => {
  if (n.nodeName === '#text') return n.textContent
  const attrs = Object.entries(n.attributes).map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`).join('')
  return `<${n.nodeName}${attrs}>${n.children.map(serialize).join('')}</${n.nodeName}>`
}

beforeEach(() => {
  saved = [g.document, g.location, g.localStorage, g.window]
  store = new Map()
  const doc = new FakeDocument(['app'])
  const docEl = new FakeNode('html')
  ;(doc as unknown as { documentElement: FakeNode }).documentElement = docEl
  g.document = doc
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } }
  g.location = { hash: '#overview' }
  g.window = { onkeydown: null, onhashchange: null }
})
afterEach(() => {
  ;[g.document, g.location, g.localStorage, g.window] = saved
})

function renderAt(hash: string, data = makeData()): FakeNode {
  g.location = { hash }
  const root = (g.document as FakeDocument).createElement('div')
  ReportShell.render(root as unknown as HTMLElement, data)
  return root
}

describe('ReportShell', () => {
  test('renders exact header, project name, five tabs, and header controls at #overview', () => {
    const root = renderAt('#overview')
    expect(all(root, (n) => n.nodeName === 'h1')[0].textContent).toBe('Tracemill Report')
    expect(cls(root, 'tm-subtitle')[0].textContent).toBe('demo-shop · last 30 days')
    expect(cls(root, 'tm-tab').map((t) => t.textContent)).toEqual(['Overview', 'Score', 'Work', 'Troubleshoot', 'Compare'])
    expect(cls(root, 'tm-tab')[0].attributes.class).toContain('active')
    expect(cls(root, 'tm-sections').length).toBe(0)
    expect(all(root, (n) => n.attributes['data-control'] === 'search').length).toBe(1)
    expect(all(root, (n) => n.attributes['data-control'] === 'export').length).toBe(1)
    expect(all(root, (n) => n.attributes['data-control'] === 'settings').length).toBe(1)
    expect(all(root, (n) => n.attributes['data-control'] === 'theme').length).toBe(1)
  })

  test('renders exact sections for Score, Work, Problems, Compare, and Settings routes', () => {
    expect(cls(renderAt('#score/benchmarks'), 'tm-section-link').map((a) => a.textContent)).toEqual(['Score', 'Judge', 'Token efficiency'])
    expect(cls(renderAt('#work/flow'), 'tm-section-link').map((a) => a.textContent)).toEqual(['Flow', 'Tasks', 'Paths', 'Helpers', 'Cost'])
    expect(cls(renderAt('#problems/causes'), 'tm-section-link').map((a) => a.textContent)).toEqual(['Mistakes', 'Growth', 'How it works now', 'Evidence', 'Files'])
    expect(cls(renderAt('#compare/setups'), 'tm-section-link').map((a) => a.textContent)).toEqual(['Before and after'])
    expect(cls(renderAt('#settings/judge'), 'tm-section-link').map((a) => a.textContent)).toEqual(['Score', 'Judge', 'Token efficiency'])
    expect(cls(renderAt('#settings/privacy'), 'tm-sections').length).toBe(0)
  })

  test('routes folded into v0.9.3 pages still open and mark their parent section', () => {
    const active = (hash: string) => cls(renderAt(hash), 'tm-section-link').filter((a) => a.attributes['aria-current'] === 'page').map((a) => a.textContent)
    expect(active('#score/method')).toEqual(['Score'])
    expect(active('#settings/judge')).toEqual(['Judge'])
    expect(active('#problems/findings')).toEqual(['Evidence'])
    expect(active('#problems/rules')).toEqual(['Evidence'])
    expect(active('#compare/setups')).toEqual(['Before and after'])
  })

  test('passes OldTabScan with zero hits across every tab', () => {
    for (const hash of ['#overview', '#score/benchmarks', '#work/flow', '#problems/causes', '#compare/setups', '#settings/judge']) {
      expect(OldTabScan.find(serialize(renderAt(hash)))).toEqual([])
    }
  })

  test('menus open one at a time and Escape closes the open menu without re-rendering page content', () => {
    const root = renderAt('#work/flow')
    const pageHost = cls(root, 'tm-page-host')[0]
    const searchBtn = all(root, (n) => n.attributes['data-control'] === 'search')[0]
    const exportBtn = all(root, (n) => n.attributes['data-control'] === 'export')[0]
    const settingsBtn = all(root, (n) => n.attributes['data-control'] === 'settings')[0]
    searchBtn.dispatch('click')
    expect(cls(root, 'tm-popover').filter((p) => p.attributes.hidden === undefined).length).toBe(1)
    expect(cls(root, 'tm-page-host')[0]).toBe(pageHost)
    exportBtn.dispatch('click')
    expect(cls(root, 'tm-popover').filter((p) => p.attributes.hidden === undefined).length).toBe(1)
    expect(exportBtn.attributes['aria-expanded']).toBe('true')
    expect(searchBtn.attributes['aria-expanded']).toBe('false')
    expect(cls(root, 'tm-page-host')[0]).toBe(pageHost)
    settingsBtn.dispatch('click')
    expect(cls(root, 'tm-popover').filter((p) => p.attributes.hidden === undefined).length).toBe(1)
    expect(settingsBtn.attributes['aria-expanded']).toBe('true')
    expect(exportBtn.attributes['aria-expanded']).toBe('false')
    expect(cls(root, 'tm-page-host')[0]).toBe(pageHost)
    const onKey = (g.window as { onkeydown: ((e: { key: string }) => void) | null }).onkeydown
    onKey?.({ key: 'Escape' })
    expect(cls(root, 'tm-popover').filter((p) => p.attributes.hidden === undefined).length).toBe(0)
    expect(settingsBtn.attributes['aria-expanded']).toBe('false')
    expect(cls(root, 'tm-page-host')[0]).toBe(pageHost)
  })

  test('dark switch works even when localStorage throws SecurityError', () => {
    g.localStorage = {
      getItem: () => { throw new Error('SecurityError') },
      setItem: () => { throw new Error('SecurityError') },
    }
    const root = renderAt('#overview')
    const themeBtn = all(root, (n) => n.attributes['data-control'] === 'theme')[0]
    expect(() => themeBtn.dispatch('click')).not.toThrow()
    const docEl = (g.document as unknown as { documentElement: FakeNode }).documentElement
    expect(docEl.attributes['data-theme']).toBe('dark')
  })

  test('empty case name omits dangling separator', () => {
    const root = renderAt('#overview', makeData({ caseName: '', periodLabel: '' }))
    expect(cls(root, 'tm-subtitle')[0].textContent).toBe('')
  })

  test('500 sessions render cleanly inside the Sessions picker', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({
      ...demo.events[0],
      id: `e-${i}`,
      session_id: `s-${i}`,
      ts: 1_700_000_000_000 + i * 1000,
    }))
    const root = renderAt('#work/flow', makeData({ events: many }))
    const btn = all(root, (n) => n.attributes['data-control'] === 'sessions')[0]
    btn.dispatch('click')
    expect(cls(root, 'sessions-row').length).toBe(500)
  })

  test('hostile HTML in caseName, sessionNames, branch, and prompt stays literal text', () => {
    const hostile = '<script>alert(1)</script><img src=x onerror=alert(1)>'
    const events = [{ ...demo.events[0], id: 'hx', intent: hostile }]
    const root = renderAt('#overview', makeData({
      caseName: hostile,
      events,
      sessionNames: { [events[0].session_id]: hostile },
      sessionBranches: { [events[0].session_id]: hostile },
    }))
    expect(all(root, (n) => n.nodeName.toLowerCase() === 'script').length).toBe(0)
    expect(all(root, (n) => n.nodeName.toLowerCase() === 'img').length).toBe(0)
    expect(cls(root, 'tm-subtitle')[0].textContent).toContain(hostile)
  })

  test('Stage, Kind of problem and Period really narrow what the pages get', () => {
    const now = Date.UTC(2026, 11, 20)
    const day = 86_400_000
    const base = { ...demo.events[0], event_type: 'tool_call' as const, raw_tool: 'Bash', outcome: { status: 'ok' as const }, friction_kind: undefined }
    const events = [
      { ...base, id: 'old', ts: now - 40 * day, stage: 'build', task_id: 'a' },
      { ...base, id: 'bad', ts: now - 2 * day, stage: 'build', task_id: 'b', outcome: { status: 'fail' as const } },
      { ...base, id: 'new', ts: now - day, stage: 'review', task_id: 'c' },
    ]
    let seen: string[] = []
    const registry = { get: () => (_: unknown, ctx: { events: { id: string }[] }) => { seen = ctx.events.map((e) => e.id) } } as never
    g.location = { hash: '#work/flow' }
    const root = new FakeNode('div')
    ReportShell.render(root as never, makeData({ events, sessionNames: {} }), registry)
    expect(seen).toEqual(['old', 'bad', 'new'])
    const pick = (label: string, value: string): void => {
      all(root, (n) => n.attributes['data-control'] === 'filters')[0]!.dispatch('click')
      for (const s of all(root, (n) => n.nodeName.toLowerCase() === 'select')) {
        const chosen = all(s, (n) => n.attributes.selected !== undefined)[0]
        ;(s as unknown as { value: string }).value = s.attributes['aria-label'] === label ? value : chosen?.attributes.value ?? ''
      }
      all(root, (n) => n.nodeName.toLowerCase() === 'button' && n.textContent === 'Show results')[0]!.dispatch('click')
    }
    pick('Period', '7d')
    expect(seen).toEqual(['bad', 'new'])
    expect(root.textContent).toContain('last 7 days')
    pick('Stage', 'review')
    expect(seen).toEqual(['new'])
    pick('Stage', '')
    pick('Kind of problem', 'failed')
    expect(seen).toEqual(['bad'])
  })
})
