import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { AgyLiveGuard } from '../agy/agy-live-guard'
import { AgyOwnRun } from '../agy/agy-own-run'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'
import { ImportAgyCommand } from './import-agy-command'
import { ViewCommand } from './view-command'

export interface AgyHookDeps {
  /** the whole payload agy sends on stdin */
  stdin: () => Promise<string>
  /** starts `agy-hook` with these arguments as its own detached process */
  spawnDetached: (args: string[]) => void
}

const TRANSCRIPT = 'transcript.jsonl'
const LOG = 'agy-hook.log'
const RETRY_MS = 500
const GIVE_UP_MS = 60_000
const STALE_MS = 5 * 60_000

/**
 * Runs when an agy turn stops. With no arguments it is the hook: it reads the payload, starts the record step
 * in the background and prints {}. With `--record <file> --case <name>` it imports that one transcript and rebuilds the page.
 * A hook must never disturb the session, so the hook always prints {} and errors go to agy-hook.log.
 */
export class AgyHookCommand {
  static async run(args: string[], env: CliEnv, deps: AgyHookDeps): Promise<number> {
    if (args.includes('--record')) return AgyHookCommand.record(args, env)
    return AgyHookCommand.hook(env, deps)
  }

  private static async hook(env: CliEnv, deps: AgyHookDeps): Promise<number> {
    try {
      const payload = parse(await deps.stdin())
      const workspace = Array.isArray(payload?.workspacePaths) ? payload.workspacePaths[0] : undefined
      if (AgyOwnRun.is(workspace ?? payload?.cwd)) {
        env.out('{}')
        return 0
      }
      // a call that was asked about and declined in the turn's last step is counted here
      if (payload !== null) await new AgyLiveGuard({ home: '', pipelineDir: env.pipelineDir, files: env.files, now: env.now }).flush(payload)
      if (payload !== null && typeof payload.transcriptPath === 'string') {
        const sibling = join(dirname(payload.transcriptPath), TRANSCRIPT)
        if (existsSync(sibling)) {
          deps.spawnDetached(['agy-hook', '--record', sibling, '--case', ImportAgyCommand.caseName(workspace ?? payload.cwd)])
        }
      }
    } catch (e) {
      log(env, `hook: ${message(e)}`)
    }
    env.out('{}')
    return 0
  }

  private static async record(args: string[], env: CliEnv): Promise<number> {
    const a = new CliArgs(args)
    const file = a.flag('--record')
    const name = a.flag('--case')
    if (file === undefined || name === undefined) {
      log(env, 'record: needs --record <file> and --case <name>')
      return 1
    }
    // import and view print their lines for a person at a terminal; here only their errors are kept
    const quiet: CliEnv = { ...env, out: () => {}, err: (m) => log(env, m) }
    // one lock for all: every record step writes the same database and pages
    const lock = join(env.pipelineDir, 'agy-record.lock')
    try {
      if (!(await AgyHookCommand.take(lock))) {
        log(env, `record: gave up waiting for ${lock}`)
        return 1
      }
      try {
        const imported = await ImportAgyCommand.run([file, '--case', name], quiet)
        await ViewCommand.run([name], quiet)
        return imported
      } finally {
        rmSync(lock, { force: true })
      }
    } catch (e) {
      log(env, `record: ${message(e)}`)
      return 1
    }
  }

  /** one holder at a time: the lock file is made only if it is not there; a lock older than 5 minutes is taken as left by a crash */
  private static async take(path: string): Promise<boolean> {
    const until = Date.now() + GIVE_UP_MS
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    for (;;) {
      try {
        closeSync(openSync(path, 'wx', 0o600))
        return true
      } catch (e) {
        if ((e as { code?: string }).code !== 'EEXIST') throw e
        if (AgyHookCommand.stale(path)) {
          rmSync(path, { force: true })
          continue
        }
        if (Date.now() >= until) return false
        await new Promise((r) => setTimeout(r, RETRY_MS))
      }
    }
  }

  private static stale(path: string): boolean {
    try {
      return Date.now() - statSync(path).mtimeMs > STALE_MS
    } catch {
      // gone between the two calls: the next try will take it
      return false
    }
  }
}

function parse(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** the log is a courtesy: if it cannot be written, there is no other place to say so */
function log(env: CliEnv, text: string): void {
  try {
    mkdirSync(env.pipelineDir, { recursive: true })
    appendFileSync(join(env.pipelineDir, LOG), `${new Date(env.now()).toISOString()} ${text}\n`)
  } catch {
    // nothing else can be done here
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
