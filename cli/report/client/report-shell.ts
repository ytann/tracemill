import { Dom } from '../../viewer/client/dom'
import { EventFilter } from '../../../hooks/process/analysis/event-filter'
import { SessionList } from '../../viewer/client/session-list'
import type { ReportData, ReportTab } from '../report-data'
import { CopyCommandBox } from './copy-command-box'
import { HeaderMenus } from './header-menus'
import { HealthBanners } from './health-banners'
import type { PageContext, PageRegistry } from './page-registry'
import { DemoRoute } from './demo-route'
import { ReportRouter } from './report-router'
import { ReportState, type ReportPeriod } from './report-state'
import { SidePanel } from './ui/side-panel'
import { HEALTH_BANNER_WORDS } from './words/first-run-words'
import { TROUBLESHOOT_WORDS } from './words/troubleshoot-words'

const DEMO_DISMISSED_KEY = 'tm-demo-dismissed'

const TOP_TABS: Array<{ id: ReportTab; label: string; section?: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'score', label: 'Score', section: 'score' },
  { id: 'work', label: 'Work', section: 'flow' },
  { id: 'problems', label: TROUBLESHOOT_WORDS.tabLabel, section: 'mistakes' },
  { id: 'compare', label: 'Compare', section: 'runs' },
]

const SECTIONS: Partial<Record<ReportTab, Array<{ id: string; label: string }>>> = {
  score: [
    { id: 'score', label: 'Score' },
    { id: 'judge', label: 'Judge' },
    { id: 'tokens', label: 'Token efficiency' },
  ],
  work: [
    { id: 'flow', label: 'Flow' },
    { id: 'tasks', label: 'Tasks' },
    { id: 'paths', label: 'Paths' },
    { id: 'helpers', label: 'Helpers' },
    { id: 'cost', label: 'Cost' },
  ],
  problems: [
    { id: 'mistakes', label: 'Mistakes' },
    { id: 'growth', label: 'Growth' },
    { id: 'process', label: 'How it works now' },
    { id: 'evidence', label: 'Evidence' },
    { id: 'files', label: 'Files' },
  ],
  compare: [
    { id: 'runs', label: 'Before and after' },
  ],
  harness: [
    { id: 'gaps', label: 'Gaps' },
    { id: 'growth', label: 'Growth' },
    { id: 'fixes', label: 'Fixes' },
    { id: 'process', label: 'How it works now' },
  ],
}

const DAY_MS = 86_400_000
const PERIOD_DAYS: Partial<Record<ReportPeriod, number>> = { '7d': 7, '30d': 30 }

export class ReportShell {
  private static readonly states = new WeakMap<object, ReportState>()

  /** the hash of the page; an old link is replaced by its new address first, so closing a panel or going back never lands on the old one */
  private static address(): string {
    if (typeof location === 'undefined') return ''
    const moved = ReportRouter.moved(location.hash)
    if (moved === null) return location.hash
    if (typeof history !== 'undefined') history.replaceState(history.state, '', moved)
    return moved
  }

  static render(root: HTMLElement, data: ReportData, registry?: PageRegistry): void {
    const fullHash = ReportShell.address()
    const route = DemoRoute.apply(ReportRouter.parse(fullHash), data)
    // the side panel's `more=` is not another page: history and the back link ignore it
    const hash = SidePanel.baseHash(fullHash)
    const state = ReportShell.states.get(root) ?? new ReportState()
    ReportShell.states.set(root, state)
    state.clearListeners()

    const prevScrollY = typeof window !== 'undefined' && typeof window.scrollY === 'number' ? window.scrollY : 0
    const normalizedHash = hash || '#overview'
    const sameRoute = state.lastHash === normalizedHash
    const tabChanged = state.lastTab !== null && state.lastTab !== route.tab
    if (state.lastHash !== null && state.lastHash !== normalizedHash) {
      state.openMenu = null
      const top = state.historyStack[state.historyStack.length - 1]
      if (top === normalizedHash) {
        state.historyStack.pop()
      } else {
        state.historyStack.push(state.lastHash)
        if (state.historyStack.length > 20) state.historyStack.shift()
      }
      state.prevHash = state.historyStack[state.historyStack.length - 1] ?? state.lastHash
    }
    state.lastHash = normalizedHash
    state.lastTab = route.tab

    const navigate = (nextHash: string): void => {
      if (typeof location !== 'undefined') location.hash = nextHash
      ReportShell.render(root, data, registry)
    }
    const rerender = (): void => ReportShell.render(root, data, registry)

    // read before the old page goes: a redraw of the same page keeps the panel's scroll and focus
    SidePanel.keep(sameRoute)
    Dom.clear(root)
    root.setAttribute('class', 'tm-app')

    // the stage view is full screen: no header, tabs or filters, one idea per screen
    if ((route.tab === 'problems' || route.tab === 'harness') && route.section === 'stage' && registry) {
      root.setAttribute('class', 'tm-app tm-stage-app')
      const stageHost = Dom.el('main', { class: 'tm-stage-host' })
      root.appendChild(stageHost)
      SidePanel.attach(null)
      const stageCtx: PageContext = { data, events: data.events, route, state, navigate, rerender }
      registry.get(route.tab, 'stage')?.(stageHost, stageCtx)
      return
    }

    const allRows = SessionList.rows(data.events, data.sessionNames, data.sessionBranches, data.config.thresholds.idleMs)
    const chosen = state.sessions.filter((id) => allRows.some((r) => r.id === id))
    const sessionEvents = chosen.length ? data.events.filter((e) => chosen.includes(e.session_id)) : data.events
    const days = PERIOD_DAYS[state.period]
    const from = days === undefined ? 0 : data.generatedAt - days * DAY_MS
    const filteredEvents = EventFilter.apply(sessionEvents.filter((e) => e.ts >= from), state.filter)

    const subtitleText = [data.caseName, days === undefined ? data.periodLabel : `last ${days} days`].filter(Boolean).join(' · ')
    const brand = Dom.el('div', { class: 'tm-brand' },
      Dom.el('h1', {}, 'Tracemill Report'),
      Dom.el('span', { class: 'tm-subtitle', title: subtitleText }, subtitleText))

    const tabsNav = Dom.el('nav', { class: 'tm-tabs', role: 'tablist', 'aria-label': 'Report tabs' })
    for (const t of TOP_TABS) {
      const active = route.tab === t.id
      const href = ReportRouter.link(t.id, t.section)
      const a = Dom.el('a', {
        class: active ? 'tm-tab active' : 'tm-tab',
        href,
        role: 'tab',
        'aria-selected': String(active),
      }, t.label)
      tabsNav.appendChild(a)
    }

    const hdrControls = Dom.el('div', { class: 'tm-hdr-controls' })
    const topBrandRow = Dom.el('div', { class: 'tm-top-brand' }, brand, hdrControls)
    const navBar = Dom.el('div', { class: 'tm-nav-bar' }, tabsNav)
    const header = Dom.el('header', { class: 'tm-top' }, topBrandRow, navBar)
    root.appendChild(header)

    const overlay = Dom.el('div', { class: 'tm-overlay' })
    const menus = new HeaderMenus(state, data, filteredEvents, navigate, rerender)
    if (data.demo) {
      const w = HEALTH_BANNER_WORDS.demo
      const demoBtn = Dom.el('button', {
        type: 'button',
        class: 'tm-hdr-btn tm-demo-btn',
        'data-control': 'demo-info-btn',
        'aria-expanded': String(state.openMenu === 'demo'),
        'aria-haspopup': 'dialog',
      },
      Dom.el('span', { class: 'tm-dot warn', 'aria-hidden': 'true' }),
      'Demo')
      const demoPop = Dom.el('div', { class: 'tm-popover', role: 'dialog', 'aria-label': w.title, 'data-menu': 'demo' })
      menus.registerMenu('demo', demoBtn, demoPop, (pop) => {
        pop.appendChild(Dom.el('h3', { class: 'tm-pop-title' },
          Dom.el('span', { class: 'tm-dot warn', 'aria-hidden': 'true' }),
          w.title))
        pop.appendChild(Dom.el('p', { class: 'tm-pop-note', style: 'margin: 0 0 10px;' }, w.body))
        pop.appendChild(Dom.el('p', { class: 'tm-pop-note', style: 'margin: 0 0 6px; font-weight: 600; color: var(--ink);' }, w.hint))
        pop.appendChild(CopyCommandBox.render(w.command))
      })
      hdrControls.appendChild(demoBtn)
      overlay.appendChild(demoPop)
    }
    menus.renderHeaderButtons(hdrControls, overlay)

    const sectionDefs = SECTIONS[route.tab]
    if (sectionDefs && data.events.length > 0) {
      const secLinks = Dom.el('nav', { class: 'tm-section-links', 'aria-label': 'Section tabs' })
      const effectiveSection = ReportShell.effectiveSection(route.tab, route.section)
      for (const s of sectionDefs) {
        const active = effectiveSection === s.id
        secLinks.appendChild(Dom.el('a', {
          class: active ? 'tm-section-link active' : 'tm-section-link',
          href: ReportRouter.link(route.tab, s.id),
          'aria-current': active ? 'page' : 'false',
        }, s.label))
      }
      const secControls = Dom.el('div', { class: 'tm-section-controls' })
      // Token efficiency is worked out for the whole project: nothing to pick there
      const picks = !(route.tab === 'score' && route.section === 'tokens')
      if (picks) menus.renderSectionButtons(secControls, overlay, allRows, chosen, (ids) => {
        state.set({ sessions: ids })
        rerender()
      })
      navBar.appendChild(Dom.el('div', {
        class: tabChanged ? 'tm-sections animate' : 'tm-sections',
        'data-parent-tab': route.tab,
      }, secLinks, ...(picks ? [secControls] : [])))
    }

    root.appendChild(overlay)

    const content = Dom.el('main', { class: 'tm-content' })
    root.appendChild(content)

    const panelHost = Dom.el('div', { class: 'tm-panel-host' })
    root.appendChild(panelHost)
    SidePanel.attach(panelHost)

    const hideShellBack = route.tab === 'score' && (route.section === 'benchmarks' || route.section === 'method')
    if (route.tab !== 'overview' && !hideShellBack && data.events.length > 0) {
      const stackTop = state.historyStack[state.historyStack.length - 1]
      const backTarget = stackTop && stackTop !== normalizedHash
        ? stackTop
        : (state.prevHash && state.prevHash !== normalizedHash ? state.prevHash : ReportRouter.link('overview'))
      const backRoute = ReportRouter.parse(backTarget)
      const tabLabel = TOP_TABS.find((t) => t.id === backRoute.tab)?.label ?? 'Overview'
      const sectionLabel = SECTIONS[backRoute.tab]?.find((s) => s.id === backRoute.section)?.label
      const backLabel = backRoute.tab === 'overview'
        ? '‹ Overview'
        : sectionLabel
          ? `‹ Back to ${tabLabel} · ${sectionLabel}`
          : `‹ Back to ${tabLabel}`
      const backLink = Dom.el('a', {
        class: 'tm-back-link',
        href: backTarget,
        'data-control': 'back-link',
      }, backLabel)
      backLink.addEventListener('click', (ev) => {
        ev.preventDefault()
        if (state.historyStack.length > 0 && state.historyStack[state.historyStack.length - 1] === backTarget) {
          state.historyStack.pop()
          state.lastHash = backTarget
          state.prevHash = state.historyStack[state.historyStack.length - 1] ?? null
        }
        navigate(backTarget)
      })
      const backRow = Dom.el('div', { class: 'tm-back-bar' }, backLink)
      content.appendChild(backRow)
    }

    const demoDismissed = ReportShell.isDemoDismissed()
    const showDemoBanner = Boolean(data.demo && route.tab === 'overview' && !demoDismissed)
    HealthBanners.render(content, data, {
      showDemo: showDemoBanner,
      onDismissDemo: () => {
        ReportShell.dismissDemo()
        rerender()
      },
    })
    if (data.truncated) {
      content.appendChild(Dom.el('div', { class: 'tm-banner', role: 'status' },
        `Showing the most recent ${data.truncated.shown} of ${data.truncated.total} events. The log is not changed.`))
    }

    const ctx: PageContext = { data, events: filteredEvents, route, state, navigate, rerender }

    if (typeof window !== 'undefined') {
      window.onkeydown = (e: KeyboardEvent) => {
        if (e.key === 'Tab') SidePanel.holdTab(e)
        else if (e.key === 'Escape' && SidePanel.isOpen()) SidePanel.close()
        else if (e.key === 'Escape' && state.openMenu !== null) {
          state.set({ openMenu: null })
          menus.syncMenus()
        }
      }
      window.onhashchange = () => {
        // only the panel changed: leave the page as it is
        if (SidePanel.baseHash(location.hash || '#overview') === state.lastHash) SidePanel.sync(ReportRouter.parse(location.hash).query?.more)
        else ReportShell.render(root, data, registry)
      }
    }

    content.addEventListener('click', () => {
      if (state.openMenu !== null) {
        state.set({ openMenu: null })
        menus.syncMenus()
      }
    })

    const pageHost = Dom.el('div', { class: 'tm-page-host' })
    content.appendChild(pageHost)

    // settings, and the choice of a judge, are open before anything is recorded
    if (data.events.length === 0 && route.tab !== 'settings' && !(route.tab === 'score' && route.section === 'judge')) {
      if (registry?.firstRun) registry.firstRun(pageHost, ctx)
      else pageHost.appendChild(Dom.el('p', { class: 'tm-placeholder' }, 'Nothing recorded for this project yet'))
      return
    }

    const renderer = registry?.get(route.tab, route.section)
    if (renderer) renderer(pageHost, ctx)
    else pageHost.appendChild(Dom.el('p', { class: 'tm-placeholder' }, `${route.tab} · ${route.section}`))
    SidePanel.sync(route.query?.more)

    if (sameRoute && prevScrollY > 0 && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, prevScrollY)
    }
  }

  private static isDemoDismissed(): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(DEMO_DISMISSED_KEY) === '1'
    } catch {
      return false
    }
  }

  private static dismissDemo(): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(DEMO_DISMISSED_KEY, '1')
    } catch {
      /* ignore unavailable localStorage */
    }
  }

  private static effectiveSection(tab: ReportTab, section: string): string {
    if (tab === 'work' && (section === 'step')) return 'flow'
    if (tab === 'work' && (section === 'event')) return 'tasks'
    if (tab === 'work' && (section === 'agent')) return 'helpers'
    if (tab === 'score' && (section === 'method' || section === 'benchmarks')) return 'score'
    if (tab === 'problems' && (section === 'findings' || section === 'rules')) return 'evidence'
    if (tab === 'problems' && section === 'causes') return 'mistakes'
    if (tab === 'compare' && section === 'setups') return 'runs'
    return section
  }
}
