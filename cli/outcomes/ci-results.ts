import type { CiResult } from './commit-outcome'

const FULL_SHA = /^[0-9a-f]{40}$/
const SHORT_SHA = /^[0-9a-f]{7,39}$/
const RANK: Record<CiResult, number> = { other: 1, passed: 2, failed: 3 }

/** CI run results loaded from `gh run list --json headSha,conclusion,status`. */
export class CiResults {
  private readonly bySha: Map<string, CiResult>

  private constructor(bySha: Map<string, CiResult>) {
    this.bySha = bySha
  }

  /** Parse the JSON output of `gh run list --json headSha,conclusion,status`. */
  static parse(text: string): CiResults {
    let parsed: unknown
    try {
      // some editors and shells put a byte order mark in front
      parsed = JSON.parse(text.replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('CI file is not valid JSON.')
    }
    if (!Array.isArray(parsed)) throw new Error('CI file must hold a JSON array of runs.')
    const bySha = new Map<string, CiResult>()
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        throw new Error('Each CI run must be a JSON object.')
      }
      const run = item as Record<string, unknown>
      if (typeof run.headSha !== 'string' || run.headSha.trim() === '') {
        throw new Error('Each CI run must have a string headSha.')
      }
      // Unfinished runs are ignored, and so is a status that cannot be read.
      if (run.status !== undefined && (typeof run.status !== 'string' || run.status.toLowerCase() !== 'completed')) continue
      if (typeof run.conclusion !== 'string' || run.conclusion.trim() === '') continue
      const result = CiResults.classify(run.conclusion)
      const sha = run.headSha.trim().toLowerCase()
      const prev = bySha.get(sha)
      if (prev === undefined || RANK[result] > RANK[prev]) bySha.set(sha, result)
    }
    return new CiResults(bySha)
  }

  /** Combined CI result for a full or 7+ char hex commit sha, or null when none finished. */
  of(sha: string): CiResult | null {
    const key = sha.toLowerCase()
    if (FULL_SHA.test(key)) return this.bySha.get(key) ?? null
    if (!SHORT_SHA.test(key)) return null
    let best: CiResult | null = null
    for (const [full, result] of this.bySha) {
      if (!full.startsWith(key)) continue
      if (best === null || RANK[result] > RANK[best]) best = result
    }
    return best
  }

  private static classify(conclusion: string): CiResult {
    const value = conclusion.toLowerCase()
    if (value === 'failure' || value === 'timed_out' || value === 'startup_failure') return 'failed'
    if (value === 'success') return 'passed'
    return 'other'
  }
}
