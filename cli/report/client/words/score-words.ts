import { FactWords } from './fact-words'
import { MISTAKE_WORDS } from './mistake-words'
import type { AxisId } from '../../../score/axis-id'
import { FixedGradeRule } from '../../../score/fixed-grade-rule'
import type { Grade } from '../../../score/grade-rule'
import { MIN_FINISHED_TASKS, SMALL_SAMPLE_BELOW } from '../../../score/score-limits'
import type { TaskMode } from '../../../score/task-mode'
import type { Trust } from '../../../score/trust'
import type { JudgeStatusSnapshot } from '../../report-data'

export interface GradeBand {
  sampleComposite: number
  sampleMinAxis: number
  label: string
}

export const GRADE_BANDS: GradeBand[] = [
  { sampleComposite: 85, sampleMinAxis: 60, label: '85 or more, and no area under 60' },
  { sampleComposite: 70, sampleMinAxis: 50, label: '70 or more, and no area under 50' },
  { sampleComposite: 55, sampleMinAxis: 0, label: '55 or more' },
  { sampleComposite: 40, sampleMinAxis: 0, label: '40 or more' },
  { sampleComposite: 39, sampleMinAxis: 0, label: 'under 40' },
]

export const SCORING_MODE_OPTIONS: Array<{ id: TaskMode | 'auto'; label: string }> = [
  { id: 'auto', label: 'Pick by task (default)' },
  { id: 'build', label: 'Build features' },
  { id: 'fix', label: 'Fix bugs' },
  { id: 'research', label: 'Research' },
  { id: 'ops', label: 'Set up and ops' },
]

export const METHOD_STEPS: Array<{ num: string; title: string; body: string }> = [
  { num: '1', title: 'Measure', body: 'We count what happened: repeated failing steps, failures, tokens, tests.' },
  { num: '2', title: 'Compare', body: 'Each number is placed on a fixed scale: a typical result is 70, a strong one 90. Your own usual is shown beside it.' },
  { num: '3', title: 'Weight', body: 'Six areas. How much each counts depends on the kind of work.' },
  { num: '4', title: 'Add up', body: 'The areas add to one score out of 100. It says how the work was done, not whether the result is right.' },
]

export const METHOD_IDEAS: Array<{ title: string; body: string }> = [
  { title: 'Lighthouse (Google)', body: 'Turns each measurement into 0 to 100 against a reference, then takes a weighted average. Its calculator lets you change the weights.' },
  { title: 'SPACE (Microsoft Research, GitHub)', body: 'Judge work on several dimensions, never one number. This is why the score comes with six areas.' },
  { title: 'DORA (Google)', body: 'Measures outcomes and reliability, not busyness. Success, Reliability and Quality follow the same idea.' },
  { title: 'Credit scores', body: 'The factors and their weights are public, so you can see what to improve first.' },
]

export const BENCHMARK_CAVEATS: string[] = [
  "A public score depends on the harness around the model, so a vendor's number is not yours.",
  'Some benchmarks have been criticised for narrow tasks and leaked answers. Treat them as reference points, not predictions.',
  'The figures ship with each Tracemill release. Nothing is fetched while you work.',
]

export const BENCHMARK_AREA: Record<string, string> = {
  'swe-bench-verified': 'Success',
  'tau-bench': 'Reliability',
  'terminal-bench-2': 'Success',
  'metr-time-horizon': 'Autonomy',
}

export const BENCHMARK_GUIDE_STEPS: Array<{ num: string; title: string; body: string }> = [
  {
    num: '1',
    title: 'Different test difficulty',
    body: 'Public benchmarks run fixed hard lab exams while your numbers come from everyday repo work. Higher on your own repo does not mean beating the lab score.',
  },
  {
    num: '2',
    title: 'Compare against the model baseline',
    body: 'The SWE-bench rows ran every model with the same simple agent, so they differ by model, not by harness. They cannot tell you what your own harness adds: that needs the same tasks run with and without it.',
  },
  {
    num: '3',
    title: 'Track your own trend over time',
    body: 'To measure a real improvement, compare your own week-over-week % and minutes after changing a hook or rule — that is a fair playing field.',
  },
]

export const BENCHMARK_INTERPRET: Record<string, string> = {
  'swe-bench-verified': 'Both in %. Counts tasks that ended committed without correction. Compare week over week on your repo.',
  'tau-bench': 'Both in %. Tool-call success rate is a single-run proxy; true tau-bench requires repeating the same task k times.',
  'terminal-bench-2': 'Both in %. Counts shell (Bash) commands that exited cleanly on your own CLI work.',
  'metr-time-horizon': 'Both in minutes. Your longest active stretch between prompts (idle gaps removed) vs METR’s human-time horizon.',
}

export const BENCHMARK_SHORT_INTERPRET: Record<string, string> = {
  'swe-bench-verified': 'Share of your own tasks that ended committed.',
  'tau-bench': 'Single-run tool success rate.',
  'terminal-bench-2': 'Bash command pass rate on your CLI work.',
  'metr-time-horizon': 'Longest active run between prompts.',
}

export const SCORE_WORDS = {
  modelNotRecorded: 'Model not recorded',
  noCheckedResult: 'No current result we could check',
  earlyEstimateTitle: 'Early estimate',
  smallSampleTitle: 'Small sample',
  judgeOffNote: 'The judge is off, so the parts it would judge are left out.',
  judgeOffLink: 'Turn on the judge',
  judgeNotCountedNote: 'The judge is on, but its answers do not count here yet, so the parts it would judge are left out.',
  judgeNotCountedLink: 'See its test',
  selfPreferenceTitle: 'When Claude checks Claude',
  selfPreferenceBody:
    'When Claude checks Claude, it may rate its own kind of work more kindly than another judge would. Once you mark 30 steps by hand, each judge is tested on them and its result is shown beside it. You can switch to a local open model or another judge on the Judge page at any time.',
  nerdFormulaAxis: 'axis_i = curve(x_i, shipped anchors: p10 is 40, p50 is 70, p90 is 90)   0 to 100',
  nerdFormulaScore: 'score = sum(w_i * axis_i) / sum(w_i)   w_i set by mode, axes with data only',
  /** each symbol of the two formulas in plain words */
  nerdFormulaKey: 'In words: x_i is what was measured for area i (for example the share of tasks finished). curve turns it into 0 to 100: a value at the 10th, 50th and 90th percentile of the shipped reference gets 40, 70 and 90. w_i is the weight of area i for this kind of work, from the weights table. The score is the weighted average of the area scores, over the areas that have data.',
  nerdCheckedRule: 'a rule counts as checked at 29 or more right of 30: then, with 95% confidence, at least 83% of its answers are right',
  nerdDraftNote: 'The curve and weights are a first guess, not yet fitted to data.',
  gradesDraftNote: 'The cut-offs are a first guess, not learned from data yet.',
  weightsCaption: 'These weights are a first guess, shown openly, not yet fitted to data. An area with nothing to measure has no weight, and the others share it. Efficiency compares you only with your own usual, so on the shared scale it is shown but not counted.',
  benchmarkNerdLine: 'How the benchmark is labelled: each step marked helpful (+1), neutral (0) or harmful (-1) on 1,000 runs (AgentProcessBench); the judge answers yes, no or unsure, and unsure goes to you.',

  earlyEstimateBody(finishedTotal: number, neededTotal = MIN_FINISHED_TASKS): string {
    // the count is the score's own (scored tasks), so the words give the score's rule, not the finished rule
    return `A normal score needs ${neededTotal} scored tasks across your projects. You have ${finishedTotal}. ${FactWords.SCORED_RULE} Until then this one uses typical values for the rest. It firms up as you work.`
  },

  smallSampleBody(inScope: number, neededScope = SMALL_SAMPLE_BELOW): string {
    return `This scope has fewer than ${neededScope} tasks (${inScope}). Add more tasks to make this score steadier.`
  },

  deltaText(composite: number, usual: number): string {
    const diff = Math.round(composite) - Math.round(usual)
    if (diff > 0) return `${diff} ${diff === 1 ? 'point' : 'points'} above your usual ${Math.round(usual)}`
    if (diff < 0) return `${Math.abs(diff)} ${diff === -1 ? 'point' : 'points'} below your usual ${Math.round(usual)}`
    return `about the same as your usual ${Math.round(usual)}`
  },

  trustWord(trust: Trust, judgeId: string | null, rough: boolean): string {
    if (trust === 'counted') return judgeId ? 'counted + AI-judged' : 'counted'
    if (trust === 'checked') return judgeId ? (rough ? 'checked + AI, rough' : 'checked + AI') : 'checked'
    return rough ? 'AI-judged, rough' : 'AI-judged'
  },

  trustHeading(trust: Trust): string {
    if (trust === 'counted') return 'Counted'
    if (trust === 'checked') return 'Checked'
    return 'AI-judged'
  },

  /** what each area is computed from, in the words of its measure (cli/score/*-measure.ts) */
  measuredFrom: {
    success: 'Success: the share of tasks that were done. Your own mark decides first, then the logs (a commit, or passing tests where commits are not recorded; a test run counts as passed only when the log holds a count of passed tests), then a judge that passed your test.',
    reliability: 'Reliability: the share of steps that neither failed nor made the same call again. Logs from before 1.0.1-beta.2 cannot show a repeated call.',
    focus: 'Focus: the share of steps not in a repeated failing step or redone work.',
    efficiency: 'Efficiency: tokens and time per task against your usual; shown, but not counted in the score, because it compares you only with yourself.',
    autonomy: 'Autonomy: steps for each time you stepped in (a correction, a permission prompt or a question), all tasks pooled.',
    quality: 'Quality: tasks that ended without a correction, a revert or a failing test, with the judge\'s answers when it is on.',
  } as Record<AxisId, string>,
  measuredFromTitle: 'What each area is measured from',

  axisSummary(axis: AxisId): string {
    const map: Record<AxisId, string> = {
      success: 'Share of tasks finished cleanly and verified by checks or tests.',
      reliability: 'How often tool calls and repeated runs succeed without surprises.',
      focus: 'How tightly steps stayed on the task goal without repeated failing steps or redone work.',
      efficiency: 'Time and token use compared with your usual pace.',
      autonomy: 'Steps the agent took for each time you had to step in: a correction, a permission prompt or a question it asked you. Higher is better.',
      quality: 'Code and output quality across recorded edits and checks.',
    }
    return map[axis]
  },

  axisMissingNote(axis: AxisId): string {
    if (axis === 'autonomy') return 'Autonomy needs permission and response-time signals. Turn them on in Settings ›'
    return 'Not enough recorded data for this area yet.'
  },

  gradeRows(): Array<{ grade: Grade; label: string }> {
    const rule = new FixedGradeRule()
    return GRADE_BANDS.map((band) => ({
      grade: rule.grade(band.sampleComposite, [band.sampleMinAxis]),
      label: band.label,
    }))
  },

  /** `areas`: those its answers count in. Success goes by its test on whole tasks, the others by its test on steps. */
  judgeTestLine(judge: JudgeStatusSnapshot, areas: AxisId[]): string {
    const test = judge.tasks?.test
    const tasks = areas.includes('success') && test ? `Tested on ${test.of} whole tasks: ${test.right} right (want 27)` : null
    if (tasks !== null && areas.every((a) => a === 'success')) return tasks
    return [SCORE_WORDS.stepTestLine(judge), tasks].filter((t) => t !== null).join('. ')
  },

  stepTestLine(judge: JudgeStatusSnapshot): string {
    const active = judge.rows.find((r) => r.id === judge.active)
    if (!active || active.testedRight === null || active.testedOf === null) return 'Not tested yet'
    return `Tested on ${active.testedOf} samples: ${active.testedRight} right (want 29)`
  },

  isJudgeRough(judge: JudgeStatusSnapshot): boolean {
    const active = judge.rows.find((r) => r.id === judge.active)
    if (!active || active.testedRight === null) return true
    return active.testedRight < 29
  },

  formatTokens(tokens: number): string {
    if (tokens >= 1000) return `${Math.round(tokens / 1000)}k`
    return String(tokens)
  },

  safeHttpsUrl(url: string): string | null {
    return url.startsWith('https://') ? url : null
  },
}

/** the few failure modes with a shorter name on the Score page */
const SHORT_MODE_NAMES: Record<string, string> = { rework: 'redone work', loop: 'a step that kept failing' }

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** Score page: from 100 down. */
export const SCORE_PAGE_WORDS = {
  question: 'What stands between me and 100?',
  headline: (part: string, points: string, lost: string): string => `${part} takes ${points} of the ${lost} points you lose.`,
  nothingLost: 'Nothing takes points off.',
  /** `measuredFrom`, except that efficiency on your own curve does count, so it must not say it does not */
  measuredFrom: (axis: AxisId, counted: boolean): string => axis === 'efficiency' && counted
    ? 'Efficiency: tokens and time per task against your usual.'
    : SCORE_WORDS.measuredFrom[axis],
  nothingMeasuredLost: 'No measured part takes points off.',
  held: (parts: string[], points: string): string => `The score still counts a fixed value for ${parts.join(' and ')}, which takes ${points} points off.`,
  behindHeadRecent: (shown: number, total: number): string => `behind it, from the most recent ${shown} of ${total} events`,
  recentOnly: 'Counted from the recent events only.',
  noGradeHere: 'Score shows no letter. The grade is on Overview.',
  partTitle: (label: string, score: number | null): string => `${label}: ${score === null ? 'not measured' : `${score} of 100`}`,
  usualArea: (usual: number): string => `Your usual is ${usual}`,
  beforeAfterLink: 'Did a change help?',
  showTable: 'Show as a table',
  trendColumns: { week: 'Week', tasks: 'Tasks' },
  methodTitle: 'How this is worked out',
  scopeHeading: 'Which score is shown',
  shownSession: (name: string): string => `Showing one session: ${name}.`,
  shownWeek: (date: string): string => `Showing the week of ${date}.`,
  shownMode: (mode: string): string => `Showing every task scored as ${mode}. ${SCORE_PAGE_WORDS.usualOnly}`,
  usualOnly: 'The logs behind each part are listed for the usual score only.',
  partHead: 'part',
  pointsHead: 'points off',
  behindHead: 'behind it, from the logs',
  notMeasured: 'not measured',
  missingReason(axis: AxisId): string {
    return axis === 'success' ? 'It needs commits, recorded from 0.9.0-beta.2.' : 'No data was recorded for it yet.'
  },
  takeNothing: 'take nothing off.',
  notCounted: (label: string): string => `${label} is not counted.`,
  notInMode: 'Not used for this kind of work:',
  score: 'Score',
  you: 'you',
  usual: (n: number): string => `your usual is ${n}`,
  rounded: (sum: string): string => `Parts are rounded, so they add up to ${sum} here.`,
  repeatsNote: 'Repeats: seen in 3 or more sessions, with a fix you can try now.',
  modeName: (mode: { id: string; name: string }): string => SHORT_MODE_NAMES[mode.id] ?? mode.name.toLowerCase(),
  modeCount(mode: { id: string; name: string }, n: number): string {
    return `${this.modeName(mode)} ${n}`
  },
  unflagged: (tool: string, failed: boolean, n: number): string => `${tool} ${failed ? 'failed' : 'repeated'}, no mistake flagged ${n}`,
  /** failed false: the steps only repeated the one before, and none of them failed */
  unflaggedHint: (failed: boolean): string => `The step ${failed ? 'failed' : 'repeated the one before it'}, but it fits none of the mistakes Tracemill looks for.`,
  unflaggedTaskHint: 'None of its steps fits a mistake Tracemill looks for.',
  twoMistakesHint: 'A step can count under two mistakes. The total counts it once.',
  other: (n: number): string => `other ${n}`,
  focusTitle: (steps: number, sessions: number, all: number): string => `${count(steps, 'step')} redone or failing again, in ${sessions} of ${count(all, 'session')}`,
  reliabilityTitle: (steps: number, sessions: number): string => `${count(steps, 'step')} failed or repeated the step before, in ${count(sessions, 'session')}`,
  successTitle: (tasks: number, sessions: number): string => `${count(tasks, 'task')} did not count as done, in ${count(sessions, 'session')}`,
  successCountOnly: (tasks: number, of: number): string => `${tasks} of ${count(of, 'scored task')} did not count as done`,
  autonomyTitle: (times: number, sessions: number): string => `You stepped in ${count(times, 'time')}, in ${count(sessions, 'session')}`,
  stepIns: (corrections: number, permissions: number, questions: number): string =>
    `${count(corrections, 'correction')}, ${count(permissions, 'permission prompt')} and ${count(questions, 'question')}`,
  qualityTitle: (corrected: number, reverted: number): string => [
    ...(corrected > 0 ? [`${count(corrected, 'task')} you corrected`] : []),
    ...(reverted > 0 ? [`${count(reverted, 'task')} with a git revert or restore`] : []),
  ].join(', '),
  hadRepeating: (n: number): string => `${n} had a mistake that repeats`,
  hadOther: (n: number): string => `${n} had another mistake`,
  hadNone: (n: number): string => `${n} had no mistake flagged`,
  repeatShare: (n: number, of: number, unit: 'steps' | 'tasks'): string => `${n} of ${of} ${of === 1 ? unit.slice(0, -1) : unit} in a mistake that repeats`,
  weeksHeading: 'Score, week by week',
  weeksTooFew: (n: number): string => `The line appears after 2 weeks with scores (${n} so far).`,
  ruleAdded: (date: string): string => `${date}, rule added`,
  mixedWeek: (date: string): string => `The week of ${date} has tasks from both before and after the rule.`,
  quoted: (text: string): string => `“${text}”`,
  ruleAim: (date: string, aims: string[]): string => `The rule you added on ${date}${aims.length ? `, aimed at ${aims.join(' and ')}` : ''}`,
  rateUnit: (redone: boolean): string => `${redone ? 'redone' : 'flagged'} steps per 100 tasks`,
  /** a rule aimed at more than one mistake gets one count for each */
  rateOf: (name: string, unit: string): string => `${name}: ${unit}`,
  rateBase: (before: number, after: number): string => `${count(before, 'task')} before, ${after} after`,
  scoreAround: (before: string, after: string): string => `Score ${before} before the rule, ${after} after.`,
  notCause: MISTAKE_WORDS.notCause,
  hints: {
    headline: 'Points are on the score out of 100: each part\'s weight times its gap to 100.',
    behind: 'Counted from the logs of the score on screen.',
    points: 'What this part takes off the score: its weight times its gap to 100.',
    bar: (part: string, score: number, weight: number, points: string): string =>
      `${part} scored ${score} of 100 and is ${weight}% of the score, so it takes off ${points} points.`,
    score: 'The score out of 100: each part times its weight, added up.',
    usual: 'The middle of your scores per session in this project.',
    repeats: 'Seen in 3 or more sessions, with a fix you can try now.',
    efficiency: 'It compares you only with yourself, so it is left out of the score.',
    uncounted: 'It has no weight in this score.',
    ruleAdded: 'The day you added this rule. What follows came after it, not because of it.',
    rate: (redone: boolean): string => `${redone ? 'Redone' : 'Flagged'} steps divided by tasks started, before and after the rule.`,
    stretch: (before: number, after: number): string => `The tasks started on each side, scored together: ${before} before, ${after} after.`,
    week: (date: string, score: number, tasks: number): string => `Week of ${date}: ${score}, from ${count(tasks, 'task')}.`,
  },
}
