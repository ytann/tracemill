import type { FileStore } from '../../hooks/process/file-store'
import { JudgeText } from '../judge/judge-text'
import { NO_TOKEN_GOALS, type TokenGoals } from './token-goals'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isIds = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string' && x !== '')

const NAME_MAX = 80

/** what the user said about one project's goals, in a file of its own; FileStore writes it whole or not at all, for its owner only */
export class TokenGoalStore {
  constructor(private readonly files: FileStore, private readonly path: string) {}

  static pathFor(pipelineDir: string, caseName: string): string {
    return `${pipelineDir}/token-goals/${caseName.replace(/[^A-Za-z0-9._-]/g, '_')}.json`
  }

  static cleanName(name: string): string {
    return JudgeText.clean(name, NAME_MAX)
  }

  /** nothing said when the file is missing; throws when it is not valid, so it is never written over */
  async load(): Promise<TokenGoals> {
    const text = await this.files.read(this.path)
    if (text === null) return NO_TOKEN_GOALS
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      throw this.invalid('it is not JSON')
    }
    if (!isObj(raw) || raw.version !== 1) throw this.invalid('its version is not 1')
    if (!isIds(raw.aside) || !isIds(raw.keep)) throw this.invalid('aside and keep must be lists of task ids')
    if (!Array.isArray(raw.goals)) throw this.invalid('goals is not a list')
    const goals = raw.goals.map((g) => {
      if (!isObj(g) || typeof g.name !== 'string' || !isIds(g.taskIds)) throw this.invalid('a goal needs a name and a list of task ids')
      return { name: TokenGoalStore.cleanName(g.name), taskIds: g.taskIds }
    })
    return { goals, aside: raw.aside, keep: raw.keep }
  }

  async leaveOut(taskId: string): Promise<void> {
    const now = await this.load()
    await this.save({ ...TokenGoalStore.without(now, [taskId]), aside: [...now.aside.filter((id) => id !== taskId), taskId], keep: now.keep.filter((id) => id !== taskId) })
  }

  /** `pin`: the rule would leave the task out again, so it is kept by name; else nothing about it needs to be saved */
  async putBack(taskId: string, pin = true): Promise<void> {
    const now = await this.load()
    await this.save({ ...now, aside: now.aside.filter((id) => id !== taskId), keep: [...now.keep.filter((id) => id !== taskId), ...(pin ? [taskId] : [])] })
  }

  /** gives the goal exactly these tasks; they leave any other goal, and are on topic again */
  async name(name: string, taskIds: string[]): Promise<void> {
    const now = await this.load()
    const rest = TokenGoalStore.without({ ...now, goals: now.goals.filter((g) => g.name !== name) }, taskIds)
    await this.save({ ...rest, goals: [...rest.goals, { name, taskIds: [...new Set(taskIds)] }], aside: now.aside.filter((id) => !taskIds.includes(id)) })
  }

  /** takes a goal the user named back; false when there is none of that name */
  async unname(name: string): Promise<boolean> {
    const now = await this.load()
    const goals = now.goals.filter((g) => g.name.toLowerCase() !== name.toLowerCase())
    if (goals.length === now.goals.length) return false
    await this.save({ ...now, goals })
    return true
  }

  private static without(now: TokenGoals, taskIds: string[]): TokenGoals {
    const goals = now.goals.map((g) => ({ ...g, taskIds: g.taskIds.filter((id) => !taskIds.includes(id)) })).filter((g) => g.taskIds.length > 0)
    return { ...now, goals }
  }

  private async save(next: TokenGoals): Promise<void> {
    await this.files.write(this.path, `${JSON.stringify({ version: 1, ...next }, null, 2)}\n`)
  }

  private invalid(why: string): Error {
    return new Error(`${this.path} is not valid: ${why}; nothing was changed`)
  }
}
