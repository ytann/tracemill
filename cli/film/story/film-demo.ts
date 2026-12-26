import { DemoHistory } from '../../demo/demo-history'
import type { Demo } from '../../demo/demo-data'
import type { ProcessEvent, PromptTag } from '../../../hooks/process/event'

const MIN = 60_000
/** what the made-up session does before and after each detour */
const CALM = 18
interface MadeUp { day: number; request: string; wrong: number; correction: string; repair: number }

const DETOURS: MadeUp[] = [
  { day: 1, request: 'build the checkout page', wrong: 30, correction: 'no, the checkout is one page, not three', repair: 11 },
  { day: 3, request: 'add the discount line to the cart', wrong: 12, correction: 'that\'s not where the discount goes', repair: 5 },
  { day: 6, request: 'move the order list to the new layout', wrong: 16, correction: 'no, the newest order goes on top', repair: 8 },
  { day: 8, request: 'shorten the receipt mail', wrong: 4, correction: 'you didn\'t keep the order number', repair: 2 },
]

/** The demo project with four longer detours, so the demo film shows what a film is for. All of it is made up. */
export class FilmDemo {
  static build(): Demo {
    const demo = DemoHistory.build()
    const first = demo.events.reduce((t, e) => Math.min(t, e.ts), Infinity)
    return { ...demo, events: [...demo.events, ...DETOURS.flatMap((d, k) => FilmDemo.session(demo, d, k, first))].sort((a, b) => a.ts - b.ts) }
  }

  private static session(demo: Demo, d: MadeUp, k: number, first: number): ProcessEvent[] {
    const out: ProcessEvent[] = []
    let now = first + d.day * 24 * 60 * MIN + 5 * 60 * MIN
    let context = 60_000 + 25_000 * k
    const add = (over: Partial<ProcessEvent>): void => {
      out.push({
        ...demo.events[0]!, id: `film-${k}:${out.length}`, ts: now, session_id: `film-${k}`, run_id: `film-${k}`, task_id: 'T-1', event_type: 'tool_call', raw_tool: '', command_head: '', command_sub: '',
        file_paths: [], actor: { kind: 'main', model: 'model-large' }, intent: '', outcome: { status: 'ok' }, tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 }, ...over,
      })
    }
    const ask = (intent: string, prompt_tag: PromptTag): void => add({ event_type: 'user_prompt', intent, prompt_tag })
    const work = (minutes: number): void => {
      for (let i = 0; i < minutes; i++) {
        now += MIN
        const grown = 1500 + ((i * 7) % 5) * 700
        add({ raw_tool: i % 3 === 0 ? 'Edit' : 'Read', file_paths: ['src/checkout/page.tsx'], tokens: { input: 12, output: 420, cache_read: context, cache_write: grown } })
        context += grown
      }
    }
    ask('read the project notes first', 'new_request')
    work(CALM)
    ask(d.request, 'new_request')
    const half = Math.ceil(d.wrong * 0.6)
    work(half)
    if (k === 0) {
      add({ event_type: 'context_loss', context_loss_kind: 'compaction' })
      context = 45_000
    }
    work(d.wrong - half)
    now += 2 * MIN
    ask(d.correction, 'correction')
    work(d.repair)
    ask('now check the texts on it', 'new_request')
    work(CALM)
    return out
  }
}
