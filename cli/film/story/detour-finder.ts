import { MachineText } from '../../../hooks/process/analysis/machine-text'
import type { ProcessEvent, Tokens } from '../../../hooks/process/event'
import { CorrectionCheck } from './correction-check'
import type { Detour, DetourPart } from './detour'
import { WorkClock } from './work-clock'

/** fewer steps than this between a request and a correction is talk, not work, unless a file was written */
const MIN_STEPS = 3
const WRITES = new Set(['Write', 'Edit', 'NotebookEdit'])
/** calls of the main line shown on each side of the detour */
const PAD = 40
/** a context this much smaller than the call before it was cut */
const CUT = 0.7

/** Finds the detours of a log: from the request that was being worked on, past the correction, until work is back on plan. */
export class DetourFinder {
  /** oldest first */
  static find(events: ProcessEvent[]): Detour[] {
    const sessions = new Map<string, ProcessEvent[]>()
    for (const e of [...events].sort((a, b) => a.ts - b.ts)) {
      const list = sessions.get(e.session_id)
      if (list) list.push(e)
      else sessions.set(e.session_id, [e])
    }
    return [...sessions.values()].flatMap((list) => DetourFinder.inSession(list)).sort((a, b) => a.start - b.start)
  }

  private static inSession(list: ProcessEvent[]): Detour[] {
    const out: Detour[] = []
    const asked = list.flatMap((e, i) => (e.event_type === 'user_prompt' && !MachineText.is(e.intent) ? [i] : []))
    let free = 0 // no step is counted in two detours
    for (const corrected of asked) {
      if (corrected < free || !CorrectionCheck.is(list[corrected]!)) continue
      const start = DetourFinder.request(list, asked, corrected, free)
      if (start === null) continue
      const after = DetourFinder.after(list, asked, corrected)
      out.push(DetourFinder.detour(list, start, corrected, after))
      free = after
    }
    return out
  }

  /** where work is back on plan: at the next prompt that is no correction, or after the last event of the task */
  private static after(list: ProcessEvent[], asked: number[], corrected: number): number {
    const next = asked.find((i) => i > corrected && !CorrectionCheck.is(list[i]!))
    if (next !== undefined) return next
    const last = asked.at(-1)!
    const other = list.findIndex((e, i) => i > last && e.task_id !== list[last]!.task_id)
    return other === -1 ? list.length : other
  }

  /** the last prompt before `end` that work followed; a question answered in between is passed over */
  private static request(list: ProcessEvent[], asked: number[], end: number, free: number): number | null {
    for (const i of asked.filter((x) => x < end && x >= free).reverse()) {
      const steps = list.slice(i, end).filter((e) => e.event_type === 'tool_call')
      if (steps.length >= MIN_STEPS || steps.some((e) => WRITES.has(e.raw_tool))) return i
    }
    return null
  }

  private static detour(list: ProcessEvent[], start: number, corrected: number, after: number): Detour {
    const [first, words, last] = [list[start]!, list[corrected]!, list[after - 1]!]
    return {
      sessionId: first.session_id, start: first.ts, correctedAt: words.ts, end: last.ts, startId: first.id, correctionId: words.id, endId: last.id,
      wrong: DetourFinder.part(list.slice(start, corrected + 1)),
      repair: DetourFinder.part(list.slice(corrected, after)),
      words: words.intent,
      ...DetourFinder.line(list, start, after - 1),
    }
  }

  private static part(events: ProcessEvent[]): DetourPart {
    return { activeMs: WorkClock.active(events), tokens: DetourFinder.sum(events) }
  }

  private static line(list: ProcessEvent[], start: number, end: number): Pick<Detour, 'context' | 'from' | 'to' | 'drop'> {
    const calls = list.flatMap((e, i) => {
      const size = e.tokens.input + e.tokens.cache_read + e.tokens.cache_write
      return e.actor.kind === 'main' && size > 0 ? [{ i, size }] : []
    })
    const a = calls.findIndex((c) => c.i >= start)
    const past = calls.findIndex((c) => c.i > end)
    const b = (past === -1 ? calls.length : past) - 1
    if (a === -1 || b - a < 1) return { context: [], from: 0.3, to: 0.7, drop: null }
    const lo = Math.max(0, a - PAD)
    const shown = calls.slice(lo, b + PAD + 1)
    const n = shown.length - 1
    const lost = shown.findIndex((c, k) => k + lo > a && k + lo <= b && c.size < shown[k - 1]!.size * CUT
      && list.slice(shown[k - 1]!.i, c.i + 1).some((e) => e.event_type === 'context_loss'))
    return { context: shown.map((c) => c.size), from: (a - lo) / n, to: (b - lo) / n, drop: lost === -1 ? null : lost }
  }

  private static sum(events: ProcessEvent[]): Tokens {
    const out: Tokens = { input: 0, output: 0, cache_read: 0, cache_write: 0 }
    for (const e of events) {
      out.input += e.tokens.input
      out.output += e.tokens.output
      out.cache_read += e.tokens.cache_read
      out.cache_write += e.tokens.cache_write
    }
    return out
  }
}
