import { LiveGuards } from '../../hooks/process/guard/live-guards'

const TOOLS: ReadonlyMap<string, string> = new Map([['read_file', 'Read'], ['write_file', 'Write'], ['edit_file', 'Edit'], ['run_command', 'Bash']])
const EXIT = /^Command exited with code (\d+)/
/** agy's words for a call that a rule or a person stopped */
const STOPPED = /^(?:tool call denied|permission check failed)/i

/** one call from a hook payload, under the tool names and fields the rules use */
export class AgyCall {
  private constructor(readonly id: string, readonly tool: string, readonly input: Record<string, unknown>) {}

  static of(raw: unknown): AgyCall | null {
    if (typeof raw !== 'object' || raw === null) return null
    const { id, name, args } = raw as { id?: unknown; name?: unknown; args?: unknown }
    if (typeof name !== 'string' || name === '') return null
    const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>
    const tool = name === 'call_mcp_tool' ? `mcp__${String(a.ServerName)}__${String(a.ToolName)}` : TOOLS.get(name) ?? name
    const input = tool === 'Bash' ? { command: a.CommandLine } : { file_path: a.Path }
    return new AgyCall(typeof id === 'string' ? id : '', tool, input)
  }

  /** how a PostToolUse payload says the call went; null when it did not run or agy does not say */
  outcome(error: unknown, result: unknown): boolean | null {
    if (typeof error === 'string' && error !== '') return STOPPED.test(error) || LiveGuards.declined(error) ? null : false
    if (this.tool !== 'Bash') return true
    // a command that failed has no error: only this first line says so. One still running has neither
    const code = typeof result === 'string' ? EXIT.exec(result)?.[1] : undefined
    return code === undefined ? null : code === '0'
  }
}
