import type { ProcessEvent } from '../../hooks/process/event'
import { MachineText } from '../../hooks/process/analysis/machine-text'

const BLAME = /^\s*(?:no|nope)\b(?! (?:need|problem|worries|rush|push|major))|\bnot what i\b|\b(?:is|are|was|it'?s|that'?s|this is|you'?re)\s+(?:(?:just|still|completely|all|so|very|really)\s+)*(?:wrong|incorrect|not (?:good|right|correct|it|working))\b|\bi said\b|\bi (?:\w+ )?hate\b|\b(?:undo|revert)\b|\bfix this\b|\b(?:doesn'?t|does not|didn'?t|did not) work\b|\bshould(?:n'?t| not) have\b/i
const CHANGED_MIND = /\bchanged? my mind\b|\bon second thoughts?\b|\bi'?d rather\b|\b(?:actually|instead),? (?:let'?s|i want|i would like|i'?d like|we (?:want|need))\b|\blet'?s\b.{0,80}\binstead\b|\bchange (?:of|the) (?:plan|scope)\b/i
const TOO = /\b(?:is|are|looks?|feels?|sounds?) (?:\w+ )?too \w+/i
/** "use a map instead" turns the work down; "fix the label and render mp4 instead" builds on it */
const INSTEAD = /^\s*(?:please )?(?:use|put|do|make|try|go with|take)\b[^?]*\binstead\b(?! of)/i
const PRAISE = /\b(?:looks? (?:good|right|great|fine|nice)|lgtm|perfect|great|love it|(?:it|that|this) works|approved?|accept(?:ed)?|well done|commit|merge|publish|ship)\b/i
const BARE_YES = /^\s*(?:(?:yes|yep|yeah|y|ok|okay|good|nice|thanks|thank you|please|sure)[\s,.!]*)+$/i

/** a note Claude Code puts before a summary when a session goes on */
const SUMMARY_NOTE = /^\s*(?:<[^>]*\/>\s*)+The summarized conversation/

/** Reads what a person's prompt says about the work before it. When it is not clear, it says nothing, so the work is kept. */
export class PromptReader {
  static isPerson(e: ProcessEvent): boolean {
    return e.event_type === 'user_prompt' && e.actor.kind === 'main' && !MachineText.is(e.intent) && !SUMMARY_NOTE.test(e.intent)
  }

  /** the person turned the work down; a new wish, a question or an added condition is not that */
  static rejects(e: ProcessEvent): boolean {
    if (e.prompt_tag !== 'correction' || !PromptReader.isPerson(e) || PromptReader.newWish(e)) return false
    return BLAME.test(e.intent) || TOO.test(e.intent) || INSTEAD.test(e.intent)
  }

  /** the person wants something else now: not the model's waste */
  static newWish(e: ProcessEvent): boolean {
    return PromptReader.isPerson(e) && CHANGED_MIND.test(e.intent) && !/\bnot what i\b|\bi said\b|\bwrong\b|\bhate\b/i.test(e.intent)
  }

  /** 'said' when the prompt speaks well of the result, 'yes' for a bare yes; "go" and "continue" ask for more, they judge nothing */
  static accepts(e: ProcessEvent): 'said' | 'yes' | null {
    if (e.prompt_tag !== 'approval' || !PromptReader.isPerson(e)) return null
    if (PRAISE.test(e.intent)) return 'said'
    return BARE_YES.test(e.intent) ? 'yes' : null
  }
}
