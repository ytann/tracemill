import { MachineText } from '../../../hooks/process/analysis/machine-text'
import type { ProcessEvent } from '../../../hooks/process/event'

/** a paste is not the person's own words */
const PASTED = /<pasted_content|<artifact-content|<bash-input>/i
/** an answer that agrees: a "don't" or a "why" after it is a next step, not a complaint */
const AGREES = /^\s*(yes|yep|yeah|ok|okay|sure|good|great|perfect|agreed|i approve|approved|i see|that makes)\b/i
const REFUSES = /^\s*(no|nope|nah)\b(?!\s*,?\s*(problem|need|worries|push|more|it is part))/i
const BLAMES = [
  /\byou\s+(?:did\s?n[o']?t|forgot|missed|ignored|broke|skipped|have\s?n[o']?t|never)\b/i,
  // "why does it ..." asks how the product works; "why did you ..." is about the work
  /\bwhy\s+(?:are|did|didn'?t|do|have|haven'?t|would)\s+(?:you|i)\b/i,
  /\b(?:i\s+(?:said|told you|already (?:said|asked|told))|i asked (?:you )?(?:for|to)|not what i|that'?s not|undo (?:it|this|that)|revert|put it back|fix this)\b/i,
  /\b(?:do(?:es)?|did|is|are)(?:\s+not|n'?t)\s+(?:work|working|good|right|match)\b/i,
  /\b(?:nothing (?:happened|like)|still (?:wrong|broken|not|fails?|failing|drops?|shows?)|i hate|really hate|not good)\b/i,
  /\b(?:is|are|looks?|feels?|was)\s+(?:\w+\s+){0,3}?(?:wrong|broken|bad|ugly|fake|blank|worse|too much|too loud)\b/i,
]

/**
 * Whether a prompt tagged as a correction says that the work was off. The tag alone is loose: it fires on any "don't" or "instead".
 * Known shapes in English only, so it misses some; it never reads anything but the prompt.
 */
export class CorrectionCheck {
  static is(e: ProcessEvent): boolean {
    return e.event_type === 'user_prompt' && e.prompt_tag === 'correction' && !MachineText.is(e.intent) && CorrectionCheck.saysWrong(e.intent)
  }

  static saysWrong(text: string): boolean {
    const own = text.split(PASTED)[0]!
    if (REFUSES.test(own)) return true
    return !AGREES.test(own) && BLAMES.some((shape) => shape.test(own))
  }
}
