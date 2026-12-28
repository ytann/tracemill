import type { GuardRule } from './guard-rule'
import { GuardRuleReader } from './guard-rule-reader'

/** 'watch' only counts what the rule would have done; 'on' lets it act */
export type GuardMode = 'watch' | 'on'
export interface LiveGuard { mode: GuardMode; rule: GuardRule }

/** the rules a user switched on for one project, in ~/.claude/pipeline/guards/<case>.json; a rule that is not exactly right is left out */
export class GuardFile {
  static path(pipelineDir: string, caseName: string): string {
    return `${pipelineDir}/guards/${GuardFile.safe(caseName)}.json`
  }

  /** one file per session, so two sessions never write the same one */
  static firesDir(pipelineDir: string, caseName: string): string {
    return `${pipelineDir}/guards/${GuardFile.safe(caseName)}`
  }

  static parse(text: string | null): LiveGuard[] {
    if (text === null) return []
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      return []
    }
    const file = raw as { v?: unknown; guards?: unknown } | null
    if (typeof file !== 'object' || file === null || file.v !== 1 || !Array.isArray(file.guards)) return []
    const out = new Map<string, LiveGuard>()
    for (const g of file.guards as ({ mode?: unknown; rule?: unknown } | null)[]) {
      const rule = GuardRuleReader.parse(g?.rule)
      if (rule !== null && (g?.mode === 'watch' || g?.mode === 'on')) out.set(rule.id, { mode: g.mode, rule })
    }
    return [...out.values()]
  }

  /** true when `parse` leaves nothing out: only then may the file be written anew */
  static whole(text: string | null): boolean {
    if (text === null) return true
    try {
      const file = JSON.parse(text) as { v?: unknown; guards?: unknown } | null
      return typeof file === 'object' && file !== null && file.v === 1 && Array.isArray(file.guards) && file.guards.length === GuardFile.parse(text).length
    } catch {
      return false
    }
  }

  static text(guards: LiveGuard[]): string {
    return `${JSON.stringify({ v: 1, guards }, null, 2)}\n`
  }

  private static safe(name: string): string {
    const s = name.replace(/[^A-Za-z0-9._-]/g, '_')
    return /^\.*$/.test(s) ? '_' : s
  }
}
