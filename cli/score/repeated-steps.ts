const SEP = '\u001f'

/** how the note begins that says some repeats cannot be seen */
export const UNSEEN_REPEATS = 'Reliability can be too high:'

/**
 * The one rule for a repeated step: the same call as the previous tool call of its task, and not failed.
 * Feed calls task by task, in time order. An empty key is a call that cannot be compared: it is never a repeat.
 */
export class RepeatedSteps {
  private task = ''
  private last = ''

  /**
   * The key of a call by the hash of its arguments. Empty when the log has no hash (older logs), and for a tool of an MCP server:
   * the same click can do something else each time, and the log cannot say.
   */
  static key(tool: string, hash: string | undefined): string {
    return hash === undefined || hash === '' || RepeatedSteps.never(tool) ? '' : [tool, hash].join(SEP)
  }

  /** true when the call could have been compared, had the log kept its hash */
  static unseen(tool: string, hash: string): boolean {
    return hash === '' && !RepeatedSteps.never(tool)
  }

  private static never(tool: string): boolean {
    return tool.startsWith('mcp__')
  }

  /** the look of a call when there is no hash; two calls that look the same are often different. `files`: sorted and joined with U+001F */
  static signature(tool: string, head: string, sub: string, files: string): string {
    return [tool, head, sub, files].join(SEP)
  }

  next(task: string, key: string, failed: boolean): boolean {
    const repeated = key !== '' && task === this.task && key === this.last && !failed
    this.task = task
    this.last = key
    return repeated
  }
}
