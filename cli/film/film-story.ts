/**
 * A film story: what the film shows, in order. `film <case> --init` drafts one from the logs, the user may edit it,
 * and the player draws it. Plain JSON, so a story about anything (not only logs) can be written by hand.
 */
export interface FilmStory {
  v: 1
  title: string
  /** 'logs': figures measured from the event log; 'own': typed by the user; 'sample': made up, and the film says "Sample data" */
  source: 'logs' | 'own' | 'sample'
  /** what the figures cover: dates, how many tasks, what is left out. Shown under the player, never on the film */
  covers: string
  /** the dates the film covers, e.g. "15 to 23 December, 68 tasks". When set, the title and this line are drawn on the opening frame and under the last scene */
  period?: string
  /** every text in this story that came from the user's prompts, word for word; `--captions off` removes each wherever it stands */
  logText?: string[]
  colors?: Partial<Record<'page' | 'ink' | 'muted' | 'good' | 'bad' | 'accent' | 'neutral', string>>
  scenes: FilmScene[]
}

export interface SceneText {
  /** 2 to 5 words saying what is happening */
  heading: string
  /** what one mark stands for, e.g. "1 dot = 1 minute"; the player fills it in when absent */
  unit?: string
  figure?: { value: string; sub: string }
  /** seconds this scene holds its finished picture; the player has a default */
  hold?: number
}

/** a range stays a range; `high` absent means one measured figure */
export interface Amount { low: number; high?: number }

export type FilmScene = PathScene | CountScene | GridScene | SplitScene | ColumnsScene | FieldScene

/** lines of work, each leaving its line on a detour and coming back; the first row is told slowly, close up */
export interface PathScene extends SceneText {
  kind: 'path'
  rows: PathRow[]
  /** headings of the close-up on row one, in order; any may be left out */
  opening?: { start?: SceneText; marker?: SceneText; leave?: SceneText; away?: SceneText; drop?: SceneText; back?: SceneText }
}
export interface PathRow {
  label: string
  /** length of the detour; one red dot each */
  minutes: number
  /** size of the context at each point of the line, evenly spaced; empty when not measured */
  context: number[]
  /** where the detour starts and ends, as shares 0 to 1 of the line */
  from: number
  to: number
  caption?: string
  /** a rule or instruction, drawn as a blue bar before the detour or after it */
  marker?: { text: string; when: 'before' | 'after' }
}
/** one circle per case; those with a size are filled with that many dots, the others stay hollow */
export interface CountScene extends SceneText { kind: 'count'; total: number; sizes: number[] }
/** a square of dots: solid up to low, light up to high */
export interface GridScene extends SceneText { kind: 'grid'; amount: Amount; noun: string }
/** 100 dots split into named shares that sum to 100 */
export interface SplitScene extends SceneText { kind: 'split'; parts: { label: string; percent: number; tone: Tone }[] }
export interface ColumnsScene extends SceneText { kind: 'columns'; columns: { label: string; amount: Amount; text: string; tone?: Tone }[]; noun?: string }
/** the part inside the whole, as dots in a sea of dots; both cover the same period and the same kind of work. `low` is known, `high` is possible: what lies between is drawn as not known, never as the part */
export interface FieldScene extends SceneText { kind: 'field'; part: Amount; whole: number; noun: string }
export type Tone = 'good' | 'bad' | 'accent' | 'neutral'
