import type { ProcessEvent } from '../../hooks/process/event'
import { DemoData, type Demo } from './demo-data'
import { DemoSession } from './demo-session'
import { DemoTokens } from './demo-tokens'

/** how a made-up task goes: straight through, one failed run, the same failure again, back to building, no read first, no test, left failing, or a new file written twice */
type Way = 'clean' | 'one-fix' | 'loop' | 'back' | 'blind' | 'untested' | 'left' | 'rewrite'
type Task = [request: string, way: Way, ...files: string[]]
interface Plan { id: string; day: number; hour: number; model: 'model-large' | 'model-small'; name: string; branch: string; tasks: Task[] }

const HOUR = 3_600_000
const DAY = 24 * HOUR
const FIRST = Date.UTC(2026, 11, 4)
/** the small demo names models its tests know; made-up results are never shown under a real model's name */
const MODELS: Record<string, string> = { 'claude-opus-4-6': 'model-large', 'claude-sonnet-5-5': 'model-small', 'claude-haiku-5-5': 'model-small' }

const PLANS: Plan[] = [
  { id: 'demo-a', day: -17, hour: 9, model: 'model-small', name: 'Product list and search', branch: 'feature/search', tasks: [
    ['add a product list page', 'clean', 'src/search/list.tsx', 'src/routes.ts'],
    ['add a search box above the list', 'one-fix', 'src/search/box.tsx', 'src/search/list.tsx'],
    ['fix search ignoring capital letters', 'loop', 'src/search/query.ts'],
    ['add sorting by price and name', 'clean', 'src/search/list.tsx', 'src/search/query.ts'],
    ['fix empty results showing the old list', 'back', 'src/search/list.tsx'],
    ['fix the sort order lost on reload', 'loop', 'src/search/query.ts', 'src/search/list.tsx'],
  ] },
  { id: 'demo-b', day: -16, hour: 10, model: 'model-large', name: 'Sign-in and accounts', branch: 'feature/accounts', tasks: [
    ['add a sign-in form', 'one-fix', 'src/account/login.tsx', 'src/server/session.ts'],
    ['add a password reset request', 'back', 'src/account/reset.tsx', 'src/server/session.ts'],
    ['fix the session ending after five minutes', 'clean', 'src/server/session.ts'],
    ['add an account page with the saved address', 'blind', 'src/account/profile.tsx'],
    ['fix the wrong name shown after signing out', 'clean', 'src/account/profile.tsx', 'src/server/session.ts'],
    ['fix the sign-in form sent twice on a double click', 'one-fix', 'src/account/login.tsx'],
  ] },
  { id: 'demo-c', day: -15, hour: 9, model: 'model-small', name: 'Order history', branch: 'feature/orders', tasks: [
    ['add an orders page', 'clean', 'src/orders/list.tsx', 'src/routes.ts'],
    ['add an order detail view', 'clean', 'src/orders/detail.tsx'],
    ['fix orders shown in the wrong time zone', 'loop', 'src/orders/dates.ts'],
    ['add a filter by order status', 'one-fix', 'src/orders/list.tsx'],
    ['fix the total missing on old orders', 'left', 'src/orders/detail.tsx', 'src/cart/total.ts'],
    ['fix page two repeating the first page', 'back', 'src/orders/list.tsx', 'src/server/api.ts'],
  ] },
  { id: 'demo-d', day: -14, hour: 13, model: 'model-large', name: 'Email receipts', branch: 'feature/email', tasks: [
    ['add an email receipt after payment', 'back', 'src/email/receipt.ts', 'src/server/pay.ts'],
    ['add a plain text version of the receipt', 'clean', 'src/email/receipt.ts'],
    ['fix receipts sent twice', 'one-fix', 'src/email/queue.ts'],
    ['add an unsubscribe link', 'blind', 'src/email/footer.ts'],
    ['fix the currency sign broken in mail', 'clean', 'src/email/receipt.ts'],
    ['fix the queue stopping on one bad address', 'clean', 'src/email/queue.ts'],
  ] },
  { id: 'demo-e', day: -11, hour: 9, model: 'model-large', name: 'Stock levels', branch: 'feature/stock', tasks: [
    ['add stock counts to the product page', 'clean', 'src/stock/count.ts', 'src/search/list.tsx'],
    ['add a low stock warning', 'loop', 'src/stock/warning.tsx'],
    ['fix stock going below zero', 'one-fix', 'src/stock/count.ts', 'src/server/api.ts'],
    ['add a restock date', 'clean', 'src/stock/count.ts'],
    ['fix the count not updated after a refund', 'clean', 'src/stock/count.ts', 'src/server/pay.ts'],
    ['fix the warning shown for hidden products', 'clean', 'src/stock/warning.tsx'],
  ] },
  { id: 'demo-f', day: -10, hour: 11, model: 'model-small', name: 'Reviews and ratings', branch: 'feature/reviews', tasks: [
    ['add star ratings to products', 'clean', 'src/reviews/stars.tsx'],
    ['add a review form', 'clean', 'src/reviews/form.tsx', 'src/server/api.ts'],
    ['fix reviews saved without a name', 'back', 'src/reviews/form.tsx'],
    ['add an average rating to the list', 'one-fix', 'src/reviews/stars.tsx', 'src/search/list.tsx'],
    ['fix the average counting deleted reviews', 'loop', 'src/reviews/average.ts'],
    ['fix half stars drawn as full ones', 'clean', 'src/reviews/stars.tsx'],
  ] },
  { id: 'demo-g', day: -9, hour: 9, model: 'model-large', name: 'Shipping costs', branch: 'feature/shipping', tasks: [
    ['add shipping cost by weight', 'one-fix', 'src/shipping/rates.ts', 'src/cart/total.ts'],
    ['add free shipping above fifty euros', 'back', 'src/shipping/rates.ts', 'src/cart/total.ts'],
    ['fix the wrong rate for islands', 'clean', 'src/shipping/rates.ts'],
    ['add a delivery date estimate', 'clean', 'src/shipping/dates.ts'],
    ['fix weekends counted as delivery days', 'clean', 'src/shipping/dates.ts'],
    ['fix shipping charged on empty carts', 'loop', 'src/shipping/rates.ts', 'src/cart/total.ts'],
  ] },
  { id: 'demo-h', day: -8, hour: 14, model: 'model-small', name: 'Wish list', branch: 'feature/wishlist', tasks: [
    ['add a wish list button', 'clean', 'src/wishlist/button.tsx'],
    ['add a wish list page', 'clean', 'src/wishlist/page.tsx', 'src/routes.ts'],
    ['fix items lost after signing in', 'loop', 'src/wishlist/store.ts', 'src/server/session.ts'],
    ['add moving an item to the cart', 'untested', 'src/wishlist/page.tsx', 'src/cart/store.ts'],
    ['fix the same item saved twice', 'back', 'src/wishlist/store.ts'],
    ['fix the button not working on phones', 'one-fix', 'src/wishlist/button.tsx'],
  ] },
  { id: 'demo-i', day: -4, hour: 9, model: 'model-small', name: 'Returns and refunds', branch: 'feature/refunds', tasks: [
    ['add a return request form', 'clean', 'src/refunds/form.tsx'],
    ['add refund status to the order page', 'one-fix', 'src/orders/detail.tsx', 'src/refunds/status.ts'],
    ['fix refunds allowed after sixty days', 'loop', 'src/refunds/rules.ts'],
    ['add an email when a refund is done', 'clean', 'src/refunds/status.ts', 'src/email/receipt.ts'],
    ['fix partial refunds rounding up', 'loop', 'src/refunds/rules.ts', 'src/cart/total.ts'],
    ['fix the form failing without a photo', 'left', 'src/refunds/form.tsx'],
  ] },
  { id: 'demo-j', day: -3, hour: 10, model: 'model-large', name: 'Admin tools', branch: 'feature/admin', tasks: [
    ['add an admin page for orders', 'rewrite', 'src/admin/orders.tsx', 'src/server/api.ts'],
    ['add editing a product price', 'one-fix', 'src/admin/price.tsx'],
    ['fix admins seeing test orders', 'clean', 'src/admin/orders.tsx'],
    ['add an export of orders', 'clean', 'src/admin/export.ts'],
    ['fix the export broken by commas', 'one-fix', 'src/admin/export.ts'],
    ['fix price changes shown a day late', 'clean', 'src/admin/price.tsx', 'src/server/api.ts'],
  ] },
  { id: 'demo-k', day: -2, hour: 9, model: 'model-large', name: 'Languages', branch: 'feature/languages', tasks: [
    ['add a language switch', 'loop', 'src/text/switch.tsx', 'src/routes.ts'],
    ['add German texts', 'clean', 'src/text/de.ts'],
    ['fix dates in the wrong language', 'clean', 'src/text/dates.ts'],
    ['add French texts', 'untested', 'src/text/fr.ts'],
    ['fix long words cut off on buttons', 'clean', 'src/ui/button.tsx'],
    ['fix the switch forgotten on reload', 'clean', 'src/text/switch.tsx'],
  ] },
  { id: 'demo-l', day: 5, hour: 9, model: 'model-small', name: 'Faster pages', branch: 'feature/speed', tasks: [
    ['add lazy loading for product pictures', 'clean', 'src/ui/picture.tsx', 'src/search/list.tsx'],
    ['add a cache for the product list', 'clean', 'src/server/cache.ts', 'src/server/api.ts'],
    ['fix the cache showing old prices', 'loop', 'src/server/cache.ts'],
    ['add a loading line to slow pages', 'clean', 'src/ui/loading.tsx'],
    ['fix pictures jumping while they load', 'one-fix', 'src/ui/picture.tsx'],
    ['fix the cache growing without end', 'back', 'src/server/cache.ts'],
  ] },
  { id: 'demo-m', day: 8, hour: 10, model: 'model-large', name: 'Gift cards', branch: 'feature/gift-cards', tasks: [
    ['add gift cards at checkout', 'one-fix', 'src/gifts/card.ts', 'src/cart/total.ts'],
    ['add a gift card balance page', 'clean', 'src/gifts/balance.tsx'],
    ['fix a card used twice at once', 'clean', 'src/gifts/card.ts', 'src/server/pay.ts'],
    ['add a gift message', 'back', 'src/gifts/message.tsx'],
    ['fix the balance shown before the discount', 'one-fix', 'src/gifts/balance.tsx'],
    ['fix expired cards still accepted', 'clean', 'src/gifts/card.ts'],
  ] },
  { id: 'demo-n', day: 10, hour: 9, model: 'model-small', name: 'Notifications', branch: 'feature/notify', tasks: [
    ['add a notice when an item is back', 'clean', 'src/notify/back-in-stock.ts', 'src/stock/count.ts'],
    ['add a page for notice settings', 'clean', 'src/notify/settings.tsx'],
    ['fix notices sent at night', 'back', 'src/notify/send.ts'],
    ['add a daily summary mail', 'one-fix', 'src/notify/send.ts', 'src/email/queue.ts'],
    ['fix settings not saved on phones', 'loop', 'src/notify/settings.tsx'],
    ['fix the summary sent with no news', 'clean', 'src/notify/send.ts'],
  ] },
]

/** The demo project with a month of work: the small demo's six sessions and 14 more, enough tasks on two made-up models to compare them. Nothing in it comes from a real log. */
export class DemoHistory {
  static build(): Demo {
    const small = DemoData.build()
    const names = { ...small.sessionNames, ...Object.fromEntries(PLANS.map((p) => [p.id, p.name])) }
    const branches = { ...small.sessionBranches, ...Object.fromEntries(PLANS.map((p) => [p.id, p.branch])) }
    const sessions = new Map<string, ProcessEvent[]>(PLANS.map((p) => [p.id, DemoHistory.session(p).events]))
    for (const e of small.events) {
      const event = { ...e, actor: { ...e.actor, model: MODELS[e.actor.model ?? ''] ?? e.actor.model } }
      const list = sessions.get(e.session_id)
      if (list) list.push(event)
      else sessions.set(e.session_id, [event])
    }
    const order = [...sessions].sort(([, a], [, b]) => a[0]!.ts - b[0]!.ts)
    return {
      ...small,
      events: DemoTokens.spread(order.flatMap(([, events]) => events)),
      sessionNames: Object.fromEntries(order.map(([id]) => [id, names[id]!])),
      sessionBranches: Object.fromEntries(order.map(([id]) => [id, branches[id]!])),
    }
  }

  private static session(p: Plan): DemoSession {
    const s = new DemoSession(p.id, p.day < 6 ? 'run-1' : 'run-2', FIRST + p.day * DAY + p.hour * HOUR, p.model)
    p.tasks.forEach((task, i) => DemoHistory.task(i === 0 ? s : s.after(6 + ((i * 5) % 7)), task, 20 + i * 3))
    return s
  }

  private static task(s: DemoSession, [request, way, ...files]: Task, passing: number): void {
    const main = files[0]!
    s.prompt(request, 'new_request')
    if (way === 'blind') {
      s.stage('Build').edits(...files).stage('Test').tests('ok', passing, 0).commit(request)
      return
    }
    s.stage('Explore').reads(...files)
    s.stage('Build')
    if (way === 'rewrite') s.creates(main).edits(...files.slice(1))
    else s.edits(...files)
    if (way === 'untested') {
      s.commit(request)
      return
    }
    s.stage('Test')
    if (way === 'one-fix') s.tests('fail', passing - 1, 1).stage('Fix').edits(main).stage('Test')
    if (way === 'back') s.tests('fail', passing - 2, 2).stage('Build').edits(main).stage('Test')
    if (way === 'rewrite') s.tests('fail', passing - 2, 2).stage('Build').creates(main).stage('Test')
    if (way === 'loop' || way === 'left') {
      for (let i = 0; i < 3; i++) s.tests('fail', passing - 2, 2).stage('Fix').edits(main).stage('Test')
    }
    if (way === 'left') {
      s.tests('fail', passing - 1, 1)
      return
    }
    s.tests('ok', passing, 0).commit(request)
  }
}
