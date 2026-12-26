import type { ReportRoute, ReportTab } from '../report-data'
import { RouteRedirects } from './route-redirects'

const DEFAULT_SECTION: Record<ReportTab, string> = {
  overview: 'main',
  score: 'score',
  work: 'flow',
  problems: 'mistakes',
  compare: 'runs',
  harness: 'gaps',
  settings: 'judge',
}

const VALID_SECTIONS: Record<ReportTab, Set<string>> = {
  overview: new Set(['main']),
  score: new Set(['score', 'judge', 'tokens', 'benchmarks', 'method']),
  work: new Set(['flow', 'tasks', 'paths', 'helpers', 'cost', 'event', 'step', 'agent']),
  problems: new Set(['mistakes', 'growth', 'process', 'stage', 'causes', 'evidence', 'findings', 'files', 'rules']),
  compare: new Set(['setups', 'runs', 'cost']),
  harness: new Set(['growth', 'gaps', 'fixes', 'process', 'stage']),
  settings: new Set(['judge', 'thresholds', 'privacy', 'access']),
}

export class ReportRouter {
  static parse(hash: string): ReportRoute {
    return RouteRedirects.apply(ReportRouter.read(hash))
  }

  /** the address an old link moved to, with its id and query; null when the hash is no old link */
  static moved(hash: string): string | null {
    const old = ReportRouter.read(hash)
    const now = RouteRedirects.apply(old)
    return now === old ? null : ReportRouter.link(now.tab, now.section, now.id, now.query)
  }

  private static read(hash: string): ReportRoute {
    const raw = hash.replace(/^#/, '')
    const qIdx = raw.indexOf('?')
    const pathPart = qIdx < 0 ? raw : raw.slice(0, qIdx)
    const queryPart = qIdx < 0 ? '' : raw.slice(qIdx + 1)

    const segments = pathPart.split('/').filter(Boolean)
    const tabRaw = segments[0] as ReportTab | undefined
    if (!tabRaw || !(tabRaw in DEFAULT_SECTION)) return { tab: 'overview', section: 'main' }

    const tab: ReportTab = tabRaw
    const secRaw = segments[1]
    const section = secRaw && VALID_SECTIONS[tab].has(secRaw) ? secRaw : DEFAULT_SECTION[tab]
    const id = segments.length > 2 ? ReportRouter.decode(segments.slice(2).join('/')) : undefined
    const query = queryPart ? ReportRouter.parseQuery(queryPart) : undefined

    const route: ReportRoute = { tab, section }
    if (id !== undefined) route.id = id
    if (query && Object.keys(query).length > 0) route.query = query
    return route
  }

  static link(tab: ReportTab, section?: string, id?: string, query?: Record<string, string>): string {
    let out = `#${tab}`
    if (section && section !== 'main') out += `/${section}`
    if (id !== undefined) out += `/${encodeURIComponent(id)}`
    if (query && Object.keys(query).length > 0) {
      const qs = Object.entries(query).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
      out += `?${qs}`
    }
    return out
  }

  private static parseQuery(qs: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const pair of qs.split('&')) {
      if (!pair) continue
      const eq = pair.indexOf('=')
      if (eq < 0) out[ReportRouter.decode(pair)] = ''
      else out[ReportRouter.decode(pair.slice(0, eq))] = ReportRouter.decode(pair.slice(eq + 1))
    }
    return out
  }

  private static decode(value: string): string {
    try {
      return decodeURIComponent(value)
    } catch {
      return value
    }
  }
}
