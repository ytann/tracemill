import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const CASE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/

/** the case of an agy workspace. ImportAgyCommand.caseName must say the same (agy-live-guard.spec.ts); this one loads in a few ms, for hooks that run on every call */
export class AgyCase {
  /** the workspace's folder name, from a plain path, a file URI or a JSON list; agy when there is none */
  static name(raw: unknown): string {
    if (typeof raw !== 'string' || raw.trim() === '') return 'agy'
    let first = raw.trim()
    try {
      const parsed: unknown = JSON.parse(first)
      if (Array.isArray(parsed) && typeof parsed[0] === 'string') first = parsed[0]
    } catch {
      first = first.split(',')[0]?.trim() ?? first
    }
    let path = first
    if (first.startsWith('file://')) {
      try { path = fileURLToPath(first) } catch { path = first.slice('file://'.length) }
    }
    const base = basename(path.replace(/\/+$/, '')).replace(/[^A-Za-z0-9._-]/g, '_')
    return CASE.test(base) ? base : 'agy'
  }
}
