import type { Demo } from './demo-data'
import { DemoSession } from './demo-session'

const MINUTE = 60_000

/** Adds one made-up question that has nothing to do with the project, so the report can show what is left out as off topic. It is no work, so no score moves. */
export class DemoOffTopic {
  /** asked at the end of the first session, before the next one starts */
  static add(demo: Demo): Demo {
    const id = demo.events[0]!.session_id
    const at = demo.events.findLastIndex((e) => e.session_id === id)
    const last = demo.events[at]!
    const chat = new DemoSession(`${id}-chat`, 'run-1', last.ts + 10 * MINUTE, last.actor.model)
    chat.prompt('what should I cook tonight with rice, eggs and spinach', 'new_request')
    chat.answer('Fried rice: spinach first, then the rice, eggs last.', 2_600)
    const task_id = `t${new Set(demo.events.filter((e) => e.session_id === id).map((e) => e.task_id)).size + 1}`
    const events = chat.events.map((e) => ({ ...e, session_id: id, task_id, run_id: last.run_id }))
    return { ...demo, events: [...demo.events.slice(0, at + 1), ...events, ...demo.events.slice(at + 1)] }
  }
}
