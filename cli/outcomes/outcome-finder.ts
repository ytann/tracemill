import type { ProcessEvent } from '../../hooks/process/event'
import type { CiResults } from './ci-results'
import type { CommitOutcome } from './commit-outcome'
import type { GitHistory } from './git-history'

const SHA = /^[0-9a-f]{7,40}$/

interface SeenCommit {
  rawSha: string
  resolved: string | null
  taskId: string
  ts: number
}

/** Matches recorded commit events against git history and optional CI results. */
export class OutcomeFinder {
  static find(events: ProcessEvent[], git: GitHistory, ci: CiResults | null): CommitOutcome[] {
    const commits = events
      .filter((e) => e.event_type === 'commit' && e.commit_sha !== '')
      .slice()
      .sort((a, b) => a.ts - b.ts)
    if (commits.length === 0) return []

    const seen = new Map<string, SeenCommit>()
    for (const event of commits) {
      // git writes ids in lower case
      const rawSha = SHA.test(event.commit_sha.toLowerCase()) ? event.commit_sha.toLowerCase() : event.commit_sha
      const resolved = SHA.test(rawSha) ? git.resolve(rawSha) : null
      const key = resolved ?? rawSha
      if (seen.has(key)) continue
      seen.set(key, { rawSha, resolved, taskId: event.task_id, ts: event.ts })
    }

    const reverts = git.reverts()
    const outcomes: CommitOutcome[] = []
    for (const { rawSha, resolved, taskId, ts } of seen.values()) {
      if (resolved === null) {
        outcomes.push({
          sha: rawSha,
          taskId,
          ts,
          state: 'unknown',
          revertedBy: null,
          linesAdded: null,
          linesLeft: null,
          ci: SHA.test(rawSha) && ci !== null ? ci.of(rawSha) : null,
        })
        continue
      }
      const revertedBy = reverts.get(resolved) ?? null
      const inHead = git.inHead(resolved)
      const state = revertedBy !== null
        ? 'taken-back'
        : inHead === true
          ? 'in-branch'
          : inHead === false
            ? 'not-in-branch'
            : 'unknown'
      outcomes.push({
        sha: resolved,
        taskId,
        ts,
        state,
        revertedBy,
        linesAdded: git.linesAdded(resolved),
        // after a rebase or a squash the lines live on under another commit, so none would be found: that is not 0
        linesLeft: inHead === true ? git.linesLeft(resolved) : null,
        ci: ci === null ? null : ci.of(resolved),
      })
    }
    return outcomes
  }
}
