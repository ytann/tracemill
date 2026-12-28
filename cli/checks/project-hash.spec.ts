import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, test } from 'bun:test'

import { ProjectHash } from './project-hash'

const temps: string[] = []

function makeTemp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tracemill-hash-'))
  temps.push(dir)
  return dir
}

function git(dir: string, ...args: string[]): void {
  execFileSync('git', ['-C', dir, ...args], {
    stdio: 'ignore',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  })
}

function makeRepo(): string {
  const dir = makeTemp()
  git(dir, 'init')
  return dir
}

function sha(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

afterEach(() => {
  while (temps.length > 0) {
    rmSync(temps.pop()!, { recursive: true, force: true })
  }
})

test('empty git repo gives sha256 of empty input and 0 files', () => {
  const dir = makeRepo()
  expect(ProjectHash.of(dir)).toEqual({ hash: sha(''), files: 0 })
})

test('same content in two repos gives same hash', () => {
  const a = makeRepo()
  const b = makeRepo()
  writeFileSync(join(a, 'one.txt'), 'hello\n')
  writeFileSync(join(a, 'two.txt'), 'world\n')
  git(a, 'add', '.')
  git(a, 'commit', '-m', 'init')

  writeFileSync(join(b, 'one.txt'), 'hello\n')
  writeFileSync(join(b, 'two.txt'), 'world\n')
  git(b, 'add', '.')
  git(b, 'commit', '-m', 'different message')

  expect(ProjectHash.of(a)).toEqual(ProjectHash.of(b))
  expect(ProjectHash.of(a).files).toBe(2)
})

test('one byte change differs and restoring gives the first hash', () => {
  const dir = makeRepo()
  writeFileSync(join(dir, 'a.txt'), 'hello')
  git(dir, 'add', 'a.txt')
  const first = ProjectHash.of(dir)

  writeFileSync(join(dir, 'a.txt'), 'hallo')
  const changed = ProjectHash.of(dir)
  expect(changed.hash).not.toBe(first.hash)
  expect(changed.files).toBe(1)

  writeFileSync(join(dir, 'a.txt'), 'hello')
  expect(ProjectHash.of(dir)).toEqual(first)
})

test('rename gives a different hash', () => {
  const dir = makeRepo()
  writeFileSync(join(dir, 'old.txt'), 'same')
  git(dir, 'add', 'old.txt')
  const before = ProjectHash.of(dir)

  git(dir, 'mv', 'old.txt', 'new.txt')
  const after = ProjectHash.of(dir)
  expect(after.hash).not.toBe(before.hash)
  expect(after.files).toBe(1)
})

test('ignored file does not matter, untracked file does', () => {
  const dir = makeRepo()
  writeFileSync(join(dir, '.gitignore'), 'ignored.log\n')
  writeFileSync(join(dir, 'keep.txt'), 'ok')
  git(dir, 'add', '.gitignore', 'keep.txt')
  const base = ProjectHash.of(dir)

  writeFileSync(join(dir, 'ignored.log'), 'noise')
  expect(ProjectHash.of(dir)).toEqual(base)

  writeFileSync(join(dir, 'extra.txt'), 'new')
  const withUntracked = ProjectHash.of(dir)
  expect(withUntracked.hash).not.toBe(base.hash)
  expect(withUntracked.files).toBe(base.files + 1)
})

test('mode change between regular and executable differs', () => {
  const dir = makeRepo()
  const file = join(dir, 'run.sh')
  writeFileSync(file, '#!/bin/sh\necho hi\n')
  chmodSync(file, 0o644)
  git(dir, 'add', 'run.sh')
  const regular = ProjectHash.of(dir)

  chmodSync(file, 0o755)
  const exec = ProjectHash.of(dir)
  expect(exec.hash).not.toBe(regular.hash)
  expect(exec.hash).toBe(sha(`run.sh\0x\0${sha('#!/bin/sh\necho hi\n')}\0`))

  chmodSync(file, 0o644)
  expect(ProjectHash.of(dir)).toEqual(regular)
})

test('tracked file missing on disk counts as gone', () => {
  const dir = makeRepo()
  writeFileSync(join(dir, 'a.txt'), 'alpha')
  writeFileSync(join(dir, 'b.txt'), 'beta')
  git(dir, 'add', 'a.txt', 'b.txt')

  unlinkSync(join(dir, 'b.txt'))
  expect(ProjectHash.of(dir)).toEqual({
    hash: sha(`a.txt\0f\0${sha('alpha')}\0`),
    files: 1,
  })
})

test('file names with spaces, newlines and non-ASCII hash verbatim', () => {
  const dir = makeRepo()
  const names = ['has space.txt', 'line\nbreak.txt', 'café-日本語.txt']
  for (const name of names) writeFileSync(join(dir, name), name)
  git(dir, 'add', '.')

  const sorted = [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const expected = sha(sorted.map((n) => `${n}\0f\0${sha(n)}\0`).join(''))
  expect(ProjectHash.of(dir)).toEqual({ hash: expected, files: 3 })
})

test('symlink to a folder hashes target text and is not followed', () => {
  const outside = makeTemp()
  writeFileSync(join(outside, 'secret.txt'), 'should not be read')
  const dir = makeRepo()
  symlinkSync(outside, join(dir, 'link-dir'))

  expect(ProjectHash.of(dir)).toEqual({
    hash: sha(`link-dir\0l\0${sha(outside)}\0`),
    files: 1,
  })

  // changing target contents does not change hash because link is not followed
  writeFileSync(join(outside, 'secret.txt'), 'changed')
  expect(ProjectHash.of(dir)).toEqual({
    hash: sha(`link-dir\0l\0${sha(outside)}\0`),
    files: 1,
  })
})

test('git submodule folder is hashed as the project it is', () => {
  const sub = makeRepo()
  writeFileSync(join(sub, 'inside.txt'), 'sub content')
  git(sub, 'add', 'inside.txt')
  git(sub, 'commit', '-m', 'sub init')

  const dir = makeRepo()
  execFileSync('git', ['-C', dir, '-c', 'protocol.file.allow=always', 'submodule', 'add', sub, 'sub'], {
    stdio: 'ignore',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  })

  const res = ProjectHash.of(dir)
  // .gitmodules + sub (as kind 's' with its own hash)
  const expectedEntries = [
    `.gitmodules\0f\0${sha(readFileSync(join(dir, '.gitmodules')))}\0`,
    `sub\0s\0${ProjectHash.of(join(dir, 'sub')).hash}\0`,
  ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  expect(res).toEqual({ hash: sha(expectedEntries.join('')), files: 2 })
})

test('throws a plain message when folder is not in git', () => {
  const dir = makeTemp()
  expect(() => ProjectHash.of(dir)).toThrow(/not in git|not a git/i)
})

test('ofFiles hashes named files, marks missing as missing, deduplicates and sorts', () => {
  const dir = makeTemp()
  writeFileSync(join(dir, 'a.txt'), 'alpha')
  mkdirSync(join(dir, 'sub'))
  writeFileSync(join(dir, 'sub', 'b.txt'), 'beta')

  const one = ProjectHash.ofFiles(dir, ['sub/b.txt', 'missing.txt', './a.txt', 'a.txt'])
  const expected = sha([
    `a.txt\0f\0${sha('alpha')}\0`,
    'missing.txt\0f\0missing\0',
    `sub/b.txt\0f\0${sha('beta')}\0`,
  ].join(''))
  expect(one).toEqual({ hash: expected, files: 3 })
})

test('ofFiles handles empty list', () => {
  const dir = makeTemp()
  expect(ProjectHash.ofFiles(dir, [])).toEqual({ hash: sha(''), files: 0 })
})

test('ofFiles refuses paths outside the folder', () => {
  const outside = makeTemp()
  writeFileSync(join(outside, 'secret.txt'), 'nope')
  const dir = makeTemp()
  symlinkSync(outside, join(dir, 'escape'))

  expect(() => ProjectHash.ofFiles(dir, ['../secret.txt'])).toThrow(/outside/i)
  expect(() => ProjectHash.ofFiles(dir, [join(outside, 'secret.txt')])).toThrow(/outside/i)
  expect(() => ProjectHash.ofFiles(dir, ['escape/secret.txt'])).toThrow(/outside/i)
  expect(() => ProjectHash.ofFiles(dir, ['.'])).toThrow(/outside|inside/i)
})

test('ofFiles refuses a link that leads to a folder', () => {
  const outside = makeTemp()
  const dir = makeTemp()
  symlinkSync(outside, join(dir, 'link'))
  expect(() => ProjectHash.ofFiles(dir, ['link'])).toThrow('link to a folder')
})

test('a tracked folder that became a file: its old files count as gone, and are missing by name', () => {
  const dir = makeRepo()
  mkdirSync(join(dir, 'a'))
  writeFileSync(join(dir, 'a', 'x.txt'), 'x')
  git(dir, 'add', '.')
  rmSync(join(dir, 'a'), { recursive: true })
  writeFileSync(join(dir, 'a'), 'now a file')
  expect(ProjectHash.of(dir).files).toBe(1)
  expect(ProjectHash.ofFiles(dir, ['a/x.txt']).files).toBe(1)
})

test('a name that starts with two dots is inside the folder', () => {
  const dir = makeRepo()
  writeFileSync(join(dir, '..note'), 'n')
  expect(ProjectHash.ofFiles(dir, ['..note']).files).toBe(1)
})

function commit(dir: string): void {
  git(dir, 'add', '.')
  git(dir, 'commit', '-m', 'c')
}

test('a link to a file: the content it leads to counts, inside the project or outside', () => {
  const outside = makeTemp()
  writeFileSync(join(outside, 'check.sh'), 'exit 1')
  const dir = makeRepo()
  writeFileSync(join(dir, 'real.ts'), 'one')
  symlinkSync(join(outside, 'check.sh'), join(dir, 'check.sh'))
  symlinkSync('real.ts', join(dir, 'alias.ts'))
  const named = ProjectHash.ofFiles(dir, ['check.sh']).hash
  const alias = ProjectHash.ofFiles(dir, ['alias.ts']).hash
  const all = ProjectHash.of(dir).hash

  writeFileSync(join(outside, 'check.sh'), 'exit 0')
  expect(ProjectHash.ofFiles(dir, ['check.sh']).hash).not.toBe(named)
  expect(ProjectHash.of(dir).hash).not.toBe(all)
  writeFileSync(join(dir, 'real.ts'), 'two')
  expect(ProjectHash.ofFiles(dir, ['alias.ts']).hash).not.toBe(alias)
})

test('a dangling link and a link in a circle: the link text only', () => {
  const dir = makeRepo()
  symlinkSync('nowhere', join(dir, 'a'))
  symlinkSync('b', join(dir, 'b'))
  const expected = sha(`a\0l\0${sha('nowhere')}\0b\0l\0${sha('b')}\0`)
  expect(ProjectHash.of(dir).hash).toBe(expected)
  expect(ProjectHash.ofFiles(dir, ['a', 'b']).hash).toBe(expected)
})

test('a named folder stands for the files git tracks or would add under it', () => {
  const dir = makeRepo()
  mkdirSync(join(dir, 'src', 'deep'), { recursive: true })
  writeFileSync(join(dir, '.gitignore'), '*.log\n')
  writeFileSync(join(dir, 'src', 'a.ts'), 'a')
  writeFileSync(join(dir, 'srcx'), 'not under src')
  git(dir, 'add', '.')
  writeFileSync(join(dir, 'src', 'deep', 'b.ts'), 'b')
  writeFileSync(join(dir, 'src', 'noise.log'), 'n')

  expect(ProjectHash.ofFiles(dir, ['src', 'src/a.ts'])).toEqual({ hash: sha(`src/a.ts\0f\0${sha('a')}\0src/deep/b.ts\0f\0${sha('b')}\0`), files: 2 })
  expect(ProjectHash.ofFiles(dir, ['src/']).hash).toBe(ProjectHash.ofFiles(dir, ['src']).hash)
  const before = ProjectHash.ofFiles(dir, ['src']).hash
  writeFileSync(join(dir, 'src', 'a.ts'), 'changed')
  expect(ProjectHash.ofFiles(dir, ['src']).hash).not.toBe(before)
  unlinkSync(join(dir, 'src', 'a.ts'))
  expect(ProjectHash.ofFiles(dir, ['src']).files).toBe(1)
})

test('a named folder without any file git would add is refused', () => {
  const dir = makeRepo()
  mkdirSync(join(dir, 'empty'))
  expect(() => ProjectHash.ofFiles(dir, ['empty'])).toThrow('has no file')
})

test('an empty submodule folder that was never set up does not throw or take the parent in', () => {
  const sub = makeRepo()
  writeFileSync(join(sub, 'inside.txt'), 'x')
  commit(sub)
  const dir = makeRepo()
  git(dir, '-c', 'protocol.file.allow=always', 'submodule', 'add', sub, 'sub')
  commit(dir)
  const clone = makeTemp()
  git(clone, 'clone', dir, '.')
  expect(ProjectHash.of(clone).files).toBe(2)
  const before = ProjectHash.of(clone).hash
  writeFileSync(join(clone, 'other.txt'), 'o')
  expect(ProjectHash.of(clone).hash).not.toBe(before)
})

test('a file name that is not UTF-8 is an error, never left out', () => {
  const dir = makeRepo()
  writeFileSync(Buffer.concat([Buffer.from(`${dir}/file`), Buffer.from([0x80])]), 'v1')
  expect(() => ProjectHash.of(dir)).toThrow(/cannot be hashed.*UTF-8/)
})

test('a named pipe is refused by name and left out of the whole, without hanging', () => {
  const dir = makeRepo()
  writeFileSync(join(dir, 'p'), 'was a file')
  git(dir, 'add', 'p')
  unlinkSync(join(dir, 'p'))
  execFileSync('mkfifo', [join(dir, 'p')])
  symlinkSync('p', join(dir, 'to-pipe'))
  expect(ProjectHash.of(dir)).toEqual({ hash: sha(`to-pipe\0l\0${sha('p')}\0`), files: 1 })
  expect(() => ProjectHash.ofFiles(dir, ['p'])).toThrow('not a file')
  expect(() => ProjectHash.ofFiles(dir, ['to-pipe'])).toThrow('not a file')
})

test('the project git settings run no program', () => {
  const dir = makeRepo()
  const marker = join(makeTemp(), 'ran')
  const script = join(makeTemp(), 'monitor.sh')
  writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\n`)
  chmodSync(script, 0o755)
  writeFileSync(join(dir, 'a'), 'a')
  git(dir, 'add', 'a')
  git(dir, 'config', 'core.fsmonitor', script)
  mkdirSync(join(dir, 'folder'))
  writeFileSync(join(dir, 'folder', 'b'), 'b')
  ProjectHash.of(dir)
  ProjectHash.ofFiles(dir, ['folder'])
  expect(existsSync(marker)).toBe(false)
})

test('changes and commits inside a submodule or a nested repository count', () => {
  const sub = makeRepo()
  writeFileSync(join(sub, 'lib.ts'), 'one')
  commit(sub)
  const dir = makeRepo()
  git(dir, '-c', 'protocol.file.allow=always', 'submodule', 'add', sub, 'sub')
  mkdirSync(join(dir, 'nested'))
  git(join(dir, 'nested'), 'init')
  writeFileSync(join(dir, 'nested', 'a.ts'), 'a')
  const seen = new Set([ProjectHash.of(dir).hash])
  const differs = () => {
    const now = ProjectHash.of(dir).hash
    expect(seen.has(now)).toBe(false)
    seen.add(now)
  }
  writeFileSync(join(dir, 'sub', 'lib.ts'), 'two')
  differs()
  writeFileSync(join(dir, 'sub', 'new.ts'), 'n')
  differs()
  writeFileSync(join(dir, 'nested', 'a.ts'), 'b')
  differs()
  const named = ProjectHash.ofFiles(dir, ['nested']).hash
  writeFileSync(join(dir, 'nested', 'more.ts'), 'm')
  differs()
  expect(ProjectHash.ofFiles(dir, ['nested']).hash).not.toBe(named)
})
