import { afterEach, describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { GitHistory } from './git-history'

const temps: string[] = []

function makeDir(prefix = 'tm-outcomes-'): string {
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
  const dir = makeDir()
  git(dir, 'init', '-b', 'main')
  return dir
}

function commitFile(dir: string, rel: string, content: string | Buffer, message: string): string {
  const full = join(dir, rel)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content)
  git(dir, 'add', '--', rel)
  git(dir, 'commit', '-m', message)
  return git(dir, 'rev-parse', 'HEAD')
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('GitHistory', () => {
  test('isRepo distinguishes git repos, plain folders and missing paths', () => {
    const repo = initRepo()
    const plain = makeDir()
    expect(new GitHistory(repo).isRepo()).toBe(true)
    expect(new GitHistory(plain).isRepo()).toBe(false)
    expect(new GitHistory(join(plain, 'missing')).isRepo()).toBe(false)
  })

  test('a folder inside the project gives the same lines as its top', () => {
    const repo = initRepo()
    const sha = commitFile(repo, 'sub/a.txt', 'one\ntwo\n', 'add')
    commitFile(repo, 'sub/a.txt', 'one\nchanged\n', 'change')
    expect(new GitHistory(join(repo, 'sub')).linesLeft(sha)).toBe(1)
    expect(new GitHistory(repo).linesLeft(sha)).toBe(1)
  })

  test('a history that git cannot read is an error, not "nothing was taken back"', () => {
    const repo = initRepo()
    const first = commitFile(repo, 'a.txt', 'one\n', 'add')
    commitFile(repo, 'a.txt', 'two\n', 'change')
    // the parent is gone, as in a damaged clone
    unlinkSync(join(repo, '.git', 'objects', first.slice(0, 2), first.slice(2)))
    expect(() => new GitHistory(repo).reverts()).toThrow('could not read the history')
  })

  test('handles empty repo without throwing', () => {
    const repo = initRepo()
    const history = new GitHistory(repo)
    const missing = 'a'.repeat(40)
    expect(history.isRepo()).toBe(true)
    expect(history.exists(missing)).toBe(false)
    expect(history.inHead(missing)).toBeNull()
    expect(history.reverts().size).toBe(0)
    expect(history.linesAdded(missing)).toBeNull()
    expect(history.linesLeft(missing)).toBeNull()
  })

  test('validates sha format and resolves short shas', () => {
    const repo = initRepo()
    const sha = commitFile(repo, 'a.txt', 'one\n', 'first')
    const history = new GitHistory(repo)
    expect(history.resolve(sha.slice(0, 7))).toBe(sha)
    expect(history.exists(sha.slice(0, 7))).toBe(true)
    expect(history.exists('abc123')).toBe(false)
    expect(history.exists('--help')).toBe(false)
    expect(history.exists(sha.toUpperCase())).toBe(true)
    expect(history.inHead('--help')).toBeNull()
    expect(history.linesAdded('--help')).toBeNull()
    expect(history.linesLeft('--help')).toBeNull()
  })

  test('counts added lines and remaining lines after editing half', () => {
    const repo = initRepo()
    const sha = commitFile(repo, 'a.txt', 'l1\nl2\nl3\nl4\n', 'add 4 lines')
    commitFile(repo, 'a.txt', 'l1\nl2\nchanged3\nchanged4\n', 'change half')
    const history = new GitHistory(repo)
    expect(history.linesAdded(sha)).toBe(4)
    expect(history.linesLeft(sha)).toBe(2)
  })

  test('skips binary files in linesAdded', () => {
    const repo = initRepo()
    const buf = Buffer.from([0, 1, 2, 3, 0, 255, 10])
    writeFileSync(join(repo, 'img.bin'), buf)
    writeFileSync(join(repo, 'text.txt'), 'a\nb\n')
    git(repo, 'add', 'img.bin', 'text.txt')
    git(repo, 'commit', '-m', 'text and binary')
    const sha = git(repo, 'rev-parse', 'HEAD')
    const history = new GitHistory(repo)
    expect(history.linesAdded(sha)).toBe(2)
    expect(history.linesLeft(sha)).toBe(2)
  })

  test('handles file names with spaces and non-ASCII letters', () => {
    const repo = initRepo()
    const name = 'my folder/café notes.txt'
    const sha = commitFile(repo, name, 'alpha\nbeta\ngamma\n', 'unicode path')
    commitFile(repo, name, 'alpha\nBETA\ngamma\n', 'edit one line')
    const history = new GitHistory(repo)
    expect(history.linesAdded(sha)).toBe(3)
    expect(history.linesLeft(sha)).toBe(2)
  })

  test('follows renames and counts 0 for deleted files', () => {
    const repo = initRepo()
    const sha = commitFile(repo, 'old.txt', 'one\ntwo\n', 'add old')
    git(repo, 'mv', 'old.txt', 'new.txt')
    git(repo, 'commit', '-m', 'rename')
    const history = new GitHistory(repo)
    expect(history.linesAdded(sha)).toBe(2)
    expect(history.linesLeft(sha)).toBe(2)

    const sha2 = commitFile(repo, 'temp.txt', 'x\ny\n', 'add temp')
    unlinkSync(join(repo, 'temp.txt'))
    git(repo, 'add', '-A')
    git(repo, 'commit', '-m', 'delete temp')
    expect(history.linesLeft(sha2)).toBe(0)
  })

  test('detects revert and ignores a revert that is itself reverted', () => {
    const repo = initRepo()
    const a = commitFile(repo, 'a.txt', 'keep\n', 'base')
    const b = commitFile(repo, 'b.txt', 'feat1\nfeat2\n', 'feature')
    git(repo, 'revert', '--no-edit', b)
    const rev1 = git(repo, 'rev-parse', 'HEAD')
    const h1 = new GitHistory(repo)
    expect(h1.reverts().get(b)).toBe(rev1)
    expect(h1.reverts().has(a)).toBe(false)
    expect(h1.linesLeft(b)).toBe(0)

    // revert the revert
    git(repo, 'revert', '--no-edit', rev1)
    const rev2 = git(repo, 'rev-parse', 'HEAD')
    const h2 = new GitHistory(repo)
    expect(h2.reverts().has(b)).toBe(false)
    expect(h2.reverts().get(rev1)).toBe(rev2)
  })

  test('handles revert body without trailing period', () => {
    const repo = initRepo()
    const a = commitFile(repo, 'a.txt', 'one\n', 'first')
    writeFileSync(join(repo, 'a.txt'), '')
    git(repo, 'add', 'a.txt')
    git(repo, 'commit', '-m', `Revert first\n\nThis reverts commit ${a}`)
    const rev = git(repo, 'rev-parse', 'HEAD')
    expect(new GitHistory(repo).reverts().get(a)).toBe(rev)
  })

  test('marks rebased-away commit as not in HEAD', () => {
    const repo = initRepo()
    const base = commitFile(repo, 'base.txt', 'base\n', 'base')
    git(repo, 'checkout', '-b', 'side')
    const side = commitFile(repo, 'side.txt', 'side\n', 'side work')
    git(repo, 'checkout', 'main')
    commitFile(repo, 'main.txt', 'main\n', 'main work')
    const history = new GitHistory(repo)
    expect(history.inHead(base)).toBe(true)
    expect(history.exists(side)).toBe(true)
    expect(history.inHead(side)).toBe(false)
    expect(history.linesLeft(side)).toBe(0)
  })

  test('returns null for merge commits in linesAdded and linesLeft', () => {
    const repo = initRepo()
    commitFile(repo, 'base.txt', 'base\n', 'base')
    git(repo, 'checkout', '-b', 'topic')
    commitFile(repo, 'topic.txt', 'topic\n', 'topic')
    git(repo, 'checkout', 'main')
    commitFile(repo, 'main.txt', 'main\n', 'main')
    git(repo, 'merge', '--no-ff', 'topic', '-m', 'merge topic')
    const mergeSha = git(repo, 'rev-parse', 'HEAD')
    const history = new GitHistory(repo)
    expect(history.inHead(mergeSha)).toBe(true)
    expect(history.linesAdded(mergeSha)).toBeNull()
    expect(history.linesLeft(mergeSha)).toBeNull()
  })

  test('returns null for linesLeft when commit adds lines to more than 200 files', () => {
    const repo = initRepo()
    for (let i = 0; i < 201; i++) {
      writeFileSync(join(repo, `f${i}.txt`), `line ${i}\n`)
    }
    git(repo, 'add', '.')
    git(repo, 'commit', '-m', 'many files')
    const sha = git(repo, 'rev-parse', 'HEAD')
    const history = new GitHistory(repo)
    expect(history.linesAdded(sha)).toBe(201)
    expect(history.linesLeft(sha)).toBeNull()
  })
})

/** put a signature header on the HEAD commit, so that git would check it when asked to */
function signHead(repo: string): string {
  const raw = execFileSync('git', ['-C', repo, 'cat-file', 'commit', 'HEAD'], { encoding: 'utf8' })
  const signed = raw.replace('\n\n', '\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n abc\n -----END PGP SIGNATURE-----\n\n')
  const sha = execFileSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--stdin'], { input: signed, encoding: 'utf8' }).trim()
  git(repo, 'update-ref', 'HEAD', sha)
  return sha
}

describe('GitHistory and a repo that is set up against it', () => {
  test('runs no program named in the config, and still sees a signed revert', () => {
    const repo = initRepo()
    const feat = commitFile(repo, 'a.txt', 'one\ntwo\n', 'feat')
    git(repo, 'revert', '--no-edit', feat)
    const rev = signHead(repo)
    const tools = makeDir('tm-tools-')
    const marker = join(tools, 'ran')
    const script = join(tools, 'marker.sh')
    writeFileSync(script, `#!/bin/sh\necho ran >> '${marker}'\nexit 1\n`)
    chmodSync(script, 0o755)
    git(repo, 'config', 'log.showSignature', 'true')
    git(repo, 'config', 'gpg.program', script)
    git(repo, 'config', 'core.fsmonitor', script)

    const history = new GitHistory(repo)
    expect(history.isRepo()).toBe(true)
    expect(history.reverts().get(feat)).toBe(rev)
    expect(history.inHead(feat)).toBe(true)
    expect(history.linesAdded(rev)).toBe(0)
    expect(history.linesAdded(feat)).toBe(2)
    expect(history.linesLeft(feat)).toBe(0)
    expect(existsSync(marker)).toBe(false)
  })

  test('an ignore-revs file named in the config changes nothing, present or missing', () => {
    const repo = initRepo()
    const first = commitFile(repo, 'a.txt', 'old1\nold2\n', 'first')
    const second = commitFile(repo, 'a.txt', 'new1\nnew2\n', 'second')
    const list = join(makeDir('tm-ignore-'), 'revs')
    writeFileSync(list, `${second}\n`)
    for (const value of [list, 'does-not-exist']) {
      git(repo, 'config', 'blame.ignoreRevsFile', value)
      const history = new GitHistory(repo)
      expect(history.linesLeft(first)).toBe(0)
      expect(history.linesLeft(second)).toBe(2)
    }
  })

  test('log.showRoot, diff.renames and diff.orderFile do not change the counts', () => {
    const repo = initRepo()
    const root = commitFile(repo, 'a.txt', 'one\ntwo\n', 'root')
    git(repo, 'mv', 'a.txt', 'b.txt')
    git(repo, 'commit', '-m', 'rename')
    const rename = git(repo, 'rev-parse', 'HEAD')
    git(repo, 'config', 'log.showRoot', 'false')
    git(repo, 'config', 'diff.renames', 'false')
    git(repo, 'config', 'diff.orderFile', 'does-not-exist')
    const history = new GitHistory(repo)
    expect(history.linesAdded(root)).toBe(2)
    expect(history.linesLeft(root)).toBe(2)
    expect(history.linesAdded(rename)).toBe(0)
  })

  test('the commit at the cut of a shallow clone has unknown lines', () => {
    const origin = initRepo()
    commitFile(origin, 'big.txt', 'x\n'.repeat(100), 'big')
    const cut = commitFile(origin, 'big.txt', 'x\n'.repeat(101), 'one more')
    const top = commitFile(origin, 'new.txt', 'n\n', 'top')
    const clone = join(makeDir(), 'shallow')
    execFileSync('git', ['clone', '--depth', '2', `file://${origin}`, clone], { stdio: 'ignore' })
    const history = new GitHistory(clone)
    expect(history.exists(cut)).toBe(true)
    expect(history.linesAdded(cut)).toBeNull()
    expect(history.linesLeft(cut)).toBeNull()
    expect(history.linesAdded(top)).toBe(1)
    expect(history.linesLeft(top)).toBe(1)
  })

  test('sees a revert of a revert first, also when commit dates are out of order', () => {
    const repo = initRepo()
    const at = (day: number, ...args: string[]): string =>
      execFileSync('git', ['-C', repo, '-c', 'user.name=T', '-c', 'user.email=t@e', '-c', 'commit.gpgsign=false', ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, GIT_COMMITTER_DATE: `2026-01-${String(day).padStart(2, '0')}T00:00:00Z` },
      })
    commitFile(repo, 'base.txt', 'base\n', 'base')
    writeFileSync(join(repo, 'a.txt'), 'feat\n')
    git(repo, 'add', 'a.txt')
    at(2, 'commit', '-m', 'feat')
    const feat = git(repo, 'rev-parse', 'HEAD')
    at(10, 'revert', '--no-edit', feat)
    const r1 = git(repo, 'rev-parse', 'HEAD')
    git(repo, 'checkout', '-b', 'b2')
    at(5, 'revert', '--no-edit', r1)
    const r2 = git(repo, 'rev-parse', 'HEAD')
    git(repo, 'checkout', 'main')
    writeFileSync(join(repo, 'c.txt'), 'c\n')
    git(repo, 'add', 'c.txt')
    at(20, 'commit', '-m', 'after r1')
    at(25, 'merge', '--no-ff', 'b2', '-m', 'merge')
    const reverts = new GitHistory(repo).reverts()
    expect(reverts.has(feat)).toBe(false)
    expect(reverts.get(r1)).toBe(r2)
  })

  test('a message that only quotes the revert line is no revert', () => {
    const repo = initRepo()
    const a = commitFile(repo, 'a.txt', 'one\n', 'first')
    commitFile(repo, 'b.txt', 'b\n', `docs: explain undoing\n\nThis reverts commit ${a}.`)
    expect(new GitHistory(repo).reverts().has(a)).toBe(false)
    for (const [i, subject] of ['REVERT: first', 'this reverts first'].entries()) {
      commitFile(repo, `c${i}.txt`, 'c\n', `${subject}\n\nThis reverts commit ${a}.`)
      expect(new GitHistory(repo).reverts().has(a)).toBe(true)
    }
  })

  test('follows a later rename and edit', () => {
    const repo = initRepo()
    const sha = commitFile(repo, 'dir/old name.txt', 'a\nb\nc\nd\ne\nf\n', 'add')
    git(repo, 'mv', 'dir/old name.txt', 'new é.txt')
    git(repo, 'commit', '-m', 'rename')
    commitFile(repo, 'new é.txt', 'a\nb\nc\nd\ne\nchanged\n', 'edit')
    expect(new GitHistory(repo).linesLeft(sha)).toBe(5)
  })

  test('leaves links out of added and left', () => {
    const repo = initRepo()
    symlinkSync('/etc/hosts', join(repo, 'link'))
    writeFileSync(join(repo, 'a.txt'), 'a\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-m', 'link and text')
    const sha = git(repo, 'rev-parse', 'HEAD')
    const history = new GitHistory(repo)
    expect(history.linesAdded(sha)).toBe(1)
    expect(history.linesLeft(sha)).toBe(1)
  })

  test('takes an upper-case commit id', () => {
    const repo = initRepo()
    const sha = commitFile(repo, 'a.txt', 'a\n', 'a')
    expect(new GitHistory(repo).resolve(sha.toUpperCase())).toBe(sha)
  })
})
