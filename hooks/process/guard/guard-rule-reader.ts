import { ERROR_KINDS, type ErrorKind } from '../error-kind'
import type { CallMatch, GuardCondition, GuardRule } from './guard-rule'

const RULE_KEYS = ['v', 'id', 'title', 'on', 'condition', 'action', 'message', 'fromMistakes']
const MATCH_KEYS = ['tools', 'heads', 'subs', 'exts', 'commands']
const NEEDS_KEYS = ['kind', 'before', 'sameFile', 'since']
const REPEAT_KEYS = ['kind', 'times']
const FAILED_BEFORE_KEYS = ['kind', 'errors']
const KIND_ONLY_KEYS = ['kind']
const ACTIONS = ['ask', 'deny', 'hint'] as const
const SINCE = ['session', 'last-edit'] as const
const ID = /^[a-z0-9-]{3,60}$/
const TEXT_MAX = 300
const TIMES_MIN = 2
const TIMES_MAX = 10

type Plain = Record<string, unknown>

/** reads a stored rule; anything not exactly right gives null, and nothing in a rule is ever run */
export class GuardRuleReader {
  static parse(value: unknown): GuardRule | null {
    if (!GuardRuleReader.plain(value) || !GuardRuleReader.only(value, RULE_KEYS)) return null
    const { v, id, title, on, condition, action, message, fromMistakes } = value
    if (v !== 1 || typeof id !== 'string' || !ID.test(id)) return null
    if (!GuardRuleReader.text(title) || !GuardRuleReader.text(message)) return null
    const match = GuardRuleReader.match(on)
    const cond = GuardRuleReader.condition(condition)
    const kind = ACTIONS.find((a) => a === action)
    if (match === null || cond === null || kind === undefined) return null
    if (cond.kind === 'always' && kind === 'deny') return null
    if (!Array.isArray(fromMistakes) || !fromMistakes.every((s): s is string => typeof s === 'string')) return null
    return { v: 1, id, title, on: match, condition: cond, action: kind, message, fromMistakes: [...fromMistakes] }
  }

  private static condition(value: unknown): GuardCondition | null {
    if (!GuardRuleReader.plain(value)) return null
    if (value.kind === 'needs') {
      if (!GuardRuleReader.only(value, NEEDS_KEYS)) return null
      const before = GuardRuleReader.match(value.before)
      const sameFile = value.sameFile
      const since = SINCE.find((s) => s === value.since)
      if (before === null || typeof sameFile !== 'boolean' || since === undefined) return null
      return { kind: 'needs', before, sameFile, since }
    }
    if (value.kind === 'repeat') {
      if (!GuardRuleReader.only(value, REPEAT_KEYS)) return null
      const times = value.times
      if (typeof times !== 'number' || !Number.isInteger(times) || times < TIMES_MIN || times > TIMES_MAX) return null
      return { kind: 'repeat', times }
    }
    if (value.kind === 'failed-before') {
      if (!GuardRuleReader.only(value, FAILED_BEFORE_KEYS)) return null
      const errors = value.errors
      if (!Array.isArray(errors) || errors.length === 0 || !errors.every((e): e is ErrorKind => typeof e === 'string' && ERROR_KINDS.includes(e as ErrorKind))) return null
      return { kind: 'failed-before', errors: [...errors] }
    }
    if (value.kind === 'needs-reread') {
      return GuardRuleReader.only(value, KIND_ONLY_KEYS) ? { kind: 'needs-reread' } : null
    }
    if (value.kind === 'always') {
      return GuardRuleReader.only(value, KIND_ONLY_KEYS) ? { kind: 'always' } : null
    }
    return null
  }

  private static match(value: unknown): CallMatch | null {
    if (!GuardRuleReader.plain(value) || !GuardRuleReader.only(value, MATCH_KEYS)) return null
    const keys = Object.keys(value)
    if (keys.length === 0) return null
    const out: CallMatch = {}
    for (const key of keys as (keyof CallMatch)[]) {
      const list = value[key]
      if (!Array.isArray(list) || !list.every((s): s is string => typeof s === 'string')) return null
      out[key] = [...list]
    }
    return out
  }

  private static text(value: unknown): value is string {
    return typeof value === 'string' && value.trim() !== '' && Array.from(value).length <= TEXT_MAX
  }

  private static only(value: Plain, allowed: string[]): boolean {
    return Object.keys(value).every((key) => allowed.includes(key))
  }

  private static plain(value: unknown): value is Plain {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
  }
}
