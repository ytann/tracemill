import type { ProcessEvent } from '../../hooks/process/event'

/** how much of a message goes to its call: the text of a file is long, a command is short */
const SHARE: Record<string, number> = { Write: 1_000, Edit: 600, Bash: 80, Read: 60, WebSearch: 70, Agent: 180 }
/** what a message keeps for the words around its calls */
const KEPT = 150

/** Logs the made-up output where the recorder logs it: mostly on the calls. Every task keeps its total. */
export class DemoTokens {
  static spread(events: ProcessEvent[]): ProcessEvent[] {
    const out = events.map((e) => ({ ...e, tokens: { ...e.tokens } }))
    const payers = new Map<string, ProcessEvent>()
    const waiting = new Map<string, ProcessEvent[]>()
    const pay = (from: ProcessEvent, call: ProcessEvent): void => {
      const moved = Math.min(SHARE[call.raw_tool] ?? 0, Math.max(0, from.tokens.output - KEPT))
      from.tokens.output -= moved
      call.tokens.output += moved
    }
    for (const e of out) {
      const lane = `${e.session_id}/${e.task_id}/${e.actor.agent_id ?? ''}`
      if (e.event_type === 'model_turn') {
        payers.set(lane, e)
        // calls before the first message of a task are paid by that message
        for (const call of waiting.get(lane) ?? []) pay(e, call)
        waiting.delete(lane)
      } else if (e.event_type === 'tool_call' || e.event_type === 'agent_spawn') {
        const from = payers.get(lane)
        if (from !== undefined) pay(from, e)
        else waiting.set(lane, [...(waiting.get(lane) ?? []), e])
      }
    }
    return out
  }
}
