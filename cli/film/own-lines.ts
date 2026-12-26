const N = '(?:under )?[\\d.,]+[kM%]?(?: min| hours| minutes)?'
const DAY = '[A-Z][a-z]{2} \\d{1,2}(?:, \\d{2}:\\d{2})?'
const LONG_DAY = '\\d{1,2}(?: [A-Z][a-z]+)?(?: \\d{4})?'
const NAME = '(.+?)'

/**
 * Every line that `film` writes by itself, with # for a figure, @ for a day and * for the project's name. A spec runs the
 * story makers and fails when one of their lines is missing here.
 */
const LINES = [
  // titles, the line under them, and labels
  'Detours in *', 'Repeated mistakes in *', 'Tokens that counted in *', '~, # tasks?', '~ to ~, # tasks?', '@', '#', '# times', 'Goal #', 'Row #', 'Part #', 'Other',
  // units
  '1 (?:red )?dot = 1 minute', '1 circle = 1 (?:detour|mistake)(?:, 1 dot = 1 (?:minute|time))?', '1 dot = 1% of the (?:output tokens|tokens|times)(?:, # of # tasks had tokens recorded)?(?: · no trace is not waste: the log does not say)?',
  'a detour: work you had to correct', "the agent's memory was cut to a summary", 'minutes', 'steps', 'times', 'output tokens',
  // headings
  'The largest detours', 'One detour, start to end', 'Work on your request', 'The work goes off', 'Time off the plan', 'Context was cut here', 'Back on plan', 'The detour ends', 'Every detour found', 'Time spent on detours',
  'Tokens in the detours', 'Detours inside all work', 'Mistakes that came back', 'What kept going wrong', 'How the steps ended', 'Mistakes inside all steps', 'What the output led to', 'Goals with proven output', 'Where the known waste was',
  // labels of shares and columns
  'Earlier text, read again', 'Stored to read again', 'Written by the model', 'Other input', 'Traced to a result', 'No trace to a result', 'Known waste', 'Steps that failed', 'Same thing again', 'Written, then redone', 'Ended by a correction', 'Started, then dropped',
  'Failed', 'Tool error', 'Blocked by a check', 'Permission denied',
  // under the figures
  'detours, each with a correction from you', 'detours you corrected, # with a time', 'of work in # detours?', '# before the correction, # after it', 'tokens in # detours?', 'of # of active work', 'mistakes?, each in 2 or more tasks', 'mistake in 2 or more tasks',
  'times a repeated mistake happened', 'of # steps?', 'went into the failed steps alone', 'tokens the model wrote for the failed steps alone', 'times a step failed that had failed before', 'of # output tokens traced to a commit, passing tests or your approval',
  'known waste. No trace is not waste: the log does not say',
  // the text under the player
  '@(?: to @)?(?:, \\d{4})?(?: to @, \\d{4})?, # tasks? in *', '@(?: to @)?(?:, \\d{4})?(?: to @, \\d{4})?, # tasks? in *, # with output tokens recorded',
  'A detour runs from a request, past the correction you typed, until work is back on plan: your next prompt that is no correction, or the end of that task', 'Corrections in a row are one detour',
  'Not all of its work was wasted, and the part after the correction holds anything else you asked for in the same message', 'Only corrections in English, in common words, are found',
  'Time leaves out waiting for you and silences over 5 minutes; a detour under a minute shows as 1 dot', '# detours? could not be timed', 'Context size was not measured for # of the # shown; where those stand on their line is a guess',
  'Tokens were measured in # of #', 'Where a detour was the last work of its session, the dots after it only finish the line',
  'Under 1% and not drawn: (?:(?:earlier text, read again|stored to read again|written by the model|other input|traced to a result|no trace to a result|known waste|failed|tool error|blocked by a check|permission denied)(?:, )?)+',
  'Not measured: money', 'Not measured: what caused them, and money', 'A mistake counts when the same step went wrong in 2 or more tasks; one-time mistakes are left out', 'Steps of one tool that went wrong in the same way have one name here',
  'Time and tokens of the failed steps alone: what it took to repair them is not in it', 'Only what the model wrote is counted, not the context it read again',
  'Traced: the log links the output to a commit, passing tests or your approval that stood', 'No trace is not waste: the log does not say', '# tokens on other topics are left out',
].map((line) => new RegExp(`^${line.replaceAll('*', NAME).replaceAll('#', N).replaceAll('@', DAY).replaceAll('~', LONG_DAY)}\\.?$`))

/** Tells the lines the tool wrote from the ones a person changed. */
export class OwnLines {
  /** the project's name in it, or '' when it has none; null when a person wrote the line */
  static name(line: string): string | null {
    for (const shape of LINES) {
      const m = shape.exec(line)
      if (m) return m[1] ?? ''
    }
    return null
  }

  /** a text as its sentences, so a changed one is told from its neighbours */
  static sentences(text: string): string[] {
    return text.split(/(?<=[.!?])\s+/).filter((s) => s !== '')
  }
}
