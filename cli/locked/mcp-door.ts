import { ListView } from './list-view'
import type { LockedList } from './locked-list'

/** handshake versions, newest first; checked against modelcontextprotocol.io. 2026-07-28 has no handshake and is not served */
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

const text = (description: string): object => ({ type: 'string', description })
const input = (properties: Record<string, object> = {}): object => ({ type: 'object', properties, required: Object.keys(properties) })

/** there is no tool to approve, to assume or to change a check: those are for the user */
const TOOLS = [
  { name: 'list_next', description: 'Take the next item of the locked list.', inputSchema: input() },
  { name: 'list_submit', description: 'Run the check of an item you took.', inputSchema: input({ item: text('item id') }) },
  { name: 'list_status', description: 'The state of every item, and whether the list is complete.', inputSchema: input() },
  { name: 'list_add', description: 'Propose a new item. It is not run until the user approves it.', inputSchema: input({ item: { type: 'object', description: 'id, title, check, checkFiles, files, needs' } }) },
  { name: 'list_block', description: 'Say that an item cannot be done, and why.', inputSchema: input({ item: text('item id'), reason: text('why') }) },
  { name: 'list_finish', description: 'Run all checks on the current version of the project.', inputSchema: input() },
]

interface Request { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: { protocolVersion?: unknown; name?: unknown; arguments?: Record<string, unknown> } }

/** the list's calls over MCP on stdio: one JSON-RPC message a line */
export class McpDoor {
  constructor(private readonly list: LockedList, private readonly by = 'mcp') {}

  async serve(chunks: AsyncIterable<string | Uint8Array>, write: (line: string) => void): Promise<void> {
    const decoder = new TextDecoder()
    let rest = ''
    const answer = async (line: string): Promise<void> => {
      if (line.trim() === '') return
      const out = await this.handle(line)
      if (out !== null) write(`${out}\n`)
    }
    for await (const chunk of chunks) {
      const lines = (rest + (typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }))).split('\n')
      rest = lines.pop()!
      for (const line of lines) await answer(line)
    }
    await answer(rest)
  }

  /** the reply to one message; null when none is due */
  async handle(line: string): Promise<string | null> {
    let m: Request
    try {
      m = JSON.parse(line) as Request
    } catch {
      return McpDoor.error(null, -32700, 'Parse error')
    }
    if (typeof m !== 'object' || m === null || Array.isArray(m) || typeof m.method !== 'string') return McpDoor.error(null, -32600, 'Invalid request')
    // a notification is never answered
    if (m.id === undefined) return null
    const reply = (result: object): string => JSON.stringify({ jsonrpc: '2.0', id: m.id, result })
    if (m.method === 'initialize') {
      const asked = m.params?.protocolVersion
      return reply({ protocolVersion: VERSIONS.find((v) => v === asked) ?? VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'tracemill-list', version: '1' } })
    }
    if (m.method === 'ping') return reply({})
    if (m.method === 'tools/list') return reply({ tools: TOOLS })
    if (m.method !== 'tools/call') return McpDoor.error(m.id, -32601, 'Method not found')
    const name = m.params?.name
    if (!TOOLS.some((t) => t.name === name)) return McpDoor.error(m.id, -32602, 'Unknown tool')
    const args = m.params?.arguments === undefined ? {} : m.params.arguments
    if (typeof args !== 'object' || args === null || Array.isArray(args)) return McpDoor.error(m.id, -32602, 'arguments must be an object')
    try {
      const answer = await this.call(name as string, args)
      return reply({ content: [{ type: 'text', text: ListView.json(answer) }], isError: (answer as { ok?: boolean }).ok === false })
    } catch (e) {
      return reply({ content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true })
    }
  }

  private call(name: string, args: Record<string, unknown>): Promise<object> {
    const word = (key: string): string => (typeof args[key] === 'string' ? (args[key] as string) : '')
    switch (name) {
      case 'list_next': return this.list.next(this.by)
      case 'list_submit': return this.list.submit(word('item'))
      case 'list_add': return this.list.add(args['item'])
      case 'list_block': return word('reason').trim() === '' ? Promise.resolve({ ok: false, why: 'Say why the item cannot be done.' }) : this.list.block(word('item'), word('reason'))
      case 'list_finish': return this.list.finish()
      default: return this.list.status()
    }
  }

  private static error(id: unknown, code: number, message: string): string {
    return JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })
  }
}
