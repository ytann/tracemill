import type { ActivityMapper } from '../../hooks/process/activity-map'
import type { ProcessEvent } from '../../hooks/process/event'

const EDITS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])
const LOOKUPS = new Set(['WebSearch', 'WebFetch', 'ToolSearch'])
const READS = new Set(['Read', 'Grep', 'Glob', 'LS'])
/** shell commands that only look; `cat` is not here, because it often writes a file */
const LOOKS = new Set(['ls', 'grep', 'rg', 'wc', 'head', 'tail', 'find', 'stat', 'file', 'diff', 'tree', 'du', 'git'])

/** questions, plans and notes to itself: they touch nothing in the project */
const TALKS = new Set(['AskUserQuestion', 'Skill', 'EnterPlanMode', 'ExitPlanMode', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet'])
/** these mostly show a file, but can write one from the text they are given; that text is then long */
const SHOWS = new Set(['cat', 'sed'])
const LONG_CALL = 400

/** What one step did, as far as the log can say. */
export class StepKind {
  constructor(private readonly mapper: ActivityMapper) {}

  static isCall(e: ProcessEvent): boolean {
    return e.event_type === 'tool_call' || e.event_type === 'agent_spawn'
  }

  /** a step that the model wrote: only these can carry its tokens */
  static isWork(e: ProcessEvent): boolean {
    return StepKind.isCall(e) || e.event_type === 'model_turn'
  }

  static isEdit(e: ProcessEvent): boolean {
    return e.event_type === 'tool_call' && EDITS.has(e.raw_tool) && e.outcome.status !== 'fail'
  }

  static isWholeWrite(e: ProcessEvent): boolean {
    return e.raw_tool === 'Write' && StepKind.isEdit(e)
  }

  /** `cat` counts: when the log cannot say whether it read or wrote, the read is assumed, which keeps the work */
  static isRead(e: ProcessEvent): boolean {
    return e.event_type === 'tool_call' && (READS.has(e.raw_tool) || (e.raw_tool === 'Bash' && (LOOKS.has(e.command_head) || e.command_head === 'cat')))
  }

  /** may have made something to turn down; a shell command that names no file is taken as a look around */
  static makes(e: ProcessEvent): boolean {
    if (e.event_type === 'agent_spawn') return true
    if (e.event_type !== 'tool_call' || READS.has(e.raw_tool) || LOOKUPS.has(e.raw_tool)) return false
    return e.raw_tool !== 'Bash' || (e.file_paths.length > 0 && !LOOKS.has(e.command_head))
  }

  /** looking something up leaves no trace in a project */
  static isLookup(e: ProcessEvent): boolean {
    return LOOKUPS.has(e.raw_tool)
  }

  /** talk about the work: a question, a plan, looking something up */
  static isTalk(e: ProcessEvent): boolean {
    return TALKS.has(e.raw_tool) || StepKind.isLookup(e)
  }

  static git(e: ProcessEvent, sub: string): boolean {
    return e.event_type === 'tool_call' && e.command_head === 'git' && e.command_sub === sub && e.outcome.status !== 'fail'
  }

  /**
   * 'pass' or 'fail' when the step ran tests and the log says how they went, else null. An "ok" without a count is not a pass:
   * the output of a test run is often cut by another command, which ends well whatever the tests did.
   */
  testResult(e: ProcessEvent): 'pass' | 'fail' | null {
    if (e.event_type !== 'tool_call') return null
    const passed = e.outcome.tests_passed ?? e.test_report?.passed ?? 0
    const failed = e.outcome.tests_failed ?? e.test_report?.failed ?? 0
    if (failed > 0) return 'fail'
    if (passed > 0) return e.outcome.status === 'fail' ? 'fail' : 'pass'
    return this.isTestRun(e) && e.outcome.status === 'fail' ? 'fail' : null
  }

  private isTestRun(e: ProcessEvent): boolean {
    return this.mapper.map(e).group === 'Run tests'
  }

  /** may have changed a file: an edit, an agent's start, or a shell command that names files and does more than look */
  changes(e: ProcessEvent): boolean {
    if (StepKind.isEdit(e) || e.event_type === 'agent_spawn') return true
    return e.raw_tool === 'Bash' && e.event_type === 'tool_call' && e.outcome.status !== 'fail' && e.file_paths.length > 0
      && !LOOKS.has(e.command_head) && this.testResult(e) === null && !this.isTestRun(e)
  }

  /** changed the files it names, as far as the log can say: `cat` and `sed` with a short text only showed them */
  mayWrite(e: ProcessEvent): boolean {
    if (e.event_type !== 'tool_call') return false
    if (e.raw_tool === 'Bash' && SHOWS.has(e.command_head)) return e.file_paths.length > 0 && e.outcome.status !== 'fail' && e.tokens.output >= LONG_CALL
    return this.changes(e)
  }

  /** only looks, checks or talks, as one does when the work is done */
  closes(e: ProcessEvent): boolean {
    if (!StepKind.isCall(e) || StepKind.isTalk(e)) return true
    return e.event_type === 'tool_call' && !this.mayWrite(e) && (StepKind.isRead(e) || this.testResult(e) !== null || this.isTestRun(e))
  }

  /** the call itself failed; a test run or a type check that found a problem did its job */
  failed(e: ProcessEvent): boolean {
    return StepKind.isCall(e) && e.outcome.status === 'fail' && this.testResult(e) === null && e.error_kind !== 'tests_failed' && e.error_kind !== 'type_error'
  }
}
