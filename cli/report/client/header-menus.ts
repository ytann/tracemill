import { Dom } from '../../viewer/client/dom'
import { ScoreMethodText } from './score-method-text'
import { EventExport } from '../../../hooks/process/analysis/event-export'
import type { SessionRow } from '../../viewer/client/session-list'
import type { ProcessEvent } from '../../../hooks/process/event'
import type { ReportData } from '../report-data'
import { CopyButton } from './mistakes/copy-button'
import { ReportRouter } from './report-router'
import { ReportSessionPicker } from './report-session-picker'
import { ReportThemeSwitch } from './report-theme-switch'
import type { ReportMenu, ReportPeriod, ReportState } from './report-state'
import { SearchPopover } from './search-popover'
import { TAGS, type Tag } from '../../../hooks/process/analysis/task-tags'

/** the tags that say something went wrong; picking one keeps the whole of each task that has it */
const PROBLEMS: Tag[] = ['failed', 'tool_error', 'blocked', 'correction']

interface MenuEntry {
  id: Exclude<ReportMenu, null>
  btn: HTMLElement
  panel: HTMLElement
  draw: (panel: HTMLElement) => void
}

export class HeaderMenus {
  private readonly menus: MenuEntry[] = []

  constructor(
    private readonly state: ReportState,
    private readonly data: ReportData,
    private readonly events: ProcessEvent[],
    private readonly onNavigate: (hash: string) => void,
    private readonly onRerender: () => void,
  ) {}

  registerMenu(id: Exclude<ReportMenu, null>, btn: HTMLElement, panel: HTMLElement, draw: (panel: HTMLElement) => void): void {
    this.menus.push({ id, btn, panel, draw })
    if (this.state.openMenu === id) draw(panel)
    else panel.setAttribute('hidden', '')
    panel.addEventListener('click', (e: Event) => e?.stopPropagation?.())
    btn.addEventListener('click', (e: Event) => {
      e?.stopPropagation?.()
      const next = this.state.openMenu === id ? null : id
      this.state.set({ openMenu: next })
      this.syncMenus()
    })
  }

  syncMenus(): void {
    for (const m of this.menus) {
      const open = this.state.openMenu === m.id
      m.btn.setAttribute('aria-expanded', String(open))
      Dom.clear(m.panel)
      if (open) {
        m.panel.removeAttribute('hidden')
        m.draw(m.panel)
      } else {
        m.panel.setAttribute('hidden', '')
      }
    }
  }

  renderHeaderButtons(host: HTMLElement, overlay: HTMLElement): void {
    const searchBtn = this.menuButton('Search', 'search', overlay, (p) => this.drawSearch(p))
    const exportBtn = this.menuButton('Export ▾', 'export', overlay, (p) => this.drawExport(p))
    const settingsBtn = this.menuButton('Settings ▾', 'settings', overlay, (p) => this.drawSettings(p))
    host.appendChild(searchBtn)
    host.appendChild(exportBtn)
    host.appendChild(settingsBtn)
    host.appendChild(ReportThemeSwitch.button())
  }

  renderSectionButtons(host: HTMLElement, _overlay: HTMLElement, rows: SessionRow[], chosen: string[], onSessions: (ids: string[]) => void): void {
    const sessionsWrap = this.anchoredMenu('Sessions ▾', 'sessions', 'tm-popover tm-popover-wide tm-popover-left', (p) => {
      new ReportSessionPicker(rows, chosen, this.data.caseName, this.state, (ids) => {
        this.state.set({ openMenu: null })
        onSessions(ids)
      }).render(p)
    })
    const filtersWrap = this.anchoredMenu('Filters ▾', 'filters', 'tm-popover tm-popover-left', (p) => this.drawFilters(p))
    host.appendChild(sessionsWrap)
    host.appendChild(filtersWrap)
  }

  private anchoredMenu(text: string, id: Exclude<ReportMenu, null>, panelClass: string, draw: (panel: HTMLElement) => void): HTMLElement {
    const anchor = Dom.el('div', { class: 'tm-menu-anchor' })
    const btn = Dom.el('button', {
      type: 'button',
      class: 'tm-hdr-btn',
      'data-control': id,
      'aria-expanded': String(this.state.openMenu === id),
      'aria-haspopup': 'true',
    }, text)
    const panel = Dom.el('div', { class: panelClass, role: 'dialog', 'data-menu': id })
    this.registerMenu(id, btn, panel, draw)
    anchor.appendChild(btn)
    anchor.appendChild(panel)
    return anchor
  }

  private menuButton(text: string, id: Exclude<ReportMenu, null>, overlay: HTMLElement, draw: (panel: HTMLElement) => void): HTMLElement {
    const btn = Dom.el('button', {
      type: 'button',
      class: 'tm-hdr-btn',
      'data-control': id,
      'aria-expanded': String(this.state.openMenu === id),
      'aria-haspopup': 'true',
    }, text)
    const panel = Dom.el('div', { class: 'tm-popover', role: 'dialog', 'data-menu': id })
    this.registerMenu(id, btn, panel, draw)
    overlay.appendChild(panel)
    return btn
  }

  private drawSearch(panel: HTMLElement): void {
    const input = Dom.el('input', { type: 'search', class: 'tm-pop-input', placeholder: 'Search prompts, commands, files', value: this.state.searchQuery }) as HTMLInputElement
    const results = Dom.el('div')
    const renderHits = (q: string): void => {
      Dom.clear(results)
      const hits = SearchPopover.matches(q, this.data, this.events)
      if (!q.trim()) {
        results.appendChild(Dom.el('p', { class: 'tm-pop-note' }, 'Searches prompts, commands and files in the sessions you picked.'))
        return
      }
      if (hits.length === 0) {
        results.appendChild(Dom.el('p', { class: 'tm-pop-note' }, 'No matches in the selected sessions.'))
        return
      }
      for (const h of hits) {
        const a = Dom.el('a', { class: 'tm-pop-link', href: ReportRouter.link('work', 'event', h.eventId) },
          Dom.el('span', {}, Dom.el('strong', {}, `${h.kind} `), h.text),
          Dom.el('span', { class: 'tm-muted' }, `${h.sessionShort} ${h.time}`))
        a.addEventListener('click', () => {
          this.state.set({ openMenu: null })
          this.onNavigate(ReportRouter.link('work', 'event', h.eventId))
        })
        results.appendChild(a)
      }
    }
    input.addEventListener('input', () => {
      this.state.searchQuery = input.value ?? ''
      renderHits(this.state.searchQuery)
    })
    panel.appendChild(input)
    panel.appendChild(results)
    renderHits(this.state.searchQuery)
  }

  private drawExport(panel: HTMLElement): void {
    panel.appendChild(Dom.el('p', { class: 'tm-pop-title' }, 'Export'))
    const copy = (label: string, copied: string, text: () => string): HTMLElement => CopyButton.render(text, label, { button: 'tm-pop-link', copied })
    const copyLlm = copy('Copy as text for an AI chat', 'Copied for an LLM', () => {
      const s = this.data.score
      const scoreText = s && s.composite !== null ? `${s.composite} (${s.grade ?? 'no grade'})` : '—'
      return `${this.data.caseName} · ${this.data.periodLabel}\nScore: ${scoreText}\nEvents: ${this.events.length}`
    })
    const dlMd = Dom.el('button', { type: 'button', class: 'tm-pop-link' }, 'Download .md')
    dlMd.addEventListener('click', () => HeaderMenus.download(`${this.data.caseName || 'tracemill'}.md`, 'text/markdown', `# ${this.data.caseName}\n\nEvents: ${this.events.length}\n`))
    const dlCsv = Dom.el('button', { type: 'button', class: 'tm-pop-link' }, 'Download CSV')
    dlCsv.addEventListener('click', () => HeaderMenus.download(`${this.data.caseName || 'tracemill'}.csv`, 'text/csv', EventExport.csv(this.events, this.data.config, false)))
    const dlXes = Dom.el('button', { type: 'button', class: 'tm-pop-link' }, 'Steps for process-mining tools (XES)')
    dlXes.addEventListener('click', () => HeaderMenus.download(`${this.data.caseName || 'tracemill'}.xes`, 'application/xml', EventExport.xes(this.events, this.data.config, false, [])))
    const copyMethod = copy('Copy the score method for an LLM', 'Copied score method', () => ScoreMethodText.forLlm(this.data))
    panel.appendChild(copyLlm)
    panel.appendChild(dlMd)
    panel.appendChild(dlCsv)
    panel.appendChild(dlXes)
    panel.appendChild(copyMethod)
    panel.appendChild(Dom.el('p', { class: 'tm-pop-note' }, 'Reports contain your prompt text. Read them before you share.'))
  }

  private drawSettings(panel: HTMLElement): void {
    panel.appendChild(Dom.el('p', { class: 'tm-pop-title' }, 'Settings'))
    const navRow = (label: string, right: string, href: string): HTMLElement => {
      const a = Dom.el('a', { class: 'tm-pop-link', href },
        Dom.el('span', {}, label),
        Dom.el('span', { class: 'tm-muted' }, right))
      a.addEventListener('click', () => {
        this.state.set({ openMenu: null })
        this.onNavigate(href)
      })
      return a
    }
    panel.appendChild(navRow('Judge', `${this.data.judge.activeLabel || 'Not set'} ›`, ReportRouter.link('score', 'judge')))
    panel.appendChild(navRow('Thresholds', '›', ReportRouter.link('settings', 'thresholds')))
    panel.appendChild(navRow('Privacy and data', '›', ReportRouter.link('settings', 'privacy')))
    panel.appendChild(navRow('Agent access and trajectories', '›', ReportRouter.link('settings', 'access')))
    const themeSel = Dom.el('select', { 'aria-label': 'Theme' }) as HTMLSelectElement
    for (const [v, l] of [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as const) {
      themeSel.appendChild(Dom.el('option', { value: v }, l))
    }
    themeSel.addEventListener('change', () => {
      const v = themeSel.value as 'system' | 'light' | 'dark'
      ReportThemeSwitch.setTheme(v)
    })
    panel.appendChild(Dom.el('div', { class: 'tm-pop-row' }, Dom.el('span', {}, 'Theme'), themeSel))
  }

  private drawFilters(panel: HTMLElement): void {
    panel.appendChild(Dom.el('p', { class: 'tm-pop-title' }, 'Filters'))
    const stages = ['All', ...new Set(this.events.map((e) => e.stage).filter(Boolean))]
    const stageSel = Dom.el('select', { 'aria-label': 'Stage' }) as HTMLSelectElement
    for (const s of stages) {
      const opt = Dom.el('option', { value: s === 'All' ? '' : s }, s)
      if ((this.state.filter.stages?.[0] ?? '') === (s === 'All' ? '' : s)) opt.setAttribute('selected', 'selected')
      stageSel.appendChild(opt)
    }
    const kindSel = Dom.el('select', { 'aria-label': 'Kind of problem' }) as HTMLSelectElement
    for (const [v, l] of [['', 'All'], ...TAGS.filter(([t]) => PROBLEMS.includes(t))]) {
      const opt = Dom.el('option', { value: v }, l)
      if ((this.state.filter.tags?.[0] ?? '') === v) opt.setAttribute('selected', 'selected')
      kindSel.appendChild(opt)
    }
    const periodSel = Dom.el('select', { 'aria-label': 'Period' }) as HTMLSelectElement
    for (const [v, l] of [['all', 'All history'], ['30d', 'Last 30 days'], ['7d', 'Last 7 days']] as const) {
      const opt = Dom.el('option', { value: v }, l)
      if (this.state.period === v) opt.setAttribute('selected', 'selected')
      periodSel.appendChild(opt)
    }
    panel.appendChild(Dom.el('div', { class: 'tm-pop-row' }, Dom.el('span', {}, 'Stage'), stageSel))
    panel.appendChild(Dom.el('div', { class: 'tm-pop-row' }, Dom.el('span', {}, 'Kind of problem'), kindSel))
    panel.appendChild(Dom.el('div', { class: 'tm-pop-row' }, Dom.el('span', {}, 'Type of task'), Dom.el('span', { class: 'tm-muted' }, this.state.taskType ?? 'All')))
    panel.appendChild(Dom.el('div', { class: 'tm-pop-row' }, Dom.el('span', {}, 'Period'), periodSel))
    const clearBtn = Dom.el('button', { type: 'button', class: 'tm-btn-link' }, 'Clear all')
    clearBtn.addEventListener('click', () => {
      this.state.set({ filter: {}, taskType: null, period: 'all', openMenu: null })
      this.onRerender()
    })
    const applyBtn = Dom.el('button', { type: 'button', class: 'tm-btn-primary' }, 'Show results')
    applyBtn.addEventListener('click', () => {
      const filter = { ...this.state.filter }
      if (stageSel.value) filter.stages = [stageSel.value]
      else delete filter.stages
      if (kindSel.value) filter.tags = [kindSel.value]
      else delete filter.tags
      this.state.set({ filter, period: (periodSel.value || 'all') as ReportPeriod, openMenu: null })
      this.onRerender()
    })
    panel.appendChild(Dom.el('div', { class: 'tm-pop-row' }, clearBtn, applyBtn))
  }

  static download(filename: string, mime: string, content: string): void {
    if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return
    const url = URL.createObjectURL(new Blob([content], { type: mime }))
    const a = Dom.el('a', { href: url, download: filename })
    document.body?.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }
}
