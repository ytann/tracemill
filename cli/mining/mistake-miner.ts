import { ErrorKinds } from '../../hooks/process/error-kind'
import { FailureEcho } from '../../hooks/process/failure-echo'
import type { FrictionKind, ProcessEvent } from '../../hooks/process/event'
import type { Trace } from '../../hooks/process/analysis/trace-builder'
import { JudgeText } from '../judge/judge-text'
import { StepSignature } from './step-signature'

export type MistakeKind = 'failed' | 'blocked' | 'denied' | 'tool_error'

export interface MistakePattern {
  signature: string           // kind + '|' + StepSignature, plus '|' + error kind when it is known
  kind: MistakeKind
  label: string               // plain words, for example 'Edit on .ts files failed'
  occurrences: number; tasksHit: number; sessionsHit: number
  firstSeen: number; lastSeen: number
  /** tokens (input + output, no cache) from the mistake up to and including the next success of the same signature in that task; only the mistake itself when it never worked again there */
  tokensSpent: number
  evidence: string[]          // event ids, at most 20
  tasks: string[]             // trace ids, at most 20
}

const LIST_MAX = 20
const KINDS: Record<string, MistakeKind> = { permission_denial: 'denied', hook_block: 'blocked', tool_error: 'tool_error' }
const VERBS: Record<MistakeKind, string> = { failed: 'failed', blocked: 'was blocked', denied: 'was denied', tool_error: 'hit a tool error' }

interface Hit { index: number; end: number; key: string }
interface Acc { kind: MistakeKind; sig: string; errorKind: string; occurrences: number; tasksHit: number; sessions: Set<string>; firstSeen: number; lastSeen: number; tokensSpent: number; evidence: { ts: number; id: string }[]; tasks: string[] }

export class MistakeMiner {
  /** patterns seen in at least `minTasks` tasks, most tasks first */
  static mine(traces: Trace[], minTasks = 2): MistakePattern[] {
    const acc = new Map<string, Acc>()
    for (const t of traces) MistakeMiner.addTask(acc, t)
    return [...acc]
      .filter(([, a]) => a.tasksHit >= minTasks)
      .map(([signature, a]) => ({
        signature,
        kind: a.kind,
        label: MistakeMiner.label(a.sig, a.kind, a.errorKind),
        occurrences: a.occurrences,
        tasksHit: a.tasksHit,
        sessionsHit: a.sessions.size,
        firstSeen: a.firstSeen,
        lastSeen: a.lastSeen,
        tokensSpent: a.tokensSpent,
        evidence: [...a.evidence].sort((x, y) => x.ts - y.ts || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)).slice(0, LIST_MAX).map((x) => x.id),
        tasks: a.tasks.slice(0, LIST_MAX),
      }))
      .sort((x, y) => y.tasksHit - x.tasksHit || y.tokensSpent - x.tokensSpent || (x.signature < y.signature ? -1 : x.signature > y.signature ? 1 : 0))
  }

  /** every step behind each pattern, by signature: `mine` names at most 20 */
  static steps(traces: Trace[]): Map<string, string[]> {
    const out = new Map<string, string[]>()
    for (const t of traces) {
      const events = MistakeMiner.joined([...t.events].sort((a, b) => a.ts - b.ts))
      for (const h of MistakeMiner.hits(events)) {
        const list = out.get(h.key)
        if (list) list.push(events[h.index]!.id)
        else out.set(h.key, [events[h.index]!.id])
      }
    }
    return out
  }

  private static addTask(acc: Map<string, Acc>, t: Trace): void {
    const events = MistakeMiner.joined([...t.events].sort((a, b) => a.ts - b.ts))
    const prefix = [0]
    for (const e of events) prefix.push(prefix[prefix.length - 1] + Math.max(0, e.tokens.input) + Math.max(0, e.tokens.output))
    const hits = MistakeMiner.hits(events)
    const byKey = new Map<string, Hit[]>()
    for (const h of hits) {
      const list = byKey.get(h.key)
      if (list) list.push(h)
      else byKey.set(h.key, [h])
    }
    for (const [key, list] of byKey) {
      const a = acc.get(key) ?? MistakeMiner.fresh(key)
      acc.set(key, a)
      a.tasksHit += 1
      a.tasks.push(t.id)
      list.sort((x, y) => x.index - y.index)
      for (const h of list) {
        const e = events[h.index]
        a.occurrences += 1
        a.sessions.add(e.session_id)
        a.firstSeen = Math.min(a.firstSeen, e.ts)
        a.lastSeen = Math.max(a.lastSeen, e.ts)
        a.evidence.push({ ts: e.ts, id: e.id })
      }
      a.tokensSpent += MistakeMiner.unionTokens(list, prefix)
    }
  }

  /** the recorder writes a friction line next to a failed call, with the call's id and no tool name: put its kind on the call */
  private static joined(events: ProcessEvent[]): ProcessEvent[] {
    const calls = new Set(events.filter((e) => e.event_type === 'tool_call').map((e) => e.id))
    const kinds = new Map<string, FrictionKind>()
    const own = events.filter((e) => {
      const call = e.id.slice(0, e.id.lastIndexOf(':'))
      if (e.event_type !== 'friction' || e.friction_kind === undefined || !calls.has(call)) return true
      // a plain tool error says no more than that the call failed
      if (e.friction_kind === 'permission_denial' || e.friction_kind === 'hook_block') kinds.set(call, e.friction_kind)
      return false
    })
    return own.map((e) => (e.event_type === 'tool_call' && kinds.has(e.id) ? { ...e, friction_kind: kinds.get(e.id) } : e))
  }

  /** each mistake with the index of its last event: the next success of its signature, or the mistake itself */
  private static hits(events: ProcessEvent[]): Hit[] {
    const out: Hit[] = []
    const nextSuccess = new Map<string, number>()
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]
      const sig = StepSignature.of(e)
      const kind = MistakeMiner.kindOf(e)
      if (kind !== null) out.push({ index: i, end: nextSuccess.get(sig) ?? i, key: `${kind}|${sig}${ErrorKinds.known(e.error_kind) ? `|${e.error_kind}` : ''}` })
      if (MistakeMiner.succeeded(e)) nextSuccess.set(sig, i)
    }
    return out
  }

  /** tokens of the events covered by these spans, each event once */
  private static unionTokens(sorted: Hit[], prefix: number[]): number {
    let total = 0
    let start = -1
    let end = -1
    for (const h of sorted) {
      if (start === -1 || h.index > end) {
        if (start !== -1) total += prefix[end + 1] - prefix[start]
        start = h.index
        end = h.end
      } else end = Math.max(end, h.end)
    }
    if (start !== -1) total += prefix[end + 1] - prefix[start]
    return total
  }

  private static kindOf(e: ProcessEvent): MistakeKind | null {
    // the user chose to stop it: not a mistake
    if (e.error_kind === 'cancelled') return null
    if (e.friction_kind !== undefined && KINDS[e.friction_kind] !== undefined) return KINDS[e.friction_kind]
    return e.outcome.status === 'fail' ? 'failed' : null
  }

  private static succeeded(e: ProcessEvent): boolean {
    return e.event_type === 'tool_call' && e.outcome.status === 'ok' && e.friction_kind === undefined
  }

  private static fresh(key: string): Acc {
    const [kind = '', tool = '', head = '', sub = '', ext = '', errorKind = ''] = key.split('|')
    return {
      kind: kind as MistakeKind,
      sig: [tool, head, sub, ext].join('|'),
      errorKind,
      occurrences: 0, tasksHit: 0, sessions: new Set(), firstSeen: Infinity, lastSeen: -Infinity, tokensSpent: 0, evidence: [], tasks: [],
    }
  }

  private static label(sig: string, kind: MistakeKind, errorKind: string): string {
    const [tool = '', head = '', sub = '', ext = ''] = sig.split('|')
    const step = head !== '' ? `${tool} ${head}${sub === '' ? '' : ` ${sub}`}` : ext !== '' ? `${tool} on .${ext} files` : StepSignature.tool(tool)
    return JudgeText.clean(`${step === '' ? 'Step' : step}${MistakeMiner.ending(kind, errorKind)}`)
  }

  /** a denied or blocked call keeps its words unless the error kind says more */
  private static ending(kind: MistakeKind, errorKind: string): string {
    const friction = kind === 'denied' || kind === 'blocked'
    if (!ErrorKinds.known(errorKind) || (friction && ['permission', 'blocked'].includes(errorKind))) return ` ${VERBS[kind]}`
    return `: ${FailureEcho.reason(errorKind)}`
  }
}
