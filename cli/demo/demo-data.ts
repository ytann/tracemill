import { ConfigLoader, type ProcessConfig } from '../../hooks/process/config'
import { SignalSettings } from '../../hooks/process/signals/signal-settings'
import type { ProcessEvent } from '../../hooks/process/event'
import type { AppliedRule } from '../../hooks/process/analysis/rule-effect'
import { DemoSession } from './demo-session'

export interface Demo {
  caseName: string
  events: ProcessEvent[]
  config: ProcessConfig
  sessionNames: Record<string, string>
  sessionBranches: Record<string, string>
  applied: AppliedRule[]
}

const DAY = 86_400_000
// Placed inside the 30-day window ending 2026-12-20, spanning 2 UTC weeks.
const START = Date.UTC(2026, 11, 4, 9, 0, 0)

/** A made-up project that shows every feature of the report and eval. Nothing in it comes from a real log. */
export class DemoData {
  static build(): Demo {
    const sessions = [
      DemoData.checkout(new DemoSession('demo-1', 'run-1', START, 'claude-sonnet-5-5')),
      DemoData.payments(new DemoSession('demo-2', 'run-1', START + 2 * DAY, 'claude-sonnet-5-5')),
      DemoData.rounding(new DemoSession('demo-3', 'run-1', START + 4 * DAY, 'claude-opus-4-6')),
      DemoData.webhooks(new DemoSession('demo-4', 'run-2', START + 7 * DAY, 'claude-opus-4-6')),
      DemoData.coupons(new DemoSession('demo-5', 'run-2', START + 9 * DAY, 'claude-sonnet-5-5')),
      DemoData.release(new DemoSession('demo-6', 'run-2', START + 11 * DAY, 'claude-haiku-5-5')),
    ]
    const names = [
      'Cart and checkout screens',
      'Card payments',
      'Fix rounding in totals',
      'Webhook retries and API',
      'Discount coupons and tax',
      'Release 1.0 and deploy',
    ]
    const branches = [
      'feature/checkout',
      'feature/checkout',
      'fix/rounding',
      'fix/webhooks',
      'feature/coupons',
      'main',
    ]
    return {
      caseName: 'demo-shop',
      // the demo's own stages, so that going back or skipping ahead shows up as a finding
      config: ConfigLoader.merge({
        stageOrder: ['Explore', 'Plan', 'Build', 'Test', 'Fix', 'Ship'],
        allowedSkips: ['Plan', 'Fix'],
        allowedLoops: [['Test', 'Fix']],
        // the demo keeps why a hook or permission stopped a call, which a real recording does only with content capture on
        signals: { ...SignalSettings.DEFAULTS, content: true },
      }),
      events: sessions.flatMap((s) => s.events),
      sessionNames: Object.fromEntries(sessions.map((s, i) => [s.id, names[i]])),
      sessionBranches: Object.fromEntries(sessions.map((s, i) => [s.id, branches[i]])),
      applied: [{
        id: 'demo-applied',
        text: 'Read a file before changing it.',
        target: '~/.claude/CLAUDE.md',
        kinds: ['rework'],
        ts: START + 4 * DAY,
      }],
    }
  }

  /** Session 1: 4 finished tasks + 1 correction follow-up (Build features, Research) */
  private static checkout(s: DemoSession): DemoSession {
    // t1: Build features
    s.prompt('add a cart page and a checkout button', 'new_request')
    s.stage('Explore').reads('src/app.ts', 'src/routes.ts', 'src/cart/store.ts', 'src/ui/button.tsx').think('Cart store exists; no page yet.')
    s.stage('Plan').ask('One page or a drawer for the cart?', ['Page', 'Drawer'], 'Page', 25).think('Plan: route, list, total, button.')
    s.stage('Build').creates('src/cart/page.tsx', 'src/cart/line.tsx').edits('src/routes.ts')
    s.stage('Test').tests('fail', 3, 4).stage('Fix').edits('src/cart/line.tsx').stage('Test').tests('ok', 7, 0)
    s.commit('add the cart page')

    // t2: Build features (approval)
    s.after(10).prompt('yes, go ahead and add cart quantity controls', 'approval')
    s.stage('Build').reads('src/cart/page.tsx', 'src/cart/store.ts').edits('src/cart/page.tsx', 'src/cart/store.ts')
    s.stage('Test').tests('ok', 9, 0).commit('add quantity controls')

    // t3: Build features (with syntax_edit pattern)
    s.after(10).prompt('add a summary header showing item count', 'new_request')
    s.stage('Build').edits('src/cart/page.tsx').syntaxCheck('fail', 'src/cart/page.tsx').edits('src/cart/page.tsx').syntaxCheck('ok', 'src/cart/page.tsx')
    s.stage('Test').tests('ok', 10, 0).commit('add cart item count header')

    // t4: Research (general, no edits)
    s.after(10).prompt('check how routes map to layouts', 'new_request')
    s.stage('Explore').reads('src/routes.ts', 'src/app.ts').think('Routes mount layouts directly.')
    s.stage('Test').tests('ok', 10, 0)

    // t5: correction finished cleanly
    s.after(20).prompt('no, move the total to the right in src/cart/page.tsx', 'correction')
    s.stage('Build').reads('src/cart/page.tsx').edits('src/cart/page.tsx')
    s.stage('Test').tests('ok', 11, 0).commit('move total right')
    return s
  }

  /** Session 2: 4 finished tasks (Build features, Research, Fix bugs) with loop, permission_denial, compaction */
  private static payments(s: DemoSession): DemoSession {
    // t1: Build features (with agent & permission_denial & loop)
    s.prompt('take card payments at checkout, plan it first', 'new_request')
    s.stage('Explore').reads('src/cart/store.ts', 'src/server/api.ts').research('payment intents api').agent('kb-lookup', 'Find past payment work', 6_000)
    s.stage('Plan').think('Server creates the intent; the client confirms it.')
    s.stage('Build').agent('implementer', 'Payment intent endpoint', 62_000).creates('src/server/pay.ts', 'src/cart/pay.tsx')
    s.denied('Bash', 'curl to the live payment API', 'curl')
    s.stage('Test').tests('fail', 5, 3).stage('Fix').edits('src/server/pay.ts')
    s.stage('Test').tests('fail', 5, 3).stage('Fix').edits('src/server/pay.ts')
    s.stage('Test').tests('fail', 6, 2).stage('Fix').edits('test/pay.test.ts', 'src/server/pay.ts')
    s.stage('Test').tests('ok', 8, 0).commit('take card payments')

    // t2: Fix bugs (compaction + wrong_file trigger)
    s.compaction()
    s.after(15).prompt('fix the test assertion in src/server/pay.ts', 'new_request')
    s.stage('Explore').reads('src/server/pay.ts', 'src/server/api.ts')
    s.stage('Fix').edits('src/server/pay.ts').toolError('Bash', 'timeout', 'timeout calling mock gateway', 'curl')
    s.stage('Test').tests('ok', 9, 0).commit('fix pay test assertion')

    // t3: Research
    s.after(10).prompt('list idempotency headers used by the gateway', 'new_request')
    s.stage('Explore').reads('src/server/api.ts', 'src/server/pay.ts').think('Gateway uses Idempotency-Key header.')
    s.stage('Test').tests('ok', 9, 0)

    // t4: Build features (approval)
    s.after(10).prompt('looks good, add idempotency key support', 'approval')
    s.stage('Build').edits('src/server/pay.ts', 'src/server/api.ts')
    s.stage('Test').tests('ok', 10, 0).commit('add idempotency key')

    // t5: correction
    s.after(120).prompt('why did you change the test instead of src/server/pay.ts', 'correction')
    s.stage('Fix').edits('test/pay.test.ts', 'src/server/pay.ts').stage('Test').tests('ok', 10, 0).commit('restore test assertion')
    return s
  }

  /** Session 3: 4 finished tasks (Fix bugs, Build features, Research) with rework, syntax_edit, tool_error, high_cost */
  private static rounding(s: DemoSession): DemoSession {
    // t1: Fix bugs
    s.prompt('fix totals off by one cent for three items', 'new_request')
    s.stage('Explore').reads('src/cart/total.ts', 'src/server/pay.ts')
    s.stage('Build').edits('src/cart/total.ts')
    s.stage('Test').tests('fail', 8, 2).stage('Build').edits('src/cart/total.ts').stage('Test').tests('ok', 10, 0)
    s.commit('fix cart rounding')

    // t2: Fix bugs (syntax_edit + tool_error)
    s.after(10).prompt('fix server rounding error to use integer cents', 'new_request')
    s.stage('Explore').reads('src/server/pay.ts', 'src/server/api.ts')
    s.stage('Build').edits('src/server/pay.ts').syntaxCheck('fail', 'src/server/pay.ts').edits('src/server/pay.ts', 'src/cart/total.ts')
    s.toolError('Bash', 'network', 'psql: connection refused', 'psql')
    s.stage('Test').tests('ok', 12, 0).commit('store money in cents')

    // t3: Build features
    s.after(10).prompt('add currency formatter helper for cents', 'new_request')
    s.stage('Build').edits('src/cart/total.ts', 'src/cart/page.tsx')
    s.stage('Test').tests('ok', 13, 0).commit('add currency formatter')

    // t4: Research (high_cost — no commit, stage move, or passing test)
    s.after(10).prompt('and write down why we use cents', 'new_request')
    s.reads('README.md', 'docs/money.md', 'src/cart/total.ts').bigThink(58_000)
    return s
  }

  /** Session 4: 4 finished tasks (Fix bugs, Ops, Build features) with hook_block, loop, rework */
  private static webhooks(s: DemoSession): DemoSession {
    // t1: Fix bugs (hook_block)
    s.prompt('fix webhook retry backoff failing on 503', 'new_request')
    s.stage('Explore').reads('src/server/api.ts', 'src/server/pay.ts', 'src/routes.ts')
    s.stage('Build').edits('src/server/api.ts').hookBlocked('Bash', 'pre-commit hook blocked unformatted file', 'git')
    s.stage('Test').tests('fail', 11, 2).stage('Fix').edits('src/server/api.ts').stage('Test').tests('fail', 11, 2).stage('Fix').edits('src/server/api.ts')
    s.stage('Test').tests('ok', 14, 0).commit('fix webhook backoff')

    // t2: Fix bugs (correction)
    s.after(10).prompt('no, src/server/api.ts still drops duplicate webhook events', 'correction')
    s.stage('Explore').reads('src/server/api.ts', 'src/server/pay.ts')
    s.stage('Fix').edits('src/server/api.ts', 'src/server/pay.ts')
    s.stage('Test').tests('ok', 15, 0).commit('dedupe webhook events')

    // t3: Build features
    s.after(10).prompt('add webhook route mount in router', 'new_request')
    s.stage('Build').reads('src/routes.ts').edits('src/routes.ts')
    s.stage('Test').tests('ok', 16, 0).commit('mount webhook route')

    // t4: Ops
    s.after(10).prompt('update pipeline config for webhook worker', 'new_request')
    s.stage('Build').edits('config/worker.yml')
    s.stage('Test').tests('ok', 16, 0).commit('configure webhook worker')
    return s
  }

  /** Session 5: 4 finished tasks (Build features, Fix bugs, Research) hitting shared hotspots */
  private static coupons(s: DemoSession): DemoSession {
    // t1: Build features
    s.prompt('add coupon discount calculation to cart store', 'new_request')
    s.stage('Explore').reads('src/cart/store.ts', 'src/cart/total.ts', 'src/cart/page.tsx')
    s.stage('Build').edits('src/cart/store.ts', 'src/cart/total.ts')
    s.stage('Test').tests('fail', 14, 2).stage('Fix').edits('src/cart/total.ts').stage('Test').tests('ok', 18, 0)
    s.commit('add coupon calculation')

    // t2: Build features (syntax_edit)
    s.after(10).prompt('add coupon input field to cart page', 'new_request')
    s.stage('Build').edits('src/cart/page.tsx').syntaxCheck('fail', 'src/cart/page.tsx').edits('src/cart/page.tsx')
    s.stage('Test').tests('ok', 19, 0).commit('add coupon input field')

    // t3: Fix bugs
    s.after(10).prompt('fix coupon discount applied after tax error', 'new_request')
    s.stage('Explore').reads('src/cart/total.ts', 'src/server/pay.ts', 'src/cart/store.ts')
    s.stage('Fix').edits('src/cart/total.ts', 'src/server/pay.ts')
    s.stage('Test').tests('ok', 20, 0).commit('apply coupon before tax')

    // t4: Build features (approval)
    s.after(10).prompt('yes, expose coupon validation route', 'approval')
    s.stage('Build').reads('src/routes.ts', 'src/server/api.ts').edits('src/routes.ts', 'src/server/api.ts')
    s.stage('Test').tests('ok', 21, 0).commit('expose coupon validation route')
    return s
  }

  /** Session 6: 4 finished tasks (Ops, Build features, Research) */
  private static release(s: DemoSession): DemoSession {
    // t1: Ops
    s.prompt('release 1.0', 'new_request')
    s.stage('Explore').reads('src/routes.ts', 'src/cart/store.ts', 'src/server/pay.ts')
    s.stage('Test').tests('ok', 21, 0).agent('verifier', 'Check the release against the plan', 21_000)
    s.stage('Ship').git('tag').commit('release 1.0').git('push')

    // t2: Ops (approval)
    s.after(15).prompt('ok, publish the package and deploy preview', 'approval')
    s.stage('Ship').git('push').commit('deploy preview')

    // t3: Fix bugs (quick follow-up smoke fix)
    s.after(10).prompt('fix route trailing slash crash on checkout', 'new_request')
    s.stage('Fix').reads('src/routes.ts', 'src/cart/page.tsx').edits('src/routes.ts')
    s.stage('Test').tests('ok', 22, 0).commit('fix trailing slash route')

    // t4: Build features
    s.after(10).prompt('ok, and tidy the changelog', 'approval')
    s.stage('Build').edits('CHANGELOG.md').stage('Ship').commit('changelog').git('push')
    return s
  }
}
