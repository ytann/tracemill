import type { LabUsage, UsageReader } from './usage-reader'

type Obj = Record<string, unknown>

/** reads the JSON lines an agent prints. A final `result` line with a usage wins; else the usage of each assistant message is summed, one line per message. Other lines are skipped */
export class JsonLinesUsageReader implements UsageReader {
  read(stdout: string, cut = false): LabUsage {
    const perMessage = new Map<string, number | null>()
    const names = new Map<string, string>()
    const mistakes: string[] = []
    let total: number | null = null
    let unnamed = 0
    for (const line of stdout.split('\n')) {
      const obj = JsonLinesUsageReader.parse(line)
      if (obj === null) continue
      if (obj.type === 'result' && JsonLinesUsageReader.isObj(obj.usage)) total = JsonLinesUsageReader.sum(obj.usage) ?? total
      // agy: one object (--output-format json), or a `result` event (stream-json)
      const ended = obj.event === 'result' && JsonLinesUsageReader.isObj(obj.result) ? obj.result : typeof obj.conversation_id === 'string' ? obj : null
      if (ended !== null && JsonLinesUsageReader.isObj(ended.usage)) total = JsonLinesUsageReader.sum(ended.usage) ?? total
      const step = obj.event === 'step_update' && JsonLinesUsageReader.isObj(obj.step_update) ? obj.step_update : null
      if (step !== null) {
        if (step.step_type === 'agent_response' && JsonLinesUsageReader.isObj(step.usage)) perMessage.set(`step ${String(step.step_index)}`, JsonLinesUsageReader.sum(step.usage))
        if (step.step_type === 'tool' && step.state === 'ERROR') mistakes.push(`failed|${JsonLinesUsageReader.toolName(step)}`)
      }
      const message = JsonLinesUsageReader.isObj(obj.message) ? obj.message : null
      const holder = message ?? (obj.type === 'message_end' || obj.type === 'assistant' ? obj : null)
      if (holder !== null && JsonLinesUsageReader.isObj(holder.usage)) {
        const sum = JsonLinesUsageReader.sum(holder.usage)
        const id = typeof holder.id === 'string' ? holder.id : `#${unnamed++}`
        // a message can come in several lines, and its count only grows
        perMessage.set(id, sum === null ? perMessage.get(id) ?? null : Math.max(perMessage.get(id) ?? 0, sum))
      }
      const blocks = Array.isArray(message?.content) ? message.content.filter(JsonLinesUsageReader.isObj) : []
      for (const b of blocks) {
        if (b.type === 'tool_use' && typeof b.id === 'string' && typeof b.name === 'string') names.set(b.id, b.name)
        if (b.type === 'tool_result' && b.is_error === true) mistakes.push(`failed|${names.get(String(b.tool_use_id)) ?? 'unknown'}`)
      }
      const failed = [obj, message].find((x): x is Obj => x !== null && x.type !== 'result' && (x.isError === true || x.is_error === true))
      if (failed !== undefined) mistakes.push(`failed|${JsonLinesUsageReader.toolName(failed)}`)
    }
    const summed = perMessage.size === 0 || cut ? null : [...perMessage.values()].reduce((a, b) => (a === null || b === null ? null : a + b), 0)
    return { tokens: total ?? summed, modelSteps: perMessage.size, codeSteps: 0, mistakes }
  }

  /** everything read and written, cached or not, so a warm cache does not make a harness look cheaper */
  private static sum(usage: Obj): number | null {
    const pairs = [['input', 'input_tokens'], ['output', 'output_tokens'], ['cacheWrite', 'cache_creation_input_tokens'], ['cacheRead', 'cache_read_input_tokens'], ['cacheRead', 'cache_read_tokens']] as const
    // a usage without the two counts everyone names is a shape we do not know
    if (!pairs.slice(0, 2).every(([short, long]) => typeof (usage[short] ?? usage[long]) === 'number')) return null
    return pairs.reduce((sum, [short, long]) => sum + JsonLinesUsageReader.count(usage, short, long), 0)
  }

  private static parse(line: string): Obj | null {
    try {
      const value: unknown = JSON.parse(line)
      return JsonLinesUsageReader.isObj(value) ? value : null
    } catch {
      return null
    }
  }

  private static count(usage: Obj, short: string, long: string): number {
    const v = usage[short] ?? usage[long]
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
  }

  private static toolName(r: Obj): string {
    for (const key of ['toolName', 'tool_name', 'name']) {
      const v = r[key]
      if (typeof v === 'string' && v !== '') return v
    }
    return 'unknown'
  }

  private static isObj(value: unknown): value is Obj {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
  }
}
