import { afterEach, beforeEach, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { EventLine, type ProcessEvent } from '../../hooks/process/event'
import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import type { CliEnv } from './cli-env'
import { OutcomesCommand } from './outcomes-command'

const ROOT = '/events'
const NOW = 1_700_100_000_000
const LAST_LINE = 'Lines that are gone may have been improved or replaced: this does not say the work was wrong.'
const CI_HINT = 'gh run list --limit 200 --json headSha,conclusion,status > ci.json'

let files: MemoryFileStore
let out: string[]
let err: string[]
const temps: string[] = []

beforeEach(() => {
  files = new MemoryFileStore()
  out = []
  err = []
})

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

function env(): CliEnv {
  return { pipelineDir: '/pipeline', eventsRoot: ROOT, out: (s) => out.push(s), err: (s) => err.push(s), files, now: () => NOW }
}

function makeTemp(prefix = 'tm-cmd-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temps.push(dir)
  return dir
}

function git(dir: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-C', dir, '-c', 'user.name=Test User', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim()
}

function initRepo(): string {
  const dir = makeTemp()
  git(dir, 'init', '-b', 'main')
  return dir
}

function commitFile(dir: string, rel: string, content: string, message: string): string {
  const full = join(dir, rel)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content)
  git(dir, 'add', '--', rel)
  git(dir, 'commit', '-m', message)
  return git(dir, 'rev-parse', 'HEAD')
}

async function seedCommits(shas: string[], caseName = 'demo'): Promise<void> {
  const events: ProcessEvent[] = shas.map((sha, i) => ({
    v: 1,
    id: `s1:${i}`,
    ts: NOW + i * 1000,
    run_id: 'r1',
    session_id: 's1',
    task_id: `task-${i}`,
    case: caseName,
    stage: 'build',
    event_type: 'commit',
    raw_tool: 'Bash',
    command_head: 'git',
    command_sub: 'commit',
    file_paths: [],
    actor: { kind: 'main' },
    intent: '',
    outcome: { status: 'ok' },
    tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
    duration_ms: 0,
    commit_sha: sha,
    source: 'live',
    approximate: false,
  }))
  await files.write(`${ROOT}/${caseName}/s1.jsonl`, events.map((e) => EventLine.serialize(e) + '\n').join(''))
}

test('outcomes: prints summary with counts, lines left, ci hint when missing, and closing note', async () => {
  const repo = initRepo()
  const kept = commitFile(repo, 'a.txt', '1\n2\n3\n4\n', 'add a')
  commitFile(repo, 'a.txt', '1\n2\nx\ny\n', 'edit a')
  const taken = commitFile(repo, 'b.txt', 'b1\nb2\n', 'add b')
  git(repo, 'revert', '--no-edit', taken)
  git(repo, 'checkout', '-b', 'side')
  const side = commitFile(repo, 's.txt', 's1\n', 'side')
  git(repo, 'checkout', 'main')
  const gone = 'e'.repeat(40)

  await seedCommits([kept, taken, side, gone])
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--root', ROOT], env())).toBe(0)
  const text = out.join('\n')
  expect(text).toContain('Recorded commits in demo: 4')
  expect(text).toContain('Found in this folder: 3 of 4')
  expect(text).toContain('Taken back: 1 of 3')
  expect(text).toContain('Not in the branch now: 1 of 3')
  expect(text).toContain('Lines still there: 2 of 6 (33%) across 2 of 4 commits')
  expect(text).toContain(CI_HINT)
  expect(text.trimEnd().endsWith(LAST_LINE)).toBe(true)
  expect(err).toEqual([])
})

test('outcomes: reads --ci file and reports passed, failed, other and no result', async () => {
  const repo = initRepo()
  const a = commitFile(repo, 'a.txt', 'a\n', 'a')
  const b = commitFile(repo, 'b.txt', 'b\n', 'b')
  const c = commitFile(repo, 'c.txt', 'c\n', 'c')
  const d = commitFile(repo, 'd.txt', 'd\n', 'd')
  await seedCommits([a, b, c, d])
  await files.write('/ci.json', JSON.stringify([
    { headSha: a, status: 'completed', conclusion: 'success' },
    { headSha: b, status: 'completed', conclusion: 'timed_out' },
    { headSha: c, status: 'completed', conclusion: 'skipped' },
  ]))

  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--ci', '/ci.json', '--root', ROOT], env())).toBe(0)
  const text = out.join('\n')
  expect(text).toContain('CI: 1 passed, 1 failed, 1 other, 1 no result')
  expect(text).not.toContain(CI_HINT)
})

test('outcomes: --json outputs structured summary with null for unmeasured values', async () => {
  const repo = initRepo()
  const a = commitFile(repo, 'a.txt', 'a\nb\n', 'a')
  await seedCommits([a])
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--json', '--root', ROOT], env())).toBe(0)
  const data = JSON.parse(out.join('\n'))
  expect(data.case).toBe('demo')
  expect(data.summary.recorded).toBe(1)
  expect(data.summary.found).toBe(1)
  expect(data.summary.linesAdded).toBe(2)
  expect(data.summary.linesLeft).toBe(2)
  expect(data.summary.ci).toBeNull()
  expect(data.commits).toHaveLength(1)
  expect(data.commits[0].state).toBe('in-branch')
})

test('outcomes: handles case with zero recorded commits', async () => {
  const repo = initRepo()
  const e: ProcessEvent = {
    v: 1, id: 's1:0', ts: NOW, run_id: 'r1', session_id: 's1', task_id: 't0', case: 'demo', stage: 'build',
    event_type: 'tool_call', raw_tool: 'Read', command_head: '', command_sub: '', file_paths: [],
    actor: { kind: 'main' }, intent: '', outcome: { status: 'ok' },
    tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 }, duration_ms: 0, commit_sha: '', source: 'live', approximate: false,
  }
  await files.write(`${ROOT}/demo/s1.jsonl`, EventLine.serialize(e) + '\n')
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--json', '--root', ROOT], env())).toBe(0)
  const data = JSON.parse(out.join('\n'))
  expect(data.summary.recorded).toBe(0)
  expect(data.summary.linesAdded).toBeNull()
  expect(data.summary.linesLeft).toBeNull()

  out = []
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--root', ROOT], env())).toBe(0)
  const text = out.join('\n')
  expect(text).toContain('Recorded commits in demo: 0')
  expect(text.trimEnd().endsWith(LAST_LINE)).toBe(true)
})

test('outcomes: usage errors exit 2', async () => {
  const repo = initRepo()
  expect(await OutcomesCommand.run([], env())).toBe(2)
  expect(await OutcomesCommand.run(['demo'], env())).toBe(2)
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--unknown'], env())).toBe(2)
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--repo', repo], env())).toBe(2)
  expect(await OutcomesCommand.run(['demo', 'extra', '--repo', repo], env())).toBe(2)
  expect(err.every((line) => line.includes('usage: outcomes <case> --repo <folder>'))).toBe(true)
})

test('outcomes: exits 1 on no events, non-git folder, missing CI file, and invalid CI file', async () => {
  const repo = initRepo()
  const plain = makeTemp('tm-plain-')

  expect(await OutcomesCommand.run(['missing', '--repo', repo, '--root', ROOT], env())).toBe(1)
  expect(err.at(-1)).toContain('No events for missing')

  const a = commitFile(repo, 'a.txt', 'a\n', 'a')
  await seedCommits([a])

  expect(await OutcomesCommand.run(['demo', '--repo', plain, '--root', ROOT], env())).toBe(1)
  expect(err.at(-1)).toContain('Not a git folder')

  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--ci', '/nope.json', '--root', ROOT], env())).toBe(1)
  expect(err.at(-1)).toContain('/nope.json')

  await files.write('/bad.json', '{oops')
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--ci', '/bad.json', '--root', ROOT], env())).toBe(1)
  expect(err.at(-1)).toContain('/bad.json')
})

test('outcomes: cleans escape codes in printed messages', async () => {
  const repo = initRepo()
  const a = commitFile(repo, 'a.txt', 'a\n', 'a')
  await seedCommits([a], 'demo')
  await files.write('/bad\u001b[2J.json', 'not-json')
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--ci', '/bad\u001b[2J.json', '--root', ROOT], env())).toBe(1)
  expect(err.join('\n')).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f]/)
})

test('outcomes: a flag in place of a value is a usage error', async () => {
  const repo = initRepo()
  expect(await OutcomesCommand.run(['demo', '--repo', '--json'], env())).toBe(2)
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--ci', '--json'], env())).toBe(2)
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--root', '--json'], env())).toBe(2)
})

test('outcomes: commits with no added lines are left out of the lines count', async () => {
  const repo = initRepo()
  const a = commitFile(repo, 'a.txt', '1\n2\n3\n', 'a')
  git(repo, 'commit', '--allow-empty', '-m', 'empty')
  const empty = git(repo, 'rev-parse', 'HEAD')
  await seedCommits([a, empty, 'e'.repeat(40)])
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--root', ROOT], env())).toBe(0)
  expect(out.join('\n')).toContain('Lines still there: 3 of 3 (100%) across 1 of 2 commits (1 more added no lines)')
  out = []
  expect(await OutcomesCommand.run(['demo', '--repo', repo, '--json', '--root', ROOT], env())).toBe(0)
  expect(JSON.parse(out.join('\n')).summary.linesMeasuredCommits).toBe(1)
})
