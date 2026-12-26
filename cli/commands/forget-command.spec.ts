import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { CliEnv } from './cli-env'
import { ForgetCommand } from './forget-command'
import { FileTaskMarkStore } from '../judge/file-task-mark-store'
import { taskInput } from '../judge/task-judge.fixture'
import { NodeFileStore } from '../node-file-store'
import { ForwardMigrator } from '../trajectory/forward-migrator'

const dirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tm-forget-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

interface World {
  root: string
  pipelineDir: string
  eventsRoot: string
  dbPath: string
  out: string[]
  err: string[]
  env: CliEnv
}

function makeWorld(opts: { withDb?: boolean } = {}): World {
  const root = tempDir()
  const pipelineDir = join(root, 'pipeline')
  const eventsRoot = join(pipelineDir, 'events')
  const dbPath = join(pipelineDir, 'trajectories.db')
  mkdirSync(join(eventsRoot, 'demo-shop'), { recursive: true })
  mkdirSync(join(eventsRoot, 'other-proj'), { recursive: true })
  mkdirSync(join(pipelineDir, 'viewer'), { recursive: true })
  mkdirSync(join(pipelineDir, 'reports', 'demo-shop'), { recursive: true })
  mkdirSync(join(pipelineDir, 'backups', 'events-2026-01-01', 'demo-shop'), { recursive: true })

  writeFileSync(join(eventsRoot, 'demo-shop', 's1.jsonl'), '{"id":"s1:1"}\n')
  writeFileSync(join(eventsRoot, 'other-proj', 's2.jsonl'), '{"id":"s2:1"}\n')
  writeFileSync(join(pipelineDir, 'viewer', 'demo-shop.html'), '<html></html>')
  writeFileSync(join(pipelineDir, 'viewer', 'demo-shop.md'), '# demo')
  writeFileSync(join(pipelineDir, 'reports', 'demo-shop', 'summary.md'), '# report')
  writeFileSync(join(pipelineDir, 'backups', 'events-2026-01-01', 'demo-shop', 's1.jsonl'), '{"id":"s1:1"}\n')
  writeFileSync(join(pipelineDir, 'judge-samples.json'), JSON.stringify({
    version: 1,
    samples: [
      { id: '1', project: 'demo-shop' },
      { id: '2', project: 'demo-shop' },
      { id: '3', project: 'other-proj' },
    ],
  }))

  if (opts.withDb !== false) {
    const db = new Database(dbPath, { create: true })
    new ForwardMigrator().migrate(db)
    db.run(
      `INSERT INTO step (
        id, case_name, session_id, task_id, ts, stage, event_type, tool, cmd_head, cmd_sub,
        outcome, tokens_in, tokens_out, cache_read, cache_write, duration_ms, actor_kind,
        agent_type, model, friction_kind, failure_mode_id, commit_sha, src_file, src_offset
      ) VALUES
        ('s1:1', 'demo-shop', 's1', 't1', 100, 'build', 'tool_call', 'Bash', 'bun', 'test', 'ok', 1, 2, 0, 0, 10, 'main', '', 'sonnet', '', '', '', ?, 0),
        ('s2:1', 'other-proj', 's2', 't2', 100, 'build', 'tool_call', 'Bash', 'bun', 'test', 'ok', 1, 2, 0, 0, 10, 'main', '', 'sonnet', '', '', '', ?, 0)`,
      [join(eventsRoot, 'demo-shop', 's1.jsonl'), join(eventsRoot, 'other-proj', 's2.jsonl')],
    )
    db.run('INSERT INTO step_file (step_id, path) VALUES (?, ?), (?, ?)', ['s1:1', 'a.ts', 's2:1', 'b.ts'])
    db.run('INSERT INTO ingest_cursor (file, size, offset, prefix_hash) VALUES (?, 10, 10, ?), (?, 10, 10, ?)', [
      join(eventsRoot, 'demo-shop', 's1.jsonl'), 'h1',
      join(eventsRoot, 'other-proj', 's2.jsonl'), 'h2',
    ])
    db.close()
  }

  const out: string[] = []
  const err: string[] = []
  const env: CliEnv = {
    pipelineDir,
    eventsRoot,
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    files: new NodeFileStore(),
    now: () => 1000,
  }
  return { root, pipelineDir, eventsRoot, dbPath, out, err, env }
}

describe('ForgetCommand', () => {
  test('dry-run without --yes prints plan, exits 2, and changes nothing', async () => {
    const w = makeWorld()
    const code = await ForgetCommand.run(['demo-shop'], w.env)
    expect(code).toBe(2)

    const text = w.out.join('\n')
    expect(text).toContain('event folder:')
    expect(text).toContain('1 files')
    expect(text).toContain('database rows:')
    expect(text).toContain('step 1')
    expect(text).toContain('step_file 1')
    expect(text).toContain('reports:')
    expect(text).toContain('kept: 2 marked steps (yours, reused across projects)')
    expect(text).toContain('backups that still hold this project:')
    expect(text).toContain('backups are not changed; delete them by hand if you want them gone')
    expect(text).toContain('nothing deleted; run again with --yes to delete this')

    expect(existsSync(join(w.eventsRoot, 'demo-shop'))).toBe(true)
    expect(existsSync(join(w.pipelineDir, 'viewer', 'demo-shop.html'))).toBe(true)
    expect(existsSync(join(w.pipelineDir, 'reports', 'demo-shop'))).toBe(true)
    const db = new Database(w.dbPath, { readonly: true })
    expect((db.query("SELECT COUNT(*) AS n FROM step WHERE case_name = 'demo-shop'").get() as { n: number }).n).toBe(1)
    db.close()
  })

  test('with --yes deletes rows then folder, viewer files, and reports; keeps other case, marks, and backups', async () => {
    const w = makeWorld()
    const code = await ForgetCommand.run(['demo-shop', '--yes'], w.env)
    expect(code).toBe(0)
    expect(w.out.join('\n')).toContain('deleted')

    expect(existsSync(join(w.eventsRoot, 'demo-shop'))).toBe(false)
    expect(existsSync(join(w.pipelineDir, 'viewer', 'demo-shop.html'))).toBe(false)
    expect(existsSync(join(w.pipelineDir, 'viewer', 'demo-shop.md'))).toBe(false)
    expect(existsSync(join(w.pipelineDir, 'reports', 'demo-shop'))).toBe(false)

    // Other case, marks, and backups remain untouched
    expect(existsSync(join(w.eventsRoot, 'other-proj'))).toBe(true)
    expect(existsSync(join(w.pipelineDir, 'backups', 'events-2026-01-01', 'demo-shop'))).toBe(true)
    const samples = JSON.parse(readFileSync(join(w.pipelineDir, 'judge-samples.json'), 'utf8'))
    expect(samples.samples).toHaveLength(3)

    const db = new Database(w.dbPath, { readonly: true })
    expect((db.query("SELECT COUNT(*) AS n FROM step WHERE case_name = 'demo-shop'").get() as { n: number }).n).toBe(0)
    expect((db.query("SELECT COUNT(*) AS n FROM step WHERE case_name = 'other-proj'").get() as { n: number }).n).toBe(1)
    db.close()

    // Running forget twice says no such project
    const second = await ForgetCommand.run(['demo-shop', '--yes'], w.env)
    expect(second).toBe(2)
    expect(w.err.join('\n')).toContain('no such project')
  })

  test('removes the pending line and the agy guard notes of the project, which hold its file paths', async () => {
    const w = makeWorld()
    mkdirSync(join(w.pipelineDir, 'notices'))
    mkdirSync(join(w.pipelineDir, 'agy-guard', 'demo-shop'), { recursive: true })
    writeFileSync(join(w.pipelineDir, 'notices', 'demo-shop.json'), '{}')
    writeFileSync(join(w.pipelineDir, 'agy-guard', 'demo-shop', 'c1.jsonl'), '{}')
    expect(await ForgetCommand.run(['demo-shop', '--yes'], w.env)).toBe(0)
    expect(existsSync(join(w.pipelineDir, 'notices', 'demo-shop.json'))).toBe(false)
    expect(existsSync(join(w.pipelineDir, 'agy-guard', 'demo-shop'))).toBe(false)
  })

  test('removes the page made by report too, and names the guards and transcripts it keeps', async () => {
    const w = makeWorld()
    writeFileSync(join(w.pipelineDir, 'viewer', 'demo-shop-report.html'), '<html></html>')
    mkdirSync(join(w.pipelineDir, 'guards'))
    writeFileSync(join(w.pipelineDir, 'guards', 'demo-shop.json'), '{}')
    expect(await ForgetCommand.run(['demo-shop', '--yes'], w.env)).toBe(0)
    expect(existsSync(join(w.pipelineDir, 'viewer', 'demo-shop-report.html'))).toBe(false)
    expect(existsSync(join(w.pipelineDir, 'guards', 'demo-shop.json'))).toBe(true)
    expect(w.out.join('\n')).toContain(join('guards', 'demo-shop.json'))
    expect(w.out.join('\n')).toContain('A later backfill')
  })

  test('refuses hostile case names and symlinks pointing outside eventsRoot', async () => {
    const w = makeWorld()
    const outside = tempDir()
    writeFileSync(join(outside, 'keep.txt'), 'secret')
    symlinkSync(outside, join(w.eventsRoot, 'escape-link'))

    for (const bad of ['../x', 'a/b', 'a\nb', '', '-x', 'missing', 'escape-link']) {
      const code = await ForgetCommand.run([bad, '--yes'], w.env)
      expect(code, bad).toBe(2)
      expect(w.err.join('\n'), bad).toContain('no such project')
    }
    expect(existsSync(join(outside, 'keep.txt'))).toBe(true)
  })

  test('removes symlink inside case folder without deleting its external target', async () => {
    const w = makeWorld()
    const outside = tempDir()
    writeFileSync(join(outside, 'precious.txt'), 'do not delete')
    symlinkSync(outside, join(w.eventsRoot, 'demo-shop', 'ext-link'))

    const code = await ForgetCommand.run(['demo-shop', '--yes'], w.env)
    expect(code).toBe(0)
    expect(existsSync(join(w.eventsRoot, 'demo-shop'))).toBe(false)
    expect(existsSync(join(outside, 'precious.txt'))).toBe(true)
  })

  test('handles missing database cleanly', async () => {
    const w = makeWorld({ withDb: false })
    const code = await ForgetCommand.run(['demo-shop', '--yes'], w.env)
    expect(code).toBe(0)
    expect(existsSync(join(w.eventsRoot, 'demo-shop'))).toBe(false)
  })

  test('reports busy database and leaves folder untouched when write lock is held', async () => {
    const w = makeWorld()
    const locker = new Database(w.dbPath)
    locker.run('PRAGMA busy_timeout = 0')
    locker.run('BEGIN IMMEDIATE')
    try {
      const code = await ForgetCommand.run(['demo-shop', '--yes'], w.env)
      expect(code).toBe(1)
      expect(w.err.join('\n')).toContain('the database is busy; try again in a minute')
      expect(existsSync(join(w.eventsRoot, 'demo-shop'))).toBe(true)
    } finally {
      locker.run('ROLLBACK')
      locker.close()
    }
  })

  test('supports --root flag to override eventsRoot', async () => {
    const w = makeWorld()
    const altRoot = join(tempDir(), 'alt-events')
    mkdirSync(join(altRoot, 'alt-case'), { recursive: true })
    writeFileSync(join(altRoot, 'alt-case', 's.jsonl'), '{}\n')

    const code = await ForgetCommand.run(['alt-case', '--root', altRoot], w.env)
    expect(code).toBe(2)
    expect(w.out.join('\n')).toContain(join(altRoot, 'alt-case'))
  })
})

test('forget takes the file ranks of the status line too, and says so when the database is damaged', async () => {
  const w = makeWorld()
  const ranks = join(w.pipelineDir, 'hotspot-ranks', 'demo-shop.json')
  mkdirSync(join(w.pipelineDir, 'hotspot-ranks'))
  writeFileSync(ranks, '{"files":{"src/a.ts":1}}')
  expect(await ForgetCommand.run(['demo-shop'], w.env)).toBe(2)
  expect(w.out.join('\n')).toContain(ranks)
  expect(await ForgetCommand.run(['demo-shop', '--yes'], w.env)).toBe(0)
  expect(existsSync(ranks)).toBe(false)
  const bad = makeWorld({ withDb: false })
  writeFileSync(bad.dbPath, 'this is no database, '.repeat(300))
  for (const args of [['demo-shop'], ['demo-shop', '--yes']]) {
    expect(await ForgetCommand.run(args, bad.env)).toBe(1)
    expect(bad.err.at(-1)).toContain('restore')
  }
  expect(existsSync(join(bad.eventsRoot, 'demo-shop', 's1.jsonl'))).toBe(true)
})

test('says that task-marks.json and its backup keep text of a forgotten project, and only then', async () => {
  const w = makeWorld()
  const path = join(w.pipelineDir, 'task-marks.json')
  const store = new FileTaskMarkStore(new NodeFileStore(), path)
  const mark = (project: string, taskId: string) => store.set({ project, harness: '', input: taskInput({ taskId }), mark: 'done', marked_at: 1 })
  await mark('other', 'T-1')
  await ForgetCommand.run(['demo-shop'], w.env)
  expect(w.out.join('\n')).not.toContain('task-marks.json')
  await mark('demo-shop', 'T-2')
  await mark('demo-shop', 'T-3')
  w.out.length = 0
  await ForgetCommand.run(['demo-shop'], w.env)
  expect(w.out.join('\n')).toContain(`kept: 2 marked tasks in ${path}. It still holds text of this project`)
  expect(w.out.join('\n')).toContain(`kept: 1 marked task in ${path}.bak.`)
  writeFileSync(path, '{')
  w.out.length = 0
  await ForgetCommand.run(['demo-shop', '--yes'], w.env)
  expect(w.out.join('\n')).toContain(`${path} (your marks on tasks; it cannot be read`)
  expect(existsSync(path)).toBe(true)
})

test('the goals file of the project is listed, stays without --yes, and goes with it; another project keeps its own', async () => {
  const w = makeWorld()
  const goals = join(w.pipelineDir, 'token-goals')
  mkdirSync(goals)
  for (const name of ['demo-shop', 'other-proj']) writeFileSync(join(goals, `${name}.json`), '{"version":1,"goals":[],"aside":[],"keep":[]}')
  const line = `goals you named and tasks you left out: ${join(goals, 'demo-shop.json')}`
  expect(await ForgetCommand.run(['demo-shop'], w.env)).toBe(2)
  expect(w.out).toContain(line)
  expect(existsSync(join(goals, 'demo-shop.json'))).toBe(true)
  w.out.length = 0
  expect(await ForgetCommand.run(['demo-shop', '--yes'], w.env)).toBe(0)
  expect(w.out).toContain(line)
  expect([existsSync(join(goals, 'demo-shop.json')), existsSync(join(goals, 'other-proj.json'))]).toEqual([false, true])
})
