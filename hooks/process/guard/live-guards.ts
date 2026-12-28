import { ErrorKinds, type ErrorKind } from '../error-kind'
import type { GuardRule } from './guard-rule'
import { GuardEngine } from './guard-engine'
import type { GuardMode, LiveGuard } from './guard-file'
import { GuardHistory, type GuardCall } from './guard-history'
import { GuardSteps, type GuardStep } from './guard-steps'

/** one line of a session's record: a rule fired on a call; ok says how the call then went, null when it did not run or nobody knows */
export interface GuardFire { v: 1; ts: number; rule: string; mode: GuardMode; action: GuardRule['action']; tool: string; ok: boolean | null; error?: ErrorKind }

export interface LiveDecision { deny: string | null; ask: string | null; hints: string[]; fired: LiveGuard[] }

const MAX_ASKS = 100

/** runs the user's rules on live calls: a rule that is only watched never changes a call */
export class LiveGuards {
  private readonly engines: { guard: LiveGuard; engine: GuardEngine }[]
  private readonly histories = new Map<string, GuardHistory>()
  private readonly asks = new Map<string, string>()

  constructor(guards: LiveGuard[]) {
    this.engines = guards.map((guard) => ({ guard, engine: new GuardEngine([guard.rule]) }))
  }

  get active(): boolean {
    return this.engines.length > 0
  }

  /** what the rules say about a call that is about to run */
  before(tool: string, input: unknown, agent: string, toolUseId?: string): LiveDecision {
    const steps = GuardSteps.of(tool, input)
    const fired = this.firing(steps, agent)
    const text = (action: GuardRule['action']): string[] => fired.filter((g) => g.mode === 'on' && g.rule.action === action).map((g) => g.rule.message)
    const ask = text('ask')[0] ?? null
    if (ask !== null && toolUseId !== undefined) {
      if (this.asks.size >= MAX_ASKS) this.asks.delete(this.asks.keys().next().value!)
      this.asks.set(toolUseId, ask)
    }
    return { deny: text('deny')[0] ?? null, ask, hints: text('hint'), fired }
  }

  /** the reason a person should be asked about this call, once; null when no rule wants it */
  takeAsk(toolUseId: string | undefined): string | null {
    if (toolUseId === undefined) return null
    const reason = this.asks.get(toolUseId) ?? null
    this.asks.delete(toolUseId)
    return reason
  }

  /** true when an error is a person or a permission rule saying no: the step did not run, so it neither worked nor failed */
  static declined(errorText: string): boolean {
    return /^(?:error: )?permission (?:to use|for this action)\b/i.test(errorText.trim()) || ErrorKinds.of(errorText, false) === 'cancelled'
  }

  /** remembers a call that ran, and gives what it added. When a chain fails, which part failed is not known */
  after(tool: string, input: unknown, agent: string, ok: boolean, error?: ErrorKind): GuardCall[] {
    const steps = GuardSteps.of(tool, input)
    // a call that was only started says nothing about how it ends
    const started = typeof input === 'object' && input !== null && (input as { run_in_background?: unknown }).run_in_background === true
    const worked = LiveGuards.outcomes(steps).map((w) => (started ? null : w))
    const known = !ok && steps.length === 1 && error !== undefined && ErrorKinds.known(error) ? { error } : {}
    const calls = steps.map((s, i): GuardCall => ({ ...s.step, ok: ok ? worked[i]! : steps.length === 1 && s.hidden === undefined ? false : null, ...known }))
    this.remember(agent, calls)
    return calls
  }

  /** puts back calls seen before: by `after`, maybe in another process */
  remember(agent: string, calls: GuardCall[]): void {
    const history = this.histories.get(agent) ?? new GuardHistory()
    this.histories.set(agent, history)
    for (const c of calls) history.add(c)
  }

  /** walks a chain once: a step sees the calls before it, where an earlier part of the chain worked for certain only while `&&` joins them */
  private firing(steps: GuardStep[], agent: string): LiveGuard[] {
    const waiting = new Set(this.engines)
    const calls = [...(this.histories.get(agent)?.calls() ?? [])]
    let certainFrom = calls.length
    for (const [i, s] of steps.entries()) {
      if (i > 0 && s.before !== '&&') {
        for (let k = certainFrom; k < calls.length; k++) calls[k] = { ...calls[k]!, ok: null }
        certainFrom = calls.length
      }
      for (const e of waiting) {
        if (GuardEngine.applies(e.guard.rule, s.step) && e.engine.decide(s.step, GuardHistory.over(calls)) !== null) waiting.delete(e)
      }
      if (waiting.size === 0) break
      calls.push({ ...s.step, ok: s.hidden === undefined ? true : null })
    }
    return this.engines.filter((e) => !waiting.has(e)).map((e) => e.guard)
  }

  /** for a chain that ended well, whether each step worked for certain: only when `&&` joins everything after it */
  private static outcomes(steps: GuardStep[]): (true | null)[] {
    const out: (true | null)[] = steps.map((s) => (s.hidden === 'background' ? null : true))
    for (let k = steps.length - 2; k >= 0; k--) out[k] = out[k + 1] === true && steps[k + 1]!.before === '&&' ? true : null
    return out.map((o, k) => (steps[k]!.hidden === 'turned' ? null : o))
  }
}
