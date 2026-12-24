import { FactWords } from './fact-words'
import { TimeWords } from './time-words'
import { Format } from '../../../viewer/client/format'
import type { FlowMode } from '../work-flow-model'

export const FLOW_STEP_ORDER = [
  'You ask',
  'Reads code',
  'Plans',
  'Edits code',
  'Runs tests',
  'Fixes',
  'Commits',
] as const

export type FlowStepId = (typeof FLOW_STEP_ORDER)[number]

export const FLOW_MODE_LABELS: Record<FlowMode, string> = {
  main: 'Main path',
  loops: 'With go-backs',
  full: 'Full state graph ›',
}

export const FLOW_WORDS = {
  start: 'Start',
  end: 'End',
  directionHint: 'Work flows from the top down.',
  legendEdges: 'Solid line: what came next, thicker means more often.   Dashed red: the agent went back.',
  legendBar: 'Box colour:',
  levels: {
    low: 'normal',
    middle: 'slow',
    high: 'failed or went back',
  },
  panelTitle: 'What this diagram says',
  pickBoxHint: 'Pick a box to see its detail: how often, how long, what failed.',
  aboutFullTitle: 'About the full state graph',
  aboutFullBody: "It shows every state the agent's work can be in, including handoffs to helper agents. Open it to study how the work is organised.",
  openFullLink: 'Open the full state graph ›',
  noLoopsHeadline: 'Work moved straight through with no repeated failure loops.',
  noLoopsSubtitle: 'Each step moved forward in order without sending the agent back to repeat work.',
  emptyHeadline: 'No work recorded yet.',
  emptySubtitle: 'Record a session to see how work moves from start to finish.',
  stepNotFound: 'Step not found in the selected sessions.',
  calmCalloutTitle: 'Work stayed on the main path.',
  calmCalloutDetail: 'No repeated failure loops or post-commit rework appeared in the selected sessions.',
  calmCalloutLink: 'Browse all tasks ›',
  loopBandLabel: 'The test loop',
  loopCalloutLink: 'Show the test loop ›',
  fullGraphHeading: 'Full state-space transition summary',
  fullGraphIntro: 'Every observed state and transition across the selected sessions, including helper-agent handoffs. This state-space view is only shown behind this toggle.',
  fullGraphLimitation: 'Shown as a structured state-transition list because the interactive canvas graph viewer requires browser layout measurements.',
  backToLoops: '‹ Back to With go-backs',
  statesHeading: 'Observed states',
  transitionsHeading: 'Top transitions',
  helperBadge: 'helper',
} as const

/** what each box counts, in one line, for the picked step */
export const FLOW_STEP_MEANINGS: Record<FlowStepId, string> = {
  'You ask': 'the requests you sent',
  'Reads code': 'files read and searches made',
  'Plans': 'planning turns and your answers to questions',
  'Edits code': 'edits made while no test run had failed',
  'Runs tests': 'each run of the tests',
  'Fixes': 'edits made after a failed test run',
  'Commits': 'each commit made',
}

/** Work → Flow as the page reads: the question, the findings, the picked step and the "How to read this" panel. */
export const FLOW_PAGE_WORDS = {
  question: 'What does my agent actually do?',
  legendNext: 'What came next, thicker is more often',
  legendBack: 'Went back',
  howLink: 'How to read this ›',
  howTitle: 'How to read this',
  directionTitle: 'Reading direction',
  pickTitle: 'Pick a box',
  countsTitle: 'What the boxes count',
  sharesTitle: 'What the shares are of',
  coloursTitle: 'Lines and box colours',
  loopShareTitle: 'How the test loop share is counted',
  failuresTitle: 'What followed the test runs',
  loopBase: "of the agent's step time goes to the test loop",
  testsAlone: 'Running tests alone takes {time.testsShare}.',
  failBase: 'of test runs fail',
  failRuns: '{tests.failed} of {tests.runs} runs.',
  failThenEdit: 'Most failed runs are followed straight away by an edit.',
  moreStep: 'More about this step ›',
  countHint: 'How many times this step happened in the selected sessions.',
  averageLabel: 'each, on average',
  averageHint: "This step's own time, divided by how often it happened.",
  backHint: 'How many times the agent went from this step to an earlier one.',
  failedLabel: 'failed',
  failedHint: 'How many of these failed or hit friction.',
} as const

export const DRAWER_WORDS = {
  closeLabel: 'Close step detail',
  events: 'Events',
  averageTime: 'Average time',
  tokensOut: 'Tokens out',
  intentsTitle: 'What it was trying to do',
  failedTitle: 'Failed or repeated',
  pathsTitle: 'Paths through this step',
  findingsTitle: 'Findings',
  noIntents: 'No intent descriptions recorded for this step.',
  noFailed: 'No failed or repeated events in this step.',
  noPaths: 'No transitions recorded through this step.',
  noFindings: 'No findings tied to this step.',
  footerHint: 'Click another box to switch. Click the background to go back to the summary.',
} as const

export class FlowText {
  /** "most" only when it is over half of the measured time */
  static loopHeadline(sharePct: number | null): string {
    if (sharePct === null) return 'Work loops back before finishing.'
    return sharePct >= 50 ? 'The agent loses most of its step time in a test, fix, test loop.' : `A test, fix, test loop takes ${FlowText.pct(sharePct)} of the agent's step time.`
  }

  static pct(share: number): string {
    return share < 1 ? 'under 1%' : `${share}%`
  }

  /** when no test step exists: the step that takes most of the agent's step time (a step figure, not a report fact) */
  static loopSubtitle(dominantLabel: string, dominantPct: number, rounds: number): string {
    const base = `${dominantLabel} takes ${dominantPct}% of the agent's step time.`
    return rounds > 0 ? `${base} ${rounds} ${rounds === 1 ? 'time' : 'times'}, a failed test run was followed by another run.` : base
  }

  static loopBandShare(sharePct: number): string {
    return `${FlowText.pct(sharePct)} of the agent's step time`
  }

  static stepMeta(count: number, avgMs: number): string {
    const times = count === 1 ? '1 time' : `${Format.count(count)} times`
    if (avgMs <= 0) return times
    return `${times} · about ${Format.duration(avgMs)} each`
  }

  static stepFailures(failed: number, loops: number): string {
    const parts: string[] = []
    if (failed > 0) parts.push(`${failed} failed`)
    if (loops > 0) parts.push(`went back ${loops} ${loops === 1 ? 'time' : 'times'}`)
    return parts.join(' · ')
  }

  /** what Fixes means, and what is not in the picture */
  /** calls: every call, drawn or not; Commits count commits and Plans count planning turns and questions, which are no calls */
  static legendSteps(other: number, otherFailed = 0, calls: number | null = null): string {
    const fixes = 'Fixes are edits made after a failed test run. Commits is each commit made; Plans is each planning turn and each answer you gave to a question.'
    const failed = otherFailed > 0 ? `; ${Format.count(otherFailed)} of them failed` : ''
    const such = 'such as git add, a build or a blocked command'
    const held = calls === null ? '' : ` Reads code, Edits code, Runs tests and Fixes hold ${Format.count(calls - other)} of the ${Format.count(calls)} calls.`
    const notDrawn = other === 0 ? '' : calls === null
      ? ` ${Format.count(other)} other ${other === 1 ? 'call is' : 'calls are'} not drawn, ${such}${failed}.`
      : ` The other ${Format.count(other)} ${other === 1 ? 'is' : 'are'} not drawn, ${such}${failed}.`
    const sum = `${held}${notDrawn}${calls === null ? '' : ' Commits and Plans are not calls.'}`
    return `${fixes}${sum} ${TimeWords.STEP_TIME_DEF}`
  }

  /** the total every share is of; agentMs is WorkFlowData.agentMs */
  static shareBase(agentMs: number): string {
    return `Shares are of ${Format.duration(agentMs)}, the agent's step time: all logged time except waiting for your prompt or your answer.`
  }

  /** the share outside the drawn steps, so the shown shares and this add up to 100% */
  static shareRest(agentMs: number, rest: { thinking: number; otherCalls: number; other?: number; pct?: { total: number; thinking: number; otherCalls: number; other: number } }): string {
    if (agentMs <= 0) return ''
    // rest.pct is rounded with the step shares, so everything shown adds up to 100
    const p = rest.pct ?? { thinking: Math.round((rest.thinking / agentMs) * 100), otherCalls: Math.round((rest.otherCalls / agentMs) * 100), other: Math.round(((rest.other ?? 0) / agentMs) * 100), total: 0 }
    const parts = [`thinking and replies ${p.thinking}%`, `calls not drawn ${p.otherCalls}%`]
    if (p.other > 0) parts.push(`moving between stages and helper agents ${p.other}%`)
    return `The rest of that time: ${parts.join(', ')}.`
  }

  static times(count: number): string {
    return `${Format.count(count)} ${FlowText.timesLabel(count)}`
  }

  static timesLabel(count: number): string {
    return count === 1 ? 'time' : 'times'
  }

  /** target: the one earlier step it went back to, or null when there were several */
  static backLabel(count: number, target: string | null): string {
    return `${FlowText.timesLabel(count)} back to ${target ?? 'an earlier step'}`
  }

  /** rounds: test runs run again after a failure */
  static loopRounds(rounds: number): string {
    return `${FlowText.times(rounds)}, a failed test run was followed by another run.`
  }

  static afterCommitBase(count: number): string {
    return `${FlowText.timesLabel(count)} it went back to reading code after a commit`
  }

  static backArrow(count: number): string {
    return `↑ ${count} ${count === 1 ? 'time' : 'times'}`
  }

  /** "followed straight away by an edit" only when most failed runs were followed straight away by another edit */
  static failCalloutTitle(failed: number, total: number, failedThenEdited: number): string {
    const head = `Tests fail in ${Math.round((failed / Math.max(1, total)) * 100)}% of runs`
    return failed > 1 && failedThenEdited * 2 >= failed ? `${head}, and most failed runs are followed straight away by an edit.` : `${head}.`
  }

  /** a fact template: the failed and total runs come from the report facts */
  static failCalloutDetail(editBack: number): string {
    const base = FactWords.testsFailed()
    // editBack counts test runs followed straight away by an edit, failed or not
    return editBack > 0 ? `${base} After ${editBack} test ${editBack === 1 ? 'run' : 'runs'}, the agent went straight back to editing.` : base
  }

  static failCalloutLink(failed: number): string {
    return `Show the ${failed} ${failed === 1 ? 'failure' : 'failures'} ›`
  }

  static afterCommitTitle(count: number): string {
    return `${count} ${count === 1 ? 'time' : 'times'} it went back to reading code after a commit.`
  }

  static afterCommitDetail(count: number): string {
    return `A commit was not the end of the task. Check these ${count} for unfinished work.`
  }

  static afterCommitLink(count: number): string {
    return `Show the ${count} ›`
  }

  static drawerSubline(count: number, failed: number, loops: number): string {
    const pct = count > 0 ? Math.round((failed / count) * 100) : 0
    return `${Format.count(count)} runs · ${failed} failed (${pct}%) · looped ${loops} ${loops === 1 ? 'time' : 'times'}`
  }

  static failedSectionTitle(failed: number): string {
    return `${DRAWER_WORDS.failedTitle} (${failed})`
  }

  static showAllFailed(failed: number): string {
    return `Show all ${failed} ›`
  }

  static openEventsLabel(count: number): string {
    return `Open the ${Format.count(count)} events`
  }

  static avgTimeValue(avgMs: number): string {
    return avgMs <= 0 ? 'not recorded' : Format.duration(avgMs)
  }
}
