import type { ProofKind, WasteReason } from '../../../tokens/token-efficiency'
import { TokenWords } from '../../../tokens/token-words'

/** what a band of the stream stands for */
export type BandUse = 'reached' | 'unproven' | WasteReason

const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** "950", "14k", "1.2M", "300M" */
const amount = (n: number): string => {
  if (n >= 999_500_000) return `${+(n / 1e9).toFixed(1)}B`
  if (n >= 999_500) return `${+(n / 1e6).toFixed(1)}M`
  if (n >= 9_950) return `${Math.round(n / 1e3)}k`
  return n.toLocaleString('en-US')
}

/** every digit: in a list the numbers must add up */
const exact = (n: number): string => `${n.toLocaleString('en-US')} ${n === 1 ? 'token' : 'tokens'}`

const range = (low: string, high: string): string => (low === high ? low : `${low} to ${high}`)

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

const MEANINGS: Record<BandUse, string> = {
  reached: 'Work the log ties to a result with a proof: it made the result, or the result used it',
  unproven: 'On-topic work that nothing in the log ties to a result with a proof, or shows to be in vain',
  corrected: 'Work you turned down, from your last prompt to the correction',
  redone: 'An edit to a file that was later written anew for the same goal, with no commit in between',
  repeated: 'The same call again, with no change in between',
  failed: 'Calls that ended in an error; a test run that found a failing test is not one',
  dropped: 'Work in a task that was marked not done',
}

const PROOFS: Record<ProofKind, [string, string]> = {
  mark: ['your mark', 'You marked the work done.'],
  commit: ['commit', 'A commit you did not turn down right after, and that was not reverted.'],
  tests: ['tests passed', 'The last test run after a change passed, and the log holds its count of passed tests.'],
  approval: ['your approval', 'You approved the work right after it.'],
}

/** Words for Score › Token efficiency. Every figure comes in as an argument. */
export const TOKEN_WORDS = {
  amount,
  exact,
  range,
  /** "12 Dec", "12 to 14 Dec", "28 Nov to 3 Dec"; empty when the log does not say */
  dates: (since: number | undefined, until: number | undefined): string => {
    if (since === undefined) return ''
    const [a, b] = [DAY.format(since), DAY.format(until ?? since)]
    if (a === b) return a
    return a.split(' ')[1] === b.split(' ')[1] ? `${a.split(' ')[0]} to ${b}` : `${a} to ${b}`
  },
  scoreLink: 'Token efficiency ›',
  question: 'How much of what the model wrote reached the goal?',
  headline: (low: string, high: string): string => `${cap(range(low, high))} of the output reached a result that stood.`,
  noProof: (upTo: string): string => `No result in this project has a proof yet, so up to ${upTo} may have counted.`,
  noneReached: 'None of the output reached a result that stood.',
  partly: (measured: number, total: number): string =>
    `${measured.toLocaleString('en-US')} of ${plural(total, 'task', 'tasks')} had output tokens recorded. The others are not in these figures.`,

  /** the range is too wide to help: why, and what may */
  wide: {
    why: (commits: number, passes: number, caseName: string): string =>
      `The range is wide: this log holds ${plural(commits, 'commit', 'commits')} and ${plural(passes, 'counted test pass', 'counted test passes')}, so little can be tied to a result. Claude Code’s own transcripts may hold more. Read them into a new folder, then run tokens ${caseName} --root <new folder>.`,
  },

  label: (use: BandUse): string => TokenWords.use(use),
  meaning: (use: BandUse): string => `${MEANINGS[use]}.`,
  /** the one line of a band: what it is and its tokens */
  hint: (use: BandUse, tokens: number): string => `${MEANINGS[use]}: ${amount(tokens)} tokens.`,

  stream: {
    title: (tokens: number): string => `All output, ${amount(tokens)} tokens`,
    asideLeftOut: 'off-topic work left out',
    someLeftOut: 'some work left out',
    idle: 'Each percent is a share of this output.',
    name: 'Where the output went',
  },

  table: {
    title: 'By feature',
    rest: 'in no feature',
    restHint: 'Work that led to nothing the log can show, and belongs to no goal.',
    none: 'No feature could be told apart in the log yet. A branch, a commit or a goal you name makes one.',
    heads: {
      name: ['feature', 'A goal you named, a git branch, or the run of tasks up to a proven result.'],
      proof: ['proof', 'What in the log shows that the result stood.'],
      bar: ['reached, then no trace to a result', 'Green reached a result that stood. Tan has no trace to one. The rest did not reach it.'],
      share: ['share of its output', 'The share of this feature’s output that reached a result that stood: the least and the most it can be.'],
      output: ['output', 'Tokens the model wrote for this feature. Text it re-read is not output.'],
      waste: ['largest waste, of its output', 'The largest reason why output of this feature did not reach the result.'],
    } as Record<'name' | 'proof' | 'bar' | 'share' | 'output' | 'waste', [string, string]>,
    noWaste: 'none seen',
    upTo: (high: string): string => (/^\d/.test(high) ? `up to ${high}` : `0% to ${high}`),
    showAll: (n: number): string => `Show all ${n.toLocaleString('en-US')} ›`,
    showFewer: 'Show fewer',
    notListed: (n: number): string => `${n.toLocaleString('en-US')} more not listed`,
  },
  proof: (kind: ProofKind | null): string => (kind === null ? 'no proof yet' : PROOFS[kind][0]),
  /** after a comma: "tied to a commit" */
  proofLine: (kind: ProofKind | null): string => (kind === null ? 'with no proof yet' : `proof: ${PROOFS[kind][0]}`),
  proofHint: (kind: ProofKind | null): string => (kind === null ? 'Nothing in the log proves or disproves the result.' : PROOFS[kind][1]),

  foot: {
    /** what the topic rule left out and what the user did, never as one */
    aside: (rule: { tasks: number; tokens: number }, user: { tasks: number; tokens: number }): string => {
      const part = (what: string, p: { tasks: number; tokens: number }): string => `${what}: ${plural(p.tasks, 'task', 'tasks')}, ${amount(p.tokens)} tokens`
      const parts = [rule.tasks > 0 ? part('off topic', rule) : '', user.tasks > 0 ? part('left out by you', user) : ''].filter(Boolean)
      return parts.length === 0 ? 'Nothing is left out ›' : `${cap(parts.join('; '))} ›`
    },
    notInScore: 'Not part of your score yet.',
  },

  empty: {
    title: 'Not measured',
    old: 'This report holds no token efficiency figures. Make the report again; if they are still missing, the tokens command under “How this is worked out” says why.',
    noTokens: (tasks: number): string => (tasks === 0
      ? 'No task is recorded yet, so there is no output to follow.'
      : `No output tokens are recorded for ${tasks === 1 ? 'the 1 task' : `any of the ${tasks.toLocaleString('en-US')} tasks`} in this project, so the share that reached the goal cannot be worked out.`),
    allAside: 'All output was left out, so no share can be worked out. The link below lists it.',
    nothingCounted: 'No output tokens could be counted for this project.',
  },

  usePanel: {
    title: (use: BandUse, share: string): string => `${cap(share)} of the output: ${TokenWords.use(use)}`,
    steps: 'The largest steps',
    units: 'The largest pieces of work',
    notWaste: 'This is not waste. The log does not show whether it helped.',
    noList: 'This report does not list them.',
    /** what a list shows of all there is; `of` when the number of all is known */
    shown: (n: number, of: number | null, tokens: number, all: number): string => {
      if (tokens >= all) return `${n === 1 ? 'The only one' : `All ${n}`}, ${exact(all)}.`
      const largest = n === 1 ? 'The largest one' : `The largest ${n}`
      return `${largest}${of === null ? '' : ` of ${of.toLocaleString('en-US')}`}, ${tokens.toLocaleString('en-US')} of ${exact(all)}.`
    },
    unknownStep: 'step not in this report',
    seeStep: 'See the step ›',
    features: 'By feature',
    others: (n: number): string => (n === 1 ? '1 smaller feature' : `${n.toLocaleString('en-US')} smaller features`),
    more: (n: number): string => `and ${n.toLocaleString('en-US')} more`,
    causes: (mistake: string): string => `See “${mistake}” in Troubleshoot ›`,
    settle: 'A commit, a passing test run after the last change, or your approval right after the work ties it to a result.',
  },

  /** why a step is waste, and what in the log decided it */
  why: {
    corrected: 'You turned it down',
    correctedBy: (prompt: string): string => `with “${prompt.length > 90 ? `${prompt.slice(0, 88).trimEnd()}…` : prompt}” ›`,
    failed: (reason: string | null): string => (reason === null ? 'The call failed' : `The call failed: ${reason}`),
    repeated: 'The same call ran before it, with nothing changed in between',
    repeatedBy: 'See the first call ›',
    redone: (file: string | null): string => (file === null ? 'Its file was written anew later' : `${file} was written anew later`),
    redoneBy: 'See the later version ›',
    dropped: 'You marked its task as not done',
  } as const,

  goalPanel: {
    from: { user: 'a goal you named', branch: 'a git branch', outcome: 'the tasks up to a proven result' } as const,
    split: 'Where its output went',
    open: cap(TokenWords.use('unproven')),
    rounded: 'Each percent is rounded on its own.',
    noWaste: 'No waste was seen here.',
    tasks: 'Its tasks',
    tasksShown: (n: number, of: number): string => (n === of ? plural(of, 'task', 'tasks') : `The first ${n} of ${plural(of, 'task', 'tasks')}`),
    openTasks: 'Open them in Work ›',
    command: 'The same in the terminal',
    unnamed: 'task with no request text',
  },

  method: {
    link: 'How this is worked out ›',
    title: 'How this is worked out',
    sorting: 'How tokens are sorted',
    sortingIntro: 'Every token the model wrote gets one use. The first that fits counts.',
    asideTerm: 'off topic',
    aside: 'No file, command, agent, decision or commit, and no word shared with the project. Left out of every share. When unsure, the task stays in.',
    range: 'The low figure is the output the log ties to a result that stood; the high one adds output that nothing ties to a result and nothing shows to be in vain. Work is tied to a result when it holds the proof, changed a file of the result, used or wrote a file that such work used in turn, was a subagent whose files or answer were used, or was the discussion right before it.',
    proofs: 'What counts as a proof',
    unseen: 'What is not seen',
    unseenLines: [
      'Text the model re-read is not output, so it is not here.',
      'What a shell command wrote, so work done that way may have no trace to a result.',
      'Whether the work had to be that long: a long way to a good result counts as reached.',
      'Results you accepted without saying so, and commits made outside the session.',
    ],
    command: 'The same figures in the terminal',
  },

  asidePanel: {
    title: 'Left out of the figures',
    intro: 'These tasks are in no share on this page. To put one back, run its command and make the report again.',
    none: 'Every task counts: none is left out.',
    byUser: 'Left out by you',
    byRule: 'Off topic, by the rule',
    ruleHint: 'They touched nothing in the project and share no word with it.',
    takeOut: 'Take a task out',
    takeOutHow: 'When a task has nothing to do with the project, this leaves it out. The id of each task is in the panel of its feature.',
    unnamed: 'task with no request text',
  },
}
