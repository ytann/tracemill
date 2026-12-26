import type { ReportTab } from '../report-data'
import { CompareRunsPage } from './compare-runs-page'
import { CostPage } from './cost/cost-page'
import { CompareSetupsPage } from './compare-setups-page'
import { FirstRunPage } from './first-run-page'
import { HarnessGrowthPage } from './harness/harness-growth-page'
import { HarnessProcessPage } from './harness/harness-process-page'
import { HarnessStagePage } from './harness/harness-stage-page'
import { JudgePage } from './judge/judge-page'
import { MistakesPage } from './mistakes/mistakes-page'
import { OverviewPage } from './overview-page'
import type { PageRegistry, PageRenderer } from './page-registry'
import { ProblemsEvidencePage } from './problems-evidence-page'
import { ProblemsFilesPage } from './problems-files-page'
import { ScoreBenchmarksPage } from './score-benchmarks-page'
import { ScorePage } from './score-page'
import { SettingsAccessPage } from './settings-access-page'
import { SettingsPrivacyPage } from './settings-privacy-page'
import { SettingsThresholdsPage } from './settings-thresholds-page'
import { TokenEfficiencyPage } from './tokens/token-efficiency-page'
import { WorkEventDetailPage } from './work-event-detail-page'
import { WorkFlowPage } from './work-flow-page'
import { WorkHelpersPage } from './work-helpers-page'
import { WorkPathsPage } from './work-paths-page'
import { WorkTasksPage } from './work-tasks-page'

export class DefaultPages implements PageRegistry {
  private readonly map = new Map<string, PageRenderer>()
  firstRun?: PageRenderer

  register(tab: ReportTab, section: string, renderer: PageRenderer): this {
    this.map.set(`${tab}:${section}`, renderer)
    return this
  }

  get(tab: ReportTab, section: string): PageRenderer | undefined {
    return this.map.get(`${tab}:${section}`)
  }

  static create(): DefaultPages {
    const pages = new DefaultPages()
    pages.firstRun = FirstRunPage.render
    pages
      .register('overview', 'main', OverviewPage.render)
      .register('score', 'score', ScorePage.render)
      .register('score', 'judge', JudgePage.render)
      .register('score', 'tokens', TokenEfficiencyPage.render)
      .register('score', 'benchmarks', ScoreBenchmarksPage.render)
      .register('work', 'flow', WorkFlowPage.render)
      .register('work', 'step', WorkFlowPage.render)
      .register('work', 'tasks', WorkTasksPage.render)
      .register('work', 'event', (host, ctx) => WorkEventDetailPage.render(host, ctx, ctx.route.id ?? ''))
      .register('work', 'paths', WorkPathsPage.render)
      .register('work', 'helpers', WorkHelpersPage.render)
      .register('work', 'agent', (host, ctx) => WorkHelpersPage.render(host, ctx, ctx.route.id))
      .register('work', 'cost', CostPage.render)
      .register('problems', 'mistakes', MistakesPage.render)
      .register('problems', 'growth', HarnessGrowthPage.render)
      .register('problems', 'process', HarnessProcessPage.render)
      .register('problems', 'stage', HarnessStagePage.render)
      .register('problems', 'evidence', ProblemsEvidencePage.render)
      .register('problems', 'files', (host, ctx) => ProblemsFilesPage.render(host, ctx, ctx.route.id))
      .register('compare', 'setups', CompareSetupsPage.render)
      .register('compare', 'runs', CompareRunsPage.render)
      .register('settings', 'thresholds', SettingsThresholdsPage.render)
      .register('settings', 'privacy', SettingsPrivacyPage.render)
      .register('settings', 'access', SettingsAccessPage.render)
    return pages
  }
}
