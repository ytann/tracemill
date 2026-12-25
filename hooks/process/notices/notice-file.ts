/** the line waiting to be shown; `count` is how often the mistake had happened when it was written */
export type PendingNotice =
  | { kind: 'more'; line: string; signature: string; count: number }
  | { kind: 'quiet'; line: string; signature: string }
  | { kind: 'score'; line: string }

/** ~/.claude/pipeline/notices/<case>.json: written after a build, read at session start, which only sets `shownAt` */
export interface Notices {
  v: 1
  pending: PendingNotice | null
  shownAt: number | null
  /** per mistake, how often it had happened at the last line about it, or when first seen, and when that was */
  seen: Record<string, { count: number; ts: number }>
  /** per mistake with a guard on: since when */
  inPlace: Record<string, number>
  /** mistakes whose "0 times" line was shown */
  quiet: string[]
}

export class NoticeFile {
  static path(pipelineDir: string, caseName: string): string {
    const s = caseName.replace(/[^A-Za-z0-9._-]/g, '_')
    return `${pipelineDir}/notices/${/^\.*$/.test(s) ? '_' : s}.json`
  }

  /** there once some build saw fewer finished tasks than a steady score needs: only then is crossing it news. No case can have this name */
  static scoreEarly(pipelineDir: string): string {
    return `${pipelineDir}/notices/.score-early`
  }

  /** there once the score line was shown, in any project */
  static scoreTold(pipelineDir: string): string {
    return `${pipelineDir}/notices/.score-told`
  }

  /** null for a missing or damaged file */
  static parse(text: string | null): Notices | null {
    if (text === null) return null
    try {
      const n = JSON.parse(text) as Partial<Notices> | null
      return n !== null && n.v === 1 && typeof n.seen === 'object' && typeof n.inPlace === 'object' && Array.isArray(n.quiet) ? (n as Notices) : null
    } catch {
      return null
    }
  }

  static text(n: Notices): string {
    return `${JSON.stringify(n)}\n`
  }

  static empty(): Notices {
    return { v: 1, pending: null, shownAt: null, seen: {}, inPlace: {}, quiet: [] }
  }
}
