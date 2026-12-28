import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SHA = /^[0-9a-fA-F]{7,40}$/
const FULL_SHA = /^[0-9a-f]{40}$/
const REVERT_LINE = /^This reverts commit ([0-9a-f]{40})\.?$/
const REVERT_WORD = /\breverts?\b/i
/** what git itself calls the revert of a revert */
const REAPPLY = /^Reapply "/
const BLAME_HEADER = /^([0-9a-f]{40}) /
const LINK_MODE = '120000'
/** no program named in the repo's config may run, and its settings must not change what is read */
const SAFE = [
  'log.showSignature=false',
  'core.fsmonitor=false',
  'blame.ignoreRevsFile=',
  'log.showRoot=true',
  'diff.orderFile=/dev/null',
].flatMap((setting) => ['-c', setting])
const MAX_FILES = 200
const MAX_BUFFER = 50 * 1024 * 1024

interface AddedFile {
  file: string
  added: number
}

/** Read-only git queries for checking what became of recorded commits. */
export class GitHistory {
  private folder: string
  /** commits where a shallow clone was cut: git sees no parent there */
  private cut: Set<string> | null = null

  /** any folder of the project will do: paths are always read from its top */
  constructor(folder: string) {
    this.folder = folder
    // the newline git adds is taken off, not spaces: they can be part of a folder's name
    this.folder = this.run(['rev-parse', '--show-toplevel'])?.replace(/\r?\n$/, '') || folder
  }

  /** True when the folder is inside a git working tree. */
  isRepo(): boolean {
    return this.run(['rev-parse', '--is-inside-work-tree'])?.trim() === 'true'
  }

  /** Resolve a 7-40 char hex sha to its 40-char commit sha, or null. */
  resolve(sha: string): string | null {
    if (!SHA.test(sha)) return null
    const out = this.run(['rev-parse', '--verify', `${sha.toLowerCase()}^{commit}`])
    const resolved = out?.trim() ?? ''
    return FULL_SHA.test(resolved) ? resolved : null
  }

  /** True when the sha resolves to a commit in this repo. */
  exists(sha: string): boolean {
    return this.resolve(sha) !== null
  }

  /** True if the commit is reachable from HEAD, false if not, null when git fails. */
  inHead(sha: string): boolean | null {
    const resolved = this.resolve(sha)
    if (resolved === null) return null
    try {
      this.git(['merge-base', '--is-ancestor', resolved, 'HEAD'])
      return true
    } catch (e) {
      return (e as { status?: number }).status === 1 ? false : null
    }
  }

  /** Map of reverted commit sha to the commit sha that reverted it. A revert that is itself reverted does not count. Throws when git cannot read the history: an empty map would say that nothing was taken back. */
  reverts(): Map<string, string> {
    // children before parents, whatever the commit dates say: a revert of a revert is seen first
    // git picks the messages with the line, so that a long history does not have to be read whole
    const active = new Map<string, string>()
    if (this.run(['rev-parse', '--verify', 'HEAD^{commit}']) === null) return active
    const out = this.run(['log', '--topo-order', '--fixed-strings', '--grep=This reverts commit', '--format=%H%x00%s%x00%B%x01'])
    if (out === null) throw new Error('git could not read the history of this folder, so nobody can say which commits were taken back')
    const reverted = new Set<string>()
    for (const rawRecord of out.split('\x01')) {
      const record = rawRecord.replace(/^\r?\n/, '')
      const sep = record.indexOf('\x00')
      if (sep === -1) continue
      const commitSha = record.slice(0, sep).trim()
      if (!FULL_SHA.test(commitSha) || reverted.has(commitSha)) continue
      const end = record.indexOf('\x00', sep + 1)
      const subject = record.slice(sep + 1, end)
      // a message can quote the line to explain it: the subject must say it takes something back
      if (!REVERT_WORD.test(subject) && !REAPPLY.test(subject)) continue
      const body = record.slice(end + 1)
      for (const line of body.split('\n')) {
        const match = REVERT_LINE.exec(line.trim())
        if (match === null) continue
        const target = match[1]!
        if (!active.has(target)) active.set(target, commitSha)
        reverted.add(target)
      }
    }
    return active
  }

  /** Total added lines across non-binary files. Returns null for merge commits or when git fails. */
  linesAdded(sha: string): number | null {
    const resolved = this.resolve(sha)
    if (resolved === null) return null
    const files = this.addedByFile(resolved)
    if (files === null) return null
    let total = 0
    for (const entry of files) total += entry.added
    return total
  }

  /** Count lines from this commit still present at HEAD. Follows later renames. Returns null for merge commits, the cut of a shallow clone, more than 200 files, or when git fails. */
  linesLeft(sha: string): number | null {
    const resolved = this.resolve(sha)
    if (resolved === null) return null
    if (this.run(['rev-parse', '--verify', 'HEAD^{commit}']) === null) return null
    const files = this.addedByFile(resolved)
    if (files === null) return null
    const touched = files.filter((entry) => entry.added > 0)
    if (touched.length > MAX_FILES) return null
    let left = 0
    let renames: Map<string, string> | null = null
    for (const entry of touched) {
      let file = entry.file
      if (!this.isFileAtHead(file)) {
        renames ??= this.renamesSince(resolved)
        if (renames === null) return null
        const renamed = renames.get(file)
        // really gone: none of its lines are left
        if (renamed === undefined || !this.isFileAtHead(renamed)) continue
        file = renamed
      }
      // only this flag clears an ignore-revs file that the config names; the empty setting does not
      const blame = this.run(['blame', '--no-ignore-revs-file', '--no-textconv', '-l', '-s', '--line-porcelain', 'HEAD', '--', file])
      if (blame === null) return null
      left += GitHistory.countBlamed(blame, resolved)
    }
    return left
  }

  private isFileAtHead(file: string): boolean {
    return this.run(['cat-file', '-t', `HEAD:${file}`])?.trim() === 'blob'
  }

  /** old name to new name, for files renamed between the commit and HEAD */
  private renamesSince(resolved: string): Map<string, string> | null {
    const out = this.run(['diff', '--no-ext-diff', '--no-textconv', '-M', '--name-status', '-z', resolved, 'HEAD'])
    if (out === null) return null
    const renames = new Map<string, string>()
    const parts = out.split('\0')
    for (let i = 0; i + 1 < parts.length; i += 2) {
      if (!parts[i]!.startsWith('R')) continue
      renames.set(parts[i + 1]!, parts[i + 2]!)
      i++
    }
    return renames
  }

  private isCut(resolved: string): boolean {
    if (this.cut === null) {
      this.cut = new Set()
      const path = this.run(['rev-parse', '--git-path', 'shallow'])?.replace(/\r?\n$/, '')
      try {
        if (path) for (const line of readFileSync(resolve(this.folder, path), 'utf8').split('\n')) this.cut.add(line.trim())
      } catch {
        // no such file: the clone is not shallow
      }
    }
    return this.cut.has(resolved)
  }

  private addedByFile(resolved: string): AddedFile[] | null {
    // without its parent the whole file would look added
    if (this.isCut(resolved)) return null
    const parents = this.run(['rev-list', '--parents', '-n', '1', resolved])
    if (parents === null) return null
    if (parents.trim().split(/\s+/).length > 2) return null
    const out = this.run(['show', '--no-ext-diff', '--no-textconv', '-M', '--raw', '--numstat', '-z', '--format=', resolved])
    if (out === null) return null
    const entries: AddedFile[] = []
    const links = new Set<string>()
    const parts = out.replace(/^\n+/, '').split('\0')
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!
      if (part === '') continue
      // the raw entries come first and give each file's mode: `:<old> <new> <sha> <sha> <status>`, then its path or paths
      if (part.startsWith(':')) {
        const fields = part.split(' ')
        i += /^[RC]/.test(fields[4] ?? '') ? 2 : 1
        if (fields[1] === LINK_MODE) links.add(parts[i]!)
        continue
      }
      const tab1 = part.indexOf('\t')
      if (tab1 === -1) continue
      const tab2 = part.indexOf('\t', tab1 + 1)
      if (tab2 === -1) continue
      const addedText = part.slice(0, tab1)
      let file = part.slice(tab2 + 1)
      if (file === '') {
        // Rename/copy with -z emits: <added>\t<deleted>\t\0<old>\0<new>\0
        const newPath = parts[i + 2]
        if (newPath !== undefined) file = newPath
        i += 2
      }
      if (addedText === '-' || links.has(file)) continue
      const added = Number(addedText)
      if (!Number.isFinite(added) || added < 0) continue
      entries.push({ file, added })
    }
    return entries
  }

  private static countBlamed(blame: string, sha: string): number {
    let count = 0
    let expectHeader = true
    for (const line of blame.split('\n')) {
      if (line === '') continue
      if (expectHeader) {
        const match = BLAME_HEADER.exec(line)
        if (match !== null && match[1] === sha) count++
        expectHeader = false
      } else if (line.startsWith('\t')) {
        expectHeader = true
      }
    }
    return count
  }

  private run(args: string[]): string | null {
    try {
      return this.git(args)
    } catch {
      return null
    }
  }

  /** every git call goes through here; throws when git fails */
  private git(args: string[]): string {
    return execFileSync('git', ['-C', this.folder, ...SAFE, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: MAX_BUFFER,
    })
  }
}
