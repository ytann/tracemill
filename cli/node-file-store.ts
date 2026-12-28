import { gunzipSync, gzipSync } from 'node:zlib'
import * as fs from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import type { FileStore } from '../hooks/process/file-store'

const MISSING = 'ENOENT'
const LINKS_MAX = 40
/** what the store creates holds prompts and commands: for its owner only */
const DIR_MODE = 0o700
const FILE_MODE = 0o600

/** FileStore over node:fs. Missing files read as null (or 0 and []). */
export class NodeFileStore implements FileStore {
  private static writes = 0

  async read(path: string): Promise<string | null> {
    try {
      return await fs.readFile(path, 'utf8')
    } catch (e) {
      return NodeFileStore.absent(e) ? null : Promise.reject(e)
    }
  }

  async readFrom(path: string, byteOffset: number): Promise<string | null> {
    try {
      return (await fs.readFile(path)).subarray(byteOffset).toString('utf8')
    } catch (e) {
      return NodeFileStore.absent(e) ? null : Promise.reject(e)
    }
  }

  async append(path: string, text: string): Promise<void> {
    await fs.mkdir(dirname(path), { recursive: true, mode: DIR_MODE })
    await fs.appendFile(path, path.endsWith('.jsonl') && (await NodeFileStore.endsCut(path)) ? `\n${text}` : text, { encoding: 'utf8', mode: FILE_MODE })
  }

  /** a crash can leave the last line of a log without its end; what follows must not be glued to it */
  private static async endsCut(path: string): Promise<boolean> {
    const file = await fs.open(path, 'r').catch(() => null)
    if (file === null) return false
    try {
      const info = await file.stat()
      if (!info.isFile() || info.size === 0) return false
      return (await file.read(Buffer.alloc(1), 0, 1, info.size - 1)).buffer[0] !== 0x0a
    } finally {
      await file.close()
    }
  }

  /** the file a link leads to. Not realpath on the file itself: when another write swaps it at that moment, Bun answers with a path that does not exist */
  private static async end(path: string): Promise<string> {
    let at = path
    for (let i = 0; i < LINKS_MAX; i++) {
      const to = await fs.readlink(at).catch(() => null)
      if (to === null) return at
      at = resolve(await fs.realpath(dirname(at)), to)
    }
    throw new Error(`${path} goes through too many links.`)
  }

  async write(path: string, text: string): Promise<void> {
    await fs.mkdir(dirname(path), { recursive: true, mode: DIR_MODE })
    const old = await fs.stat(path).catch(() => null)
    if (old !== null && !old.isFile()) {
      // /dev/stdout and the like: nothing to swap
      await fs.writeFile(path, text, 'utf8')
      return
    }
    // written beside it and swapped in, so a crash half way leaves the old file whole; a link stays a link
    const real = old === null ? path : await NodeFileStore.end(path)
    if (old !== null) await fs.access(real, fs.constants.W_OK)
    const temp = `${real}.${process.pid}-${++NodeFileStore.writes}.tmp`
    try {
      await fs.writeFile(temp, text, { encoding: 'utf8', mode: FILE_MODE, flag: 'wx' })
      await fs.rename(temp, real)
    } catch (e) {
      await fs.rm(temp, { force: true })
      throw e
    }
  }

  async replace(path: string, text: string): Promise<void> {
    const real = await fs.realpath(path)
    // the rename below would get past a file its owner made read-only
    await fs.access(real, fs.constants.W_OK)
    const temp = `${real}.${process.pid}.tmp`
    try {
      await fs.writeFile(temp, text, { encoding: 'utf8', mode: FILE_MODE, flag: 'wx' })
      await fs.chmod(temp, (await fs.stat(real)).mode & 0o777)
      await fs.rename(temp, real)
    } catch (e) {
      await fs.rm(temp, { force: true })
      throw e
    }
  }

  async size(path: string): Promise<number> {
    try {
      return (await fs.stat(path)).size
    } catch (e) {
      return NodeFileStore.absent(e) ? 0 : Promise.reject(e)
    }
  }

  /** a file where a folder is expected, such as .DS_Store, holds nothing */
  async list(dir: string): Promise<string[]> {
    try {
      return await fs.readdir(dir)
    } catch (e) {
      return NodeFileStore.absent(e) || (e as { code?: unknown } | null)?.code === 'ENOTDIR' ? [] : Promise.reject(e)
    }
  }

  async rename(from: string, to: string): Promise<void> {
    await fs.rename(from, to)
  }

  async remove(path: string): Promise<void> {
    await fs.rm(path, { force: true })
  }

  async gzip(from: string, to: string): Promise<void> {
    await fs.writeFile(to, gzipSync(await fs.readFile(from)), { mode: FILE_MODE })
    await fs.unlink(from)
  }

  async readGz(path: string): Promise<string | null> {
    try {
      return gunzipSync(await fs.readFile(path)).toString('utf8')
    } catch (e) {
      return NodeFileStore.absent(e) ? null : Promise.reject(new Error(`${path} cannot be read (${e instanceof Error ? e.message : String(e)}); move it out of the folder to go on without it`))
    }
  }

  private static absent(e: unknown): boolean {
    return typeof e === 'object' && e !== null && (e as { code?: unknown }).code === MISSING
  }
}
