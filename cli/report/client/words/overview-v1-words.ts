/** Wording for the Overview v1 rework: question, loop headline, process strip, live judge. */
export const OVERVIEW_V1_WORDS = {
  question: 'How is my agent doing?',
  /** score at or above these reads as well, or fairly */
  /** whole: the reader picked part of the project, and the score is still that of all of it */
  answer(score: number, usual: number | null, whole = false): string {
    const lead = `${score >= 80 ? 'Doing well' : score >= 60 ? 'Doing fairly' : 'Not doing well'}${whole ? ' across the whole project' : ''}`
    if (usual === null) return `${lead}.`
    const diff = score - usual
    if (diff === 0) return `${lead}, level with your usual.`
    return `${lead}, ${Math.abs(diff)} ${Math.abs(diff) === 1 ? 'point' : 'points'} ${diff > 0 ? 'above' : 'below'} your usual.`
  },
  /** how many rows the must-fix list shows */
  toFix(n: number): string {
    return n === 0 ? 'No repeated mistake to fix.' : `${['One thing', 'Two things', 'Three things'][n - 1]} to fix first.`
  },
  howTitle: 'How this is worked out',
  numbers: {
    score(usual: number | null, early: boolean, tasks: number | null, heldBy: string | null, whole = false): string {
      return ['score out of 100', whole ? 'for the whole project' : '', usual === null ? '' : `usual ${usual}`, early ? 'early estimate' : '', tasks === null ? '' : `from ${tasks} ${tasks === 1 ? 'task' : 'tasks'} only`, heldBy === null ? '' : `grade held back by ${heldBy}`].filter(Boolean).join(', ')
    },
    scoreHint: 'How the work was done, not whether the result is right. From six parts, out of 100.',
    usualHint: 'The middle of your per-session scores in this project.',
    lost: 'lost to repeated mistakes',
    lostNewest: (steps: number): string => `lost to repeated mistakes, in the newest ${steps.toLocaleString('en-US')} steps`,
    lostHint: 'Time of every step that a mistake pattern flagged.',
    tokens: 'tokens per finished task; lost tokens not measured',
    tokensHint: 'All output tokens, divided by the finished tasks. Tokens are logged per reply, not per step.',
    tasks: 'tasks finished, of those you asked for',
    tasksHint: 'Ended in a commit or passing test, with no correction from you.',
  },
  mustFix: {
    title: 'Must fix',
    copy: 'Copy the fix',
    copied: 'Copied',
    see: 'See the fix ›',
    /** newest: the steps kept, when some flagged ones are not among them */
    lost(duration: string | null, newest: number | null): string {
      const text = duration === null ? 'time lost not measured' : `${duration} lost`
      return newest === null ? text : `${text} in the newest ${newest.toLocaleString('en-US')} steps`
    },
    lostHint: 'Time of every step this mistake flagged.',
    ruleHint: 'Tasks where this rule was broken, of the tasks it applies to.',
    steps: (n: number): string => `${n.toLocaleString('en-US')} ${n === 1 ? 'step' : 'steps'}`,
    rule: (name: string): string => `Rule broken: ${name.charAt(0).toLowerCase()}${name.slice(1)}`,
    ruleTasks: (broken: number, applies: number): string => `${broken} of ${applies} tasks`,
  },
  flowNote: 'Bigger dot: more often. Red arc: it went back.',
  export: 'Take this page with you',
  backHint(from: string, to: string): string {
    return from === 'Fixes' && to === 'Runs tests' ? 'How often the agent went back from fixing to testing.' : `How often the agent went back from “${from}” to “${to}”.`
  },
  stepHint: 'The average time of one step of this kind.',
  meaning: {
    flow: 'The steps the agent takes in order, with arcs where it went back. Built from the recorded events.',
    live: 'The answers of the judge so far, one dot per checked step, and whether it has been tested against your marks.',
  },
  loopHeadline(composite: number, loop: string): string {
    return `${composite} out of 100. Most of its time goes to one loop: ${loop}.`
  },
  /** loop phrase when the band covers Edits code, Runs tests and Fixes */
  testLoop: 'test, fix, test again',
  calls: {
    meaning: 'Every recorded tool call, one dot each in the order they ran, coloured by its recorded result.',
    title: 'Every tool call',
    hint: 'One dot is one tool call. Red means it failed.',
    sub(shown: number, total: number, failed: number, none: number): string {
      const n = (x: number): string => x.toLocaleString('en-US')
      const calls = shown < total ? `latest ${n(shown)} of ${n(total)} calls, in the order they ran · ${n(failed)} of all ${n(total)} failed` : `${n(total)} ${total === 1 ? 'call' : 'calls'} in the order they ran · ${n(failed)} failed`
      return none > 0 ? `${calls} · ${n(none)} with no result` : calls
    },
    aria: (ok: number, fail: number, none: number): string => `Tool calls: ${ok} passed, ${fail} failed, ${none} with no result`,
    line: (clock: string, tool: string, target: string): string => [clock, tool, target].filter(Boolean).join('   '),
    result(r: 'ok' | 'fail' | 'none', passed: number | null, failed: number | null): string {
      if (r === 'none') return 'no result recorded'
      if (passed !== null && failed !== null) return r === 'fail' ? `failed: ${failed} of ${passed + failed} tests` : `passed: ${passed} of ${passed + failed} tests`
      return r === 'fail' ? 'failed' : 'passed'
    },
  },
  /** the thin grey curve: a forward step that jumps over the steps between */
  skipNote(pairs: string[]): string {
    return `The thin grey curve goes forward: ${pairs.join(', ')}, skipping the steps between.`
  },
  stripTitle: 'What your agent actually does',
  stripSub: 'Each dot is one kind of step, in the order work happens.',
  stripAria: 'Process strip: the steps the agent takes, with arcs for going back',
  follows(step: string): string {
    return `usually after ${step}`
  },
  /** under a red dot: what made it red */
  whyRed(failed: number, wentBack: number, sharePct: number | null): string {
    const parts: string[] = []
    if (failed === 0 && wentBack === 0 && sharePct !== null) parts.push(`a large share: ${sharePct}% of the agent's step time`)
    if (failed > 0) parts.push(`${failed} failed`)
    if (wentBack > 0) parts.push(`went back ${wentBack} ${wentBack === 1 ? 'time' : 'times'}`)
    return parts.join(' · ')
  },
  noTime: 'not recorded',
  /** You ask is your time, so it has no share of the agent's step time */
  yourTime: 'your time',
  stepMeta(count: number, avg: string | null): string {
    return avg === null ? `${count} ${count === 1 ? 'time' : 'times'}` : `${count} · ${avg} each`
  },
  /** sharePct null: your time (You ask), not part of the agent's step time */
  stepAria(label: string, count: number, avg: string | null, sharePct: number | null, failed: number): string {
    const times = `${count} ${count === 1 ? 'time' : 'times'}`
    if (avg === null) return `${label}: ${times}, time not recorded, ${failed} failed`
    return `${label}: ${times}, about ${avg} each, ${sharePct === null ? "your time, not the agent's" : `${sharePct}% of the agent's step time`}, ${failed} failed`
  },
  /** recorded false: no time was recorded; sharePct null with time recorded: your time */
  tipBody(count: number, sharePct: number | null, failed: number, recorded = true): string {
    const share = !recorded ? 'time not recorded' : sharePct === null ? "your time, not the agent's" : `${sharePct}% of the agent's step time`
    return `${count} ${count === 1 ? 'time' : 'times'}, ${share}, ${failed} failed`
  },
  arcLabel(count: number): string {
    return `${count} ${count === 1 ? 'time' : 'times'}`
  },
  openFlow: 'Open the full flow ›',
  /** go-backs too small to draw on the strip; Work draws every one */
  hiddenBacks(n: number): string {
    return `${n} smaller ${n === 1 ? 'go-back is' : 'go-backs are'} left out here.`
  },
  tableSummary: 'Show as a table',
  tableStepHead: ['Step', 'Times', 'Average', "Share of the agent's step time", 'Failed'],
  tableBackHead: ['Went back from', 'To', 'Times'],
  tableBackTitle: 'Going back',
  live: {
    title: 'Judge, live',
    sub: 'Each dot is one checked step. It fills as answers come in.',
    none: 'No steps checked yet.',
    aria(yes: number, no: number, unsure: number): string {
      return `Judge answers: ${yes} yes, ${no} no, ${unsure} unsure`
    },
    counts(yes: number, no: number, unsure: number): string {
      return `${yes} yes · ${no} no · ${unsure} unsure`
    },
    untested: 'Not tested against your marks yet ›',
    passed: 'Tested against your marks, it agrees ›',
    failed: 'Tested against your marks, it often disagrees ›',
    unknown: 'Trust not measured yet ›',
  },
} as const
