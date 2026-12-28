import { createHash } from 'node:crypto'

import { UNSEEN_REPEATS } from '../score/repeated-steps'
import type { ScoreResult } from '../score/score-result'
import type { ReportData } from './report-data'

type Scores = Pick<ReportData, 'score' | 'scoresByMode' | 'scoresByScope' | 'usualScore' | 'scoreExtras'>

/** every score of a report as text to compare: what the page shows and one digest over all scopes. Who decided (`settled`) and how many tasks were confirmed (`confirmation`) are left out: they say how, not how much. The letter is left out too: whether it is given is a rule of its own, counted in `held`. So is the note about repeats the log cannot show: it changes no number. */
export class ScoreNumbers {
  static of(data: Scores): { composite: number | null; success: (number | null)[]; digest: string; results: number; held: number } {
    const success = data.score?.axes.find((a) => a.axis === 'success')
    let results = 0
    let held = 0
    const text = JSON.stringify([data.score, data.scoresByMode, data.scoresByScope, data.usualScore, data.scoreExtras], (key, value) => {
      if (key === 'gradeHeld') held++
      if (key === 'settled' || key === 'confirmation' || key === 'grade' || key === 'gradeHeld') return undefined
      if (key === 'notes' && Array.isArray(value)) return value.filter((n) => !String(n).startsWith('No grade:') && !String(n).startsWith(UNSEEN_REPEATS))
      if (key === 'composite') results++
      return value
    })
    return { composite: (data.score as ScoreResult).composite, success: [success?.raw ?? null, success?.score ?? null, success?.n ?? null], digest: createHash('sha256').update(text).digest('hex').slice(0, 16), results, held }
  }
}
