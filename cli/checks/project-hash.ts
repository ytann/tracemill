import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, lstatSync, openSync, readSync, readlinkSync, realpathSync, statSync, type Stats } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export interface HashResult { hash: string; files: number }
interface Entry { kind: 'f' | 'x' | 'l' | 's'; digest: string }

const MAX_BUFFER = 64 * 1024 * 1024
const CHUNK_SIZE = 64 * 1024
/** the project's own git settings must not run a program */
const SAFE_GIT = ['-c', 'core.fsmonitor=false']

/** Deterministic sha256 fingerprint of a git project's tracked and untracked files, or of named files. */
export class ProjectHash {
  /** sha256 over the sorted list of `path NUL kind NUL sha256(content) NUL` of all files git tracks or would add (`git ls-files -z --cached --others --exclude-standard`). kind: 'x' executable, 'f' file, 'l' link (its target text is hashed, and the content of the file it leads to; a link to a folder or to nothing: the text only). A tracked file missing on disk, and anything that is no file, link or folder, counts as gone. Throws with a plain message when the folder is not in git */
  static of(folder: string): HashResult {
    const sorted = ProjectHash.listed(folder).sort(ProjectHash.compare)
    const hasher = createHash('sha256')
    let files = 0
    for (const rel of sorted) {
      const full = join(folder, rel)
      const stat = ProjectHash.statOf(full)
      const entry = stat === null ? null : ProjectHash.entryOf(full, stat)
      if (entry === null) continue
      hasher.update(`${rel}\0${entry.kind}\0${entry.digest}\0`)
      files += 1
    }
    return { hash: hasher.digest('hex'), files }
  }

  /** the same for named files only; a missing file gives the word 'missing' in place of its hash. A folder stands for the files in it that `of` would list. Paths outside the folder, a link to a folder and anything that is no file are refused with an error */
  static ofFiles(folder: string, paths: string[]): HashResult {
    const root = ProjectHash.realRoot(folder)
    const entries = new Map<string, Entry>()
    let listed: string[] | null = null
    for (const p of paths) {
      const rel = ProjectHash.inside(root, p)
      const full = join(root, rel)
      const stat = ProjectHash.statOf(full)
      if (stat === null) {
        entries.set(rel, { kind: 'f', digest: 'missing' })
      } else if (stat.isDirectory()) {
        listed ??= ProjectHash.listed(root)
        const before = entries.size
        let found = 0
        for (const under of listed.filter((l) => l === rel || l.startsWith(`${rel}/`))) {
          const file = join(root, under)
          const info = ProjectHash.statOf(file)
          const entry = info === null ? null : ProjectHash.entryOf(file, info)
          if (entry === null) continue
          found += 1
          entries.set(under, entry)
        }
        if (found === 0) throw new Error(`The folder ${p} has no file that git tracks or would add.`)
      } else {
        const entry = ProjectHash.entryOf(full, stat)
        const end = stat.isSymbolicLink() ? ProjectHash.leadsTo(full) : null
        if (end?.isDirectory() === true) throw new Error(`${p} is a link to a folder, so it cannot be hashed. Name the folder itself.`)
        if (entry === null || (end !== null && !end.isFile())) {
          throw new Error(`${p} is not a file, so it cannot be hashed.`)
        }
        entries.set(rel, entry)
      }
    }
    const hasher = createHash('sha256')
    for (const rel of [...entries.keys()].sort(ProjectHash.compare)) {
      const entry = entries.get(rel)!
      hasher.update(`${rel}\0${entry.kind}\0${entry.digest}\0`)
    }
    return { hash: hasher.digest('hex'), files: entries.size }
  }

  /** every path git tracks or would add, once each */
  private static listed(folder: string): string[] {
    const raw = ProjectHash.lsFiles(folder)
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)
    } catch {
      // a name read wrong would point to no file, and that file would be left out without a word
      throw new Error(`The project cannot be hashed: a file name in ${folder} is not valid UTF-8.`)
    }
    return [...new Set(text.split('\0').filter((p) => p !== '').map((p) => (p.endsWith('/') ? p.slice(0, -1) : p)))]
  }

  private static lsFiles(folder: string): Buffer {
    try {
      return execFileSync('git', [...SAFE_GIT, '-C', folder, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: MAX_BUFFER,
      })
    } catch {
      throw new Error(`Folder is not in git: ${folder}`)
    }
  }

  private static realRoot(folder: string): string {
    try {
      return realpathSync(folder)
    } catch {
      throw new Error(`Folder does not exist: ${folder}`)
    }
  }

  private static inside(root: string, rawPath: string): string {
    if (rawPath.includes('\0')) throw new Error('Path contains a null byte.')
    const full = resolve(root, rawPath)
    const rel = relative(root, full)
    if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new Error(`Path is outside folder: ${rawPath}`)
    }
    const realParent = ProjectHash.existingRealParent(dirname(full))
    if (realParent !== root && !realParent.startsWith(`${root}${sep}`)) {
      throw new Error(`Path is outside folder: ${rawPath}`)
    }
    return rel.split(sep).join('/')
  }

  private static existingRealParent(dir: string): string {
    let cur = dir
    for (;;) {
      try {
        return realpathSync(cur)
      } catch (err) {
        if (!ProjectHash.gone(err)) throw err
        const next = dirname(cur)
        if (next === cur) throw err
        cur = next
      }
    }
  }

  /** null when there is nothing at the path */
  private static statOf(full: string): Stats | null {
    try {
      return lstatSync(full)
    } catch (err) {
      if (ProjectHash.gone(err)) return null
      throw err
    }
  }

  /** what a link ends at; null when it ends nowhere or goes in a circle */
  private static leadsTo(link: string): Stats | null {
    try {
      return statSync(link)
    } catch (err) {
      if (ProjectHash.gone(err) || (err as NodeJS.ErrnoException).code === 'ELOOP') return null
      throw err
    }
  }

  /** whether the folder is the top of its own repository; an empty submodule folder belongs to the one around it */
  private static isRepo(folder: string): boolean {
    try {
      const top = execFileSync('git', [...SAFE_GIT, '-C', folder, 'rev-parse', '--show-toplevel'], { stdio: ['ignore', 'pipe', 'ignore'] })
      return realpathSync(top.toString('utf8').replace(/\n$/, '')) === realpathSync(folder)
    } catch {
      return false
    }
  }

  /** null for a pipe, socket or device: opening one could wait for ever */
  private static entryOf(full: string, stat: Stats): Entry | null {
    if (stat.isSymbolicLink()) {
      const text = createHash('sha256').update(readlinkSync(full, 'buffer')).digest('hex')
      if (ProjectHash.leadsTo(full)?.isFile() !== true) return { kind: 'l', digest: text }
      return { kind: 'l', digest: createHash('sha256').update(`${text}\0${ProjectHash.hashFile(full)}`).digest('hex') }
    }
    if (stat.isDirectory()) return { kind: 's', digest: ProjectHash.isRepo(full) ? ProjectHash.of(full).hash : '' }
    if (!stat.isFile()) return null
    const kind = (stat.mode & 0o111) !== 0 ? 'x' : 'f'
    return { kind, digest: ProjectHash.hashFile(full) }
  }

  private static hashFile(full: string): string {
    const hasher = createHash('sha256')
    const buf = Buffer.allocUnsafe(CHUNK_SIZE)
    const fd = openSync(full, 'r')
    try {
      for (;;) {
        const bytes = readSync(fd, buf, 0, CHUNK_SIZE, null)
        if (bytes === 0) break
        hasher.update(bytes === CHUNK_SIZE ? buf : buf.subarray(0, bytes))
      }
    } finally {
      closeSync(fd)
    }
    return hasher.digest('hex')
  }

  /** no such file, or a folder on the way to it is now a file */
  private static gone(err: unknown): boolean {
    const code = (err as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR'
  }

  private static compare(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0
  }
}
