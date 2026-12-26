import type { ProcessEvent } from '../../../hooks/process/event'
import type { FilmStory } from '../film-story'

export type StorySource = Extract<FilmStory['source'], 'logs' | 'sample'>

/** what a story maker gives back: a story, or one sentence saying why there is none */
export type StoryDraft = { story: FilmStory; unnamed?: UnnamedGoal[] } | { story: null; reason: string }

/** a goal that has only the words of a prompt for a name: told in the command's output, never on the film */
export interface UnnamedGoal { label: string; words: string }

export interface StoryInput {
  caseName: string
  /** each step once: see StoryLog.once */
  events: ProcessEvent[]
  source: StorySource
}

/** a film with fewer dots than this in what it is about tells nothing */
export const FEWEST_DOTS = 5
