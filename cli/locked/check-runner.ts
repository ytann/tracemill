import { spawn } from 'node:child_process'

import type { CheckResult } from './list-types'

const KEEP_LINES = 40
const KEEP_CHARS = 64_000
/** after the check ended, how long its output may still come in */
const DRAIN_MS = 500

export type CheckRun = CheckResult & { output: string[] }
export type Run = (command: string, folder: string, limitMs: number) => Promise<CheckRun>

/** runs one approved check in its own process group, so that what stays in that group ends with it; a process that leaves the group is not stopped */
export class CheckRunner {
  static run(command: string, folder: string, limitMs: number): Promise<CheckRun> {
    return new Promise((resolve, reject) => {
      const started = Date.now()
      const child = spawn('sh', ['-c', command], { cwd: folder, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
      let text = ''
      let timedOut = false
      let drain: ReturnType<typeof setTimeout> | undefined
      const keep = (chunk: Buffer): void => { text = (text + chunk.toString('utf8')).slice(-KEEP_CHARS) }
      child.stdout.on('data', keep)
      child.stderr.on('data', keep)
      const timer = setTimeout(() => {
        timedOut = true
        CheckRunner.kill(child.pid)
      }, limitMs)
      child.once('error', (e) => {
        clearTimeout(timer)
        reject(e)
      })
      child.once('exit', () => {
        clearTimeout(timer)
        CheckRunner.kill(child.pid)
        // a process that left the group may still hold the output open
        drain = setTimeout(() => {
          child.stdout.destroy()
          child.stderr.destroy()
        }, DRAIN_MS)
      })
      child.once('close', (code) => {
        clearTimeout(drain)
        const exit = timedOut ? null : code
        resolve({ passed: exit === 0, exit, ms: Date.now() - started, timedOut, output: text.replace(/\n$/, '').split('\n').slice(-KEEP_LINES) })
      })
    })
  }

  private static kill(pid: number | undefined): void {
    if (pid === undefined) return
    try {
      process.kill(-pid, 'SIGKILL')
    } catch (e) {
      // nothing left in the group
      if ((e as { code?: string }).code !== 'ESRCH') throw e
    }
  }
}
