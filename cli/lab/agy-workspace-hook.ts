import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

const NAME = 'tracemill-lab'

/** puts the guard hook into a run's copy as an agy workspace hook, and takes it out again */
export class AgyWorkspaceHook {
  static isAgy(command: string[]): boolean {
    // the plan's own words: {prompt} is not filled in yet
    return command.some((a) => basename(a) === 'agy' || /(^|[\s;&|/])agy(\s|$)/.test(a))
  }

  /** adds the hook beside any the task has; the returned call puts the folder back */
  static async add(copy: string): Promise<() => Promise<void>> {
    const dir = join(copy, '.agents')
    const file = join(dir, 'hooks.json')
    const hadDir = existsSync(dir)
    const before = existsSync(file) ? await readFile(file, 'utf8') : null
    const quote = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`
    const run = [{ type: 'command', command: `${quote(process.execPath)} ${quote(join(import.meta.dir, 'agy-guard-hook.ts'))}`, timeout: 30 }]
    const tools = [{ matcher: '*', hooks: run }]
    await mkdir(dir, { recursive: true })
    await writeFile(file, `${JSON.stringify({ ...(before === null ? {} : (JSON.parse(before) as object)), [NAME]: { PreToolUse: tools, PostToolUse: tools, PreInvocation: run } }, null, 2)}\n`)
    return async () => {
      if (before !== null) await writeFile(file, before)
      else await rm(hadDir ? file : dir, { recursive: true, force: true })
    }
  }
}
