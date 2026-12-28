import { afterEach, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { ProcessEvent } from '../../hooks/process/event'
import { CiResults } from './ci-results'
import { GitHistory } from './git-history'
import { OutcomeFinder } from './outcome-finder'

const temps: string[] = []

function initRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tm-finder-'))
  temps.push(dir)
  git(dir, 'init', '-b', 'main')
  return dir
}

function git(dir: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-C', dir, '-c', 'user.name=Test User', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim()
}

function commitFile(dir: string, rel: string, content: string, message: string): string {
  const full = join(dir, rel)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content)
  git(dir, 'add', '--', rel)
  git(dir, 'commit', '-m', message)
  return git(dir, 'rev-parse', 'HEAD')
}

function ev(partial: Partial<ProcessEvent> & { event_type: ProcessEvent['event_type'] }): ProcessEvent {
  return {
    v: 1,
    id: `id-${partial.ts ?? 0}`,
    ts: 1000,
    run_id: 'r',
    session_id: 's1',
    task_id: 't1',
    case: 'demo',
    stage: 'build',
    raw_tool: 'Bash',
    command_head: 'git',
    command_sub: 'commit',
    file_paths: [],
    actor: { kind: 'main' },
    intent: '',
    outcome: { status: 'ok' },
    tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
    duration_ms: 0,
    commit_sha: '',
    source: 'live',
    approximate: false,
    ...partial,
  }
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('OutcomeFinder', () => {
  test('returns empty array when no commits are recorded', () => {
    const repo = initRepo()
    const events = [ev({ event_type: 'tool_call', ts: 100 }), ev({ event_type: 'commit', commit_sha: '', ts: 200 })]
    expect(OutcomeFinder.find(events, new GitHistory(repo), null)).toEqual([])
  })

  test('deduplicates commits across sessions keeping earliest ts, resolves short shas, and combines git + ci', () => {
    const repo = initRepo()
    const kept = commitFile(repo, 'kept.txt', 'a\nb\nc\nd\n', 'kept')
    commitFile(repo, 'kept.txt', 'a\nb\nc2\nd2\n', 'edit half')
    const taken = commitFile(repo, 'taken.txt', 'x\ny\n', 'taken')
    git(repo, 'revert', '--no-edit', taken)
    const rev = git(repo, 'rev-parse', 'HEAD')
    git(repo, 'checkout', '-b', 'old')
    const off = commitFile(repo, 'off.txt', 'off\n', 'off branch')
    git(repo, 'checkout', 'main')
    const gone = 'd'.repeat(40)

    const ci = CiResults.parse(JSON.stringify([
      { headSha: kept, status: 'completed', conclusion: 'success' },
      { headSha: taken, status: 'completed', conclusion: 'failure' },
      { headSha: off, status: 'completed', conclusion: 'cancelled' },
    ]))

    const events = [
      ev({ event_type: 'commit', commit_sha: kept, session_id: 's2', task_id: 't-late', ts: 500 }),
      ev({ event_type: 'commit', commit_sha: kept.slice(0, 7), session_id: 's1', task_id: 't-first', ts: 100 }),
      ev({ event_type: 'commit', commit_sha: taken, task_id: 't-taken', ts: 200 }),
      ev({ event_type: 'commit', commit_sha: off, task_id: 't-off', ts: 300 }),
      ev({ event_type: 'commit', commit_sha: gone, task_id: 't-gone', ts: 400 }),
      ev({ event_type: 'commit', commit_sha: '--bad-sha', task_id: 't-bad', ts: 600 }),
    ]

    const outcomes = OutcomeFinder.find(events, new GitHistory(repo), ci)
    expect(outcomes).toEqual([
      { sha: kept, taskId: 't-first', ts: 100, state: 'in-branch', revertedBy: null, linesAdded: 4, linesLeft: 2, ci: 'passed' },
      { sha: taken, taskId: 't-taken', ts: 200, state: 'taken-back', revertedBy: rev, linesAdded: 2, linesLeft: 0, ci: 'failed' },
      { sha: off, taskId: 't-off', ts: 300, state: 'not-in-branch', revertedBy: null, linesAdded: 1, linesLeft: null, ci: 'other' },
      { sha: gone, taskId: 't-gone', ts: 400, state: 'unknown', revertedBy: null, linesAdded: null, linesLeft: null, ci: null },
      { sha: '--bad-sha', taskId: 't-bad', ts: 600, state: 'unknown', revertedBy: null, linesAdded: null, linesLeft: null, ci: null },
    ])
  })

  test('never passes invalid sha to git even if repo is empty', () => {
    const repo = initRepo()
    const events = [
      ev({ event_type: 'commit', commit_sha: 'NOTHEX!', task_id: 't1', ts: 10 }),
      ev({ event_type: 'commit', commit_sha: 'a'.repeat(40), task_id: 't2', ts: 20 }),
    ]
    const outcomes = OutcomeFinder.find(events, new GitHistory(repo), null)
    expect(outcomes.map((o) => o.state)).toEqual(['unknown', 'unknown'])
  })
})

describe('OutcomeFinder with upper-case ids', () => {
  test('lower-cases the id and counts it once', () => {
    const repo = initRepo()
    const sha = commitFile(repo, 'a.txt', 'a\n', 'a')
    const events = [
      ev({ event_type: 'commit', commit_sha: sha.toUpperCase(), ts: 1 }),
      ev({ event_type: 'commit', commit_sha: sha, ts: 2 }),
      ev({ event_type: 'commit', commit_sha: 'D'.repeat(40), ts: 3 }),
    ]
    const outcomes = OutcomeFinder.find(events, new GitHistory(repo), null)
    expect(outcomes.map((o) => [o.sha, o.state])).toEqual([[sha, 'in-branch'], ['d'.repeat(40), 'unknown']])
  })
})
