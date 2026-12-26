const SEP = '\u001f'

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
    return hash === undefined || hash === '' || tool.startsWith('mcp__') ? '' : [tool, hash].join(SEP)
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
