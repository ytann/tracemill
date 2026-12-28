import type { ErrorKind } from '../error-kind'
import type { GuardCall, GuardHistory } from './guard-history'
import type { CallMatch, GuardCondition, GuardRule } from './guard-rule'

export interface GuardVerdict { ruleId: string; action: 'ask' | 'deny' | 'hint'; message: string }

type Needs = Extract<GuardCondition, { kind: 'needs' }>
type Step = Omit<GuardCall, 'ok'>

const RANK: Record<GuardRule['action'], number> = { deny: 3, ask: 2, hint: 1 }
const EDITS = ['Edit', 'MultiEdit', 'Write']
const REREAD_ERRORS: readonly ErrorKind[] = ['text_not_found', 'text_not_unique', 'file_changed']

/** decides from the rules and the calls so far; same input, same answer; never throws */
export class GuardEngine {
  private readonly rules: GuardRule[]

  constructor(rules: GuardRule[]) {
    this.rules = [...rules]
  }

  decide(next: Step, history: GuardHistory): GuardVerdict | null {
    const calls = history.calls()
    const hits: GuardVerdict[] = []
    for (const rule of this.rules) {
      if (GuardEngine.fires(rule, next, calls)) hits.push({ ruleId: rule.id, action: rule.action, message: rule.message })
    }
    hits.sort((a, b) => RANK[b.action] - RANK[a.action] || (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0))
    return hits[0] ?? null
  }

  /** whether the rule is about this step at all, fired or not */
  static applies(rule: GuardRule, next: Step): boolean {
    return GuardEngine.matches(rule.on, next)
  }

  private static fires(rule: GuardRule, next: Step, calls: readonly GuardCall[]): boolean {
    if (!GuardEngine.matches(rule.on, next)) return false
    const c = rule.condition
    if (c.kind === 'needs') return !GuardEngine.needsMet(c, next, calls)
    if (c.kind === 'repeat') return GuardEngine.repeated(c.times, next, calls)
    if (c.kind === 'failed-before') return GuardEngine.failedBefore(c.errors, next, calls)
    if (c.kind === 'needs-reread') return GuardEngine.needsReread(next, calls)
    return rule.action !== 'deny'
  }

  private static failedBefore(errors: ErrorKind[], next: Step, calls: readonly GuardCall[]): boolean {
    for (let i = calls.length - 1; i >= 0; i--) {
      const h = calls[i]
      if (h.tool === next.tool && h.head === next.head && h.sub === next.sub) {
        return h.ok === false && h.error !== undefined && errors.includes(h.error)
      }
    }
    return false
  }

  private static needsReread(next: Step, calls: readonly GuardCall[]): boolean {
    for (const file of next.files) {
      for (let i = calls.length - 1; i >= 0; i--) {
        const h = calls[i]
        if (!h.files.includes(file)) continue
        if (EDITS.includes(h.tool) && h.ok === false && h.error !== undefined && REREAD_ERRORS.includes(h.error)) return true
        break
      }
    }
    return false
  }

  private static needsMet(c: Needs, next: Step, calls: readonly GuardCall[]): boolean {
    const from = c.since === 'last-edit' ? GuardEngine.lastEdit(calls) + 1 : 0
    for (let i = calls.length - 1; i >= from; i--) {
      const h = calls[i]
      if (h.ok === true && GuardEngine.matches(c.before, h) && (!c.sameFile || GuardEngine.covers(h.files, next.files))) return true
    }
    return false
  }

  private static repeated(times: number, next: Step, calls: readonly GuardCall[]): boolean {
    if (times < 1 || calls.length < times) return false
    for (let i = calls.length - times; i < calls.length; i++) {
      const h = calls[i]
      if (h.ok !== false || h.tool !== next.tool || h.head !== next.head || h.sub !== next.sub || !GuardEngine.same(h.files, next.files)) return false
    }
    return true
  }

  private static lastEdit(calls: readonly GuardCall[]): number {
    for (let i = calls.length - 1; i >= 0; i--) {
      if (calls[i].ok === true && EDITS.includes(calls[i].tool)) return i
    }
    return -1
  }

  private static matches(m: CallMatch, c: Step): boolean {
    const exts = m.exts
    return (m.tools === undefined || m.tools.includes(c.tool))
      && (m.heads === undefined || m.heads.includes(c.head))
      && (m.subs === undefined || m.subs.includes(c.sub))
      && (m.commands === undefined || m.commands.includes(c.head) || (c.sub !== '' && m.commands.includes(`${c.head} ${c.sub}`)))
      && (exts === undefined || c.files.some((f) => exts.includes(GuardEngine.ext(f))))
  }

  private static covers(have: string[], need: string[]): boolean {
    return need.length > 0 && need.every((f) => have.includes(f))
  }

  private static same(a: string[], b: string[]): boolean {
    return a.length === b.length && a.every((x, i) => x === b[i])
  }

  private static ext(path: string): string {
    const base = path.split('/').pop() ?? ''
    const dot = base.lastIndexOf('.')
    return dot <= 0 ? '' : base.slice(dot + 1).toLowerCase()
  }
}
