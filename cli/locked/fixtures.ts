import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import type { CheckResult, Hasher, Item, ListEvent, ListEventBody } from './list-types'

export const item = (id: string, more: Partial<Item> = {}): Item => ({ id, title: `title ${id}`, check: `check ${id}`, checkFiles: [], files: [`${id}.ts`], needs: [], ...more })

/** numbers the bodies as the log does */
export const events = (...bodies: ListEventBody[]): ListEvent[] => bodies.map((b, i) => ({ ...b, v: 1, n: i + 1, ts: i + 1 }))

export class StubHasher implements Hasher {
  version = 'h1'
  readonly contents = new Map<string, string>()

  project(): string {
    return this.version
  }

  files(paths: string[]): string {
    return paths.map((p) => `${p}=${this.contents.get(p) ?? '0'}`).join(',')
  }

  change(path: string, to: string): void {
    this.contents.set(path, to)
    this.version = `${this.version}+${path}:${to}`
  }
}

export class StubRunner {
  readonly ran: string[] = []
  readonly failing = new Set<string>()
  during: () => void = () => {}

  run = async (command: string): Promise<CheckResult & { output: string[] }> => {
    this.ran.push(command)
    this.during()
    const passed = !this.failing.has(command)
    return { passed, exit: passed ? 0 : 1, ms: 5, timedOut: false, output: ['out'] }
  }
}

export const memory = (): MemoryFileStore => new MemoryFileStore()
