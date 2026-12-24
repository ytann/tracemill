import { ScoreHold } from '../score-hold'
import { MIN_FINISHED_TASKS } from '../../../score/score-limits'

export const SCORE_V093_WORDS = {
  question: 'How is my agent doing?',
  methodLink: 'How is this worked out?',
  causesLink: 'What causes it?',
  correctionsLink: 'See your corrections',
  /** the newest correction's own words, cut short; `count` all corrections */
  correctionQuote(text: string, count: number): string {
    const cut = text.length > 120 ? `${text.slice(0, 117)}…` : text
    return count > 1 ? `You corrected it with: “${cut}”, and ${count - 1} more.` : `You corrected it with: “${cut}”.`
  },
  trendHeading: 'Trend over weeks',
  trendMinWeeks: 3,
  trendNote(n: number): string {
    return `Trend appears after ${this.trendMinWeeks} weeks with scores (${n} so far).`
  },
  notMeasured: 'Not measured yet',
  noDataYet: 'no data yet',
  notUsedInMode: 'not used in this mode',
  successNoEvidence: 'No commit or test result was recorded, so finishing cannot be checked.',
  successNoData: 'needs commits, recorded from 0.9.0-beta.2',
  smallSample: 'small sample',
  legendPoor: 'poor, under 50',
  legendMid: 'needs work, 50 to 69',
  legendGood: 'good, 70 and up',
  legendUsual: '| your usual',
  /** said wherever your usual is shown (ScoreUsual: the median over past sessions) */
  usualMeans: 'Your usual is the middle of your per-session scores in this project.',
  levelWithUsual: 'level with usual',
  fallingWeeks(from: number, to: number, weeks: number): string {
    return `falling, ${from} to ${to} over ${weeks} weeks`
  },
  gradeHeldBack(by: string): string {
    return `Grade held back by ${by}: one weak area keeps the grade below what the number alone gives.`
  },
  pullsDownHeading: 'What pulls it down',
  nothingPullsDown(label: string): string {
    return `No single pattern pulls ${label} down.`
  },
  focusPulls(loops: number, redone: number): string | null {
    if (loops === 0 && redone === 0) return null
    return `${loops} repeated failing ${loops === 1 ? 'step' : 'steps'}, ${redone} redone. See Troubleshoot for the causes.`
  },
  /** what made you step in, and one thing to do about the largest */
  /** raw: all steps over all step-ins in the scored tasks (at least one), capped at 100; n: those tasks */
  autonomyRaw(raw: number, n: number): string {
    const fig = raw < 10 ? raw.toFixed(1) : String(Math.round(raw))
    return `Raw figure: ${fig} steps for each time you stepped in, across ${n} scored ${n === 1 ? 'task' : 'tasks'} (capped at 100). On the 0 to 100 scale, 8 steps scores 40, 20 scores 70 and 50 or more scores 90 and up.`
  },
  /** denials: calls a permission rule or hook check refused without asking you; they are no step-in, so they are named apart */
  autonomyPulls(corrections: number, permissions: number, questions: number, denials = 0): string | null {
    if (corrections + permissions + questions === 0) return null
    const n = (k: number, one: string, many: string): string => `${k} ${k === 1 ? one : many}`
    const counts = `${n(corrections, 'correction', 'corrections')}, ${n(permissions, 'permission prompt', 'permission prompts')} and ${n(questions, 'question', 'questions')}.`
    const top = Math.max(corrections, permissions, questions)
    const act = top === corrections ? 'Corrections cost the most: write what you corrected into your rules file, so the agent stops repeating it.'
      : top === permissions ? 'Permission prompts cost the most: allow the safe commands it keeps asking for in your agent’s settings.'
        : 'Questions cost the most: put the answers it keeps asking for in your rules file or in your first prompt.'
    const denied = denials === 0 ? '' : ` The ${denials} permission ${denials === 1 ? 'denial on Evidence was a rule refusing a call' : 'denials on Evidence were rules refusing calls'}, not a prompt you answered, so ${denials === 1 ? 'it is' : 'they are'} not counted here.`
    return `${counts}${denied} ${act}`
  },
  sourceHeading(label: string, score: number): string {
    return `Where ${label} ${score} comes from:`
  },
  /** Success, when more than the logs decided: "110 tasks: 30 by your own marks, 79 by the logs, 1 by the judge." */
  settledLine(n: number, by: { mark: number; logs: number; judge: number }): string {
    const parts = [[by.mark, 'by your own marks'], [by.logs, 'by the logs'], [by.judge, 'by the judge']] as const
    return `${n} ${n === 1 ? 'task' : 'tasks'}: ${parts.filter(([k]) => k > 0).map(([k, who]) => `${k} ${who}`).join(', ')}.`
  },
  /** "26 tasks, counted from your logs" or "… and read by the judge" */
  sourceLine(n: number, trustWord: string): string {
    // plain words, never a bare trust word: the AI parts say the judge read them, a rough judge says rough
    const ai = trustWord.includes('AI')
    const rough = trustWord.includes('rough')
    const how = !ai ? 'counted from your logs'
      : trustWord.startsWith('AI-judged') ? `read by the judge${rough ? ', which is still rough' : ''}`
        : `counted from your logs and read by the judge${rough ? ', which is still rough' : ''}`
    return `${n} ${n === 1 ? 'task' : 'tasks'}, ${how}.`
  },
  notEnoughData: 'Not enough recorded data yet.',
  emptyTitle: 'Not scored yet.',
  emptyBody(neededTotal: number | null, finishedTotal: number | null): string {
    const needed = neededTotal ?? MIN_FINISHED_TASKS
    const start = `Scores start after ${needed} tasks with an end.`
    return finishedTotal === null ? start : `${start} You have ${finishedTotal}.`
  },
  notCounted: 'not counted in the score yet',
  headline(composite: number, grade: string | null, usual: number | null, weakest: string | null): string {
    const rounded = Math.round(composite)
    let text = grade !== null ? `${rounded}, ${ScoreHold.withArticle(grade)}` : `${rounded}`
    if (usual !== null) {
      const diff = rounded - Math.round(usual)
      if (diff > 0) text += `, and ${diff} ${diff === 1 ? 'point' : 'points'} above your usual ${Math.round(usual)}`
      else if (diff < 0) text += `, and ${Math.abs(diff)} ${diff === -1 ? 'point' : 'points'} below your usual ${Math.round(usual)}`
      else text += `, level with your usual ${Math.round(usual)}`
    }
    text += '.'
    text += weakest !== null ? ` ${weakest} is holding you back.` : ' Every area that counts in the score is 70 or above.'
    return text
  },
  subLine(inScope: number, earlyEstimate: boolean): string {
    return earlyEstimate ? `Early estimate: ${inScope} tasks.` : `Based on ${inScope} tasks.`
  },
}
