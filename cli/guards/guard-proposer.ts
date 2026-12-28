import { TraceBuilder, type Trace } from '../../hooks/process/analysis/trace-builder'
import type { GuardCall } from '../../hooks/process/guard/guard-history'
import type { GuardRule } from '../../hooks/process/guard/guard-rule'
import type { MistakePattern } from '../mining/mistake-miner'
import { StepSignature } from '../mining/step-signature'
import { GuardCalls } from './guard-calls'
import { GuardReplay } from './guard-replay'
import { MissingCommandTemplate } from './missing-command-template'
import { OftenRefusedTemplate } from './often-refused-template'
import { RereadTemplate } from './reread-template'

const EDIT_TOOLS = ['Edit', 'MultiEdit', 'Write']
const READ_TOOLS = ['Read', 'Write', 'Edit']
export const COMMIT_MIN = 5
const REPEAT_ROWS = 3
const REPEAT_TIMES = 2
export const TEST_COMMANDS = ['bun test', 'npm test', 'pytest', 'vitest', 'jest', 'cargo test', 'go test']
const LIST_MAX = 20

/** guard rules from the mistakes and the repeated calls, from fixed templates; no model */
export class GuardProposer {
  static propose(mistakes: MistakePattern[], traces: Trace[]): GuardRule[] {
    const present = [GuardProposer.readBeforeEdit(mistakes), GuardProposer.stopRepeating(traces), GuardProposer.testBeforeCommit(traces)]
      .filter((r): r is GuardRule => r !== null)
    const sessions = TraceBuilder.build(traces.flatMap((t) => t.events), 'session')
    const added = [MissingCommandTemplate.propose(traces), RereadTemplate.propose(traces), ...OftenRefusedTemplate.propose(traces)]
      .filter((r): r is GuardRule => r !== null && GuardProposer.supported(r, sessions))
    return [...present, ...added]
  }

  /** by session, as the numbers are shown and as a live session remembers */
  private static supported(rule: GuardRule, sessions: Trace[]): boolean {
    const replay = GuardReplay.run(rule, sessions)
    return replay.caught > replay.falseAlarms
  }

  /** the commits seen, when tests are run but the commits are too few to offer the commit guard; null otherwise */
  static tooFewCommits(traces: Trace[]): number | null {
    const calls = GuardProposer.calls(traces)
    const commits = GuardProposer.commits(calls)
    return commits < COMMIT_MIN && GuardProposer.passedTests(calls).length > 0 ? commits : null
  }

  /** true when no test run is known to have passed, so there is nothing the commit guard could wait for */
  static noPassedTest(traces: Trace[]): boolean {
    return GuardProposer.passedTests(GuardProposer.calls(traces)).length === 0
  }

  private static readBeforeEdit(mistakes: MistakePattern[]): GuardRule | null {
    // a failure whose reason is known and is another one (text not found, a full disk) would not be helped by reading first
    const from = mistakes.filter((m) => {
      const [, tool = '', , , , errorKind = ''] = m.signature.split('|')
      return EDIT_TOOLS.includes(tool) && ['', 'file_not_read'].includes(errorKind)
    })
    if (from.length === 0) return null
    return {
      v: 1,
      id: 'read-before-edit',
      title: 'Read a file before editing it',
      on: { tools: ['Edit', 'MultiEdit'] },
      condition: { kind: 'needs', before: { tools: READ_TOOLS }, sameFile: true, since: 'session' },
      action: 'deny',
      message: 'Read this file first: an edit of a file that was not read usually fails.',
      fromMistakes: from.slice(0, LIST_MAX).map((m) => m.signature),
    }
  }

  private static stopRepeating(traces: Trace[]): GuardRule | null {
    const tools = new Set<string>()
    const sigs = new Set<string>()
    for (const t of traces) {
      const calls = GuardCalls.of(t.events).filter((c) => !c.refused)
      let i = 0
      while (i < calls.length) {
        let j = i + 1
        while (j < calls.length && GuardProposer.repeats(calls[i].call, calls[j].call)) j++
        if (j - i >= REPEAT_ROWS) {
          for (let k = i; k < j; k++) {
            tools.add(calls[k].call.tool)
            sigs.add(`failed|${StepSignature.of(calls[k].event)}`)
          }
        }
        i = j
      }
    }
    if (tools.size === 0) return null
    return {
      v: 1,
      id: 'stop-repeating',
      title: 'Warn when a step keeps failing',
      on: { tools: [...tools].sort() },
      condition: { kind: 'repeat', times: REPEAT_TIMES },
      action: 'hint',
      message: 'This kind of step just failed twice in a row. Read the error and change something before you run it again.',
      fromMistakes: [...sigs].sort().slice(0, LIST_MAX),
    }
  }

  private static testBeforeCommit(traces: Trace[]): GuardRule | null {
    const calls = GuardProposer.calls(traces)
    if (GuardProposer.commits(calls) < COMMIT_MIN) return null
    const tests = GuardProposer.passedTests(calls)
    if (tests.length === 0) return null
    return {
      v: 1,
      id: 'test-before-commit',
      title: 'Run tests before a commit',
      on: { tools: ['Bash'], heads: ['git'], subs: ['commit'] },
      condition: { kind: 'needs', before: { commands: GuardProposer.unique(tests.map((c) => (c.sub === '' ? c.head : `${c.head} ${c.sub}`))) }, sameFile: false, since: 'last-edit' },
      action: 'ask',
      message: 'No test is known to have passed since the last edit. A piped test run does not count: its result is hidden.',
      fromMistakes: [],
    }
  }

  private static calls(traces: Trace[]): GuardCall[] {
    return traces.flatMap((t) => GuardCalls.of(t.events).map((c) => c.call))
  }

  private static commits(calls: GuardCall[]): number {
    return calls.filter((c) => c.head === 'git' && c.sub === 'commit').length
  }

  private static passedTests(calls: GuardCall[]): GuardCall[] {
    return calls.filter((c) => c.ok === true && TEST_COMMANDS.includes(c.sub === '' ? c.head : `${c.head} ${c.sub}`))
  }

  /** the same failing step again: same tool, head, sub and files, and the earlier one failed too */
  private static repeats(a: GuardCall, b: GuardCall): boolean {
    return a.ok === false && b.ok === false && a.tool === b.tool && a.head === b.head && a.sub === b.sub && a.files.length === b.files.length && a.files.every((f, i) => f === b.files[i])
  }

  private static unique(values: string[]): string[] {
    return [...new Set(values)].sort()
  }
}
