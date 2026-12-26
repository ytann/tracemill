import type { ErrorKind } from '../../../hooks/process/error-kind'
import type { MistakePattern } from '../../mining/mistake-miner'

/** a longer name is drawn too small to read */
const MAX = 24
const DOING: Record<string, string> = { Read: 'Reading', Write: 'Writing', Edit: 'Editing', MultiEdit: 'Editing', NotebookEdit: 'Editing', Grep: 'Searching', Glob: 'Searching', WebFetch: 'Opening a web page', WebSearch: 'Web search' }
/** what the tool did, after its name */
const VERBS: Partial<Record<ErrorKind, string>> = { timeout: 'took too long', cancelled: 'was stopped by you', blocked: 'was blocked' }
/** what went wrong, after a colon */
const REASONS: Partial<Record<ErrorKind, string>> = {
  file_not_read: 'file not read first', text_not_found: 'text not found', text_not_unique: 'text found twice', file_changed: 'file had changed', not_found: 'file not found',
  module_not_found: 'module missing', command_not_found: 'not installed', too_large: 'file too large', permission: 'no permission', network: 'no connection', syntax: 'syntax error',
  bad_input: 'wrong options', conflict: 'merge conflict',
}
/** the check did its job, whichever command ran it */
const CHECKS: Partial<Record<ErrorKind, string>> = { tests_failed: 'Tests failed', type_error: 'Type errors' }
const ENDS: Record<MistakePattern['kind'], string> = { failed: 'failed', blocked: 'was blocked', denied: 'was denied', tool_error: 'hit an error' }

/** Short names for mistakes that someone who does not know the tools can read: "Browser took too long", not "browser: batch_call: it took…". */
export class MistakeNames {
  static of(m: Pick<MistakePattern, 'signature' | 'kind'>): string {
    const [, tool = '', head = '', sub = '', ext = '', error = ''] = m.signature.split('|')
    const kind = error as ErrorKind
    const check = CHECKS[kind]
    if (check !== undefined) return check
    const who = MistakeNames.who(tool, head, sub, ext)
    const reason = REASONS[kind]
    const names = reason === undefined
      ? [...(head !== '' && sub === '' ? [`${head} command`] : []), who, MistakeNames.who(tool, head, '', '')].map((w) => `${w} ${VERBS[kind] ?? ENDS[m.kind]}`)
      : [`${who}: ${reason}`, `${MistakeNames.who(tool, head, '', '')}: ${reason}`, reason]
    const name = names.find((n) => Array.from(n).length <= MAX) ?? names.at(-1)!
    // the name of a command is written as it is typed
    return head !== '' && name.startsWith(head) ? name : `${name[0]!.toUpperCase()}${name.slice(1)}`
  }

  private static who(tool: string, head: string, sub: string, ext: string): string {
    if (head !== '') return sub === '' ? head : `${head} ${sub}`
    const server = /^mcp__(.+?)__/.exec(tool)
    if (server) return server[1]!.replace(/^(claude_ai|plugin)_/, '').replace(/[_-]+/g, ' ')
    const doing = DOING[tool]
    if (doing !== undefined) return ext === '' ? doing : `${doing} .${ext}`
    return tool === '' ? 'A step' : tool
  }
}
