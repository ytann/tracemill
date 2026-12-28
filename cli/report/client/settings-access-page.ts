import { AXIS_LABELS } from '../../score/axis-id'
import { MODE_LABELS } from '../../score/task-mode'
import { Dom } from '../../viewer/client/dom'
import { Format } from '../../viewer/client/format'
import type { ReportData } from '../report-data'
import { CliCommand } from './cli-command'
import { CopyCommandBox } from './copy-command-box'
import type { PageContext } from './page-registry'
import { SETTINGS_WORDS } from './words/settings-words'

const W = SETTINGS_WORDS.access

/** Read-only Settings page: Agent access and trajectories (Penpot board 29). */
export class SettingsAccessPage {
  static render(host: HTMLElement, ctx: PageContext): void {
    const db = ctx.data.dbStats

    const crumb = Dom.el('a', { class: 'tm-btn-link', href: '#overview' }, SETTINGS_WORDS.breadcrumbRoot)
    crumb.addEventListener('click', (e: Event) => {
      e?.preventDefault?.()
      ctx.state.set({ openMenu: 'settings' })
      ctx.rerender()
    })

    const dbRows: Array<[string, string, boolean]> = [
      [W.whereLabel, W.whereValue, true],
      [W.sizeLabel, db ? SettingsAccessPage.formatBytes(db.sizeBytes) : W.notBuiltYet, false],
      [W.holdsLabel, db ? `${Format.thousands(db.steps)} steps · ${Format.thousands(db.tasks)} tasks · ${Format.thousands(db.sessions)} sessions` : W.notBuiltYet, false],
      [W.importedLabel, db?.migratedFrom080 ? W.importedYes : W.importedNo, false],
    ]

    const dbTable = Dom.el('table', { class: 'tm-table' },
      Dom.el('tbody', {}, ...dbRows.map(([k, v, mono]) =>
        Dom.el('tr', {},
          Dom.el('td', { class: 'tm-muted' }, k),
          Dom.el('td', mono ? { class: 'tm-mono' } : {}, v)))))

    const dbKids: (Node | string)[] = [
      Dom.el('h3', {}, W.dbHeading),
      Dom.el('p', { class: 'tm-muted' }, W.dbBody),
      dbTable,
    ]
    if (!db) {
      dbKids.push(Dom.el('p', { class: 'tm-banner', role: 'status' }, W.dbMissingNote))
      dbKids.push(CopyCommandBox.render(CliCommand.of('migrate')))
    }
    dbKids.push(Dom.el('p', { class: 'tm-muted' },
      Dom.el('strong', {}, `${W.stepThroughLink} `),
      W.stepThroughPlanned))

    const topFiles = SettingsAccessPage.topFiles(ctx.data)
    const topFile = topFiles[0]?.path || 'src/index.ts'
    const project = ctx.data.caseName ? ` --project ${ctx.data.caseName}` : ''
    const queryRows: Array<[string, string]> = [
      [CliCommand.of(`query score${project}`), SettingsAccessPage.scoreSample(ctx.data)],
      [CliCommand.of(`query failures${project} --limit 3`), SettingsAccessPage.failuresSample(ctx.data)],
      [CliCommand.of(`query hotspots${project} --limit 3`), topFiles.length ? topFiles.slice(0, 3).map((f) => f.path).join(' · ') : 'No file hotspots yet.'],
      [CliCommand.of(`query steps${project} --file ${topFile}`), SettingsAccessPage.stepsSample(topFiles[0])],
    ]

    const cliTable = Dom.el('table', { class: 'tm-table' },
      Dom.el('tbody', {}, ...queryRows.map(([cmd, sample]) =>
        Dom.el('tr', {},
          Dom.el('td', {}, CopyCommandBox.render(cmd)),
          Dom.el('td', { class: 'tm-muted' }, sample)))))

    host.appendChild(Dom.el('section', {},
      Dom.el('nav', { 'aria-label': 'Breadcrumb' }, crumb),
      Dom.el('h2', { class: 'tm-page-h' }, W.heading),
      Dom.el('p', { class: 'tm-page-sub' }, W.subtitle),
      Dom.el('section', {}, ...dbKids),
      Dom.el('hr', { class: 'tm-divider' }),
      Dom.el('section', {},
        Dom.el('h3', {}, W.cliHeading),
        cliTable),
      Dom.el('hr', { class: 'tm-divider' }),
      Dom.el('section', {},
        Dom.el('h3', {}, W.mcpHeading),
        Dom.el('p', { class: 'tm-muted' }, W.mcpNote)),
      Dom.el('p', { class: 'tm-muted' }, W.footer)))
  }

  private static formatBytes(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
    return `${Math.round(bytes)} B`
  }

  private static topFiles(data: ReportData) {
    return data.hotspots.all.files.length > 0 ? data.hotspots.all.files : data.hotspots.d30.files
  }

  private static scoreSample(data: ReportData): string {
    const score = data.score
    if (!score || score.composite === null) return 'No score computed yet.'
    const base = `${score.composite}, ${score.grade ? `grade ${score.grade}` : 'no grade'}, ${MODE_LABELS[score.mode]}.`
    if (!score.weakest) return base
    const weakAxis = score.axes.find((a) => a.axis === score.weakest)
    const weakVal = weakAxis?.score ?? '—'
    return `${base} Weakest area: ${AXIS_LABELS[score.weakest]} ${weakVal}`
  }

  private static failuresSample(data: ReportData): string {
    const mode = data.failureModes[0]
    if (mode) {
      const evIds = mode.sampleEvents.slice(0, 3).map((e) => e.id).join(', ')
      const base = `${mode.name} · ${mode.count} times · ${Format.duration(mode.lostMs)} lost`
      return evIds ? `${base} · events ${evIds}` : base
    }
    const row = data.failures.rows[0]
    if (row) {
      const name = String(row.fields.name ?? row.fields.mode ?? 'failure')
      const steps = row.fields.steps ?? 0
      return `${name} · ${steps} steps`
    }
    return 'No failures recorded yet.'
  }

  private static stepsSample(top: ReportData['hotspots']['all']['files'][number] | undefined): string {
    if (!top) return 'No steps matched yet.'
    return `${Format.thousands(top.touches)} touches, ${Format.thousands(top.troubleEvents)} trouble steps. Newest first, with failure mode`
  }
}
