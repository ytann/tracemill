export type OverviewSubTab = 'attention' | 'stages' | 'next' | 'paths'

const MODE_SHORT_NAMES: Record<string, string> = {
  loop: 'Repeated failing step',
  rework: 'Redone work',
  cost: 'Spent a lot for little',
  syntax_edit: 'Syntax errors in edits',
  permission_denial: 'Permission denial',
  hook_block: 'Hook block',
  tool_error: 'Tool error',
  wrong_file: 'Trouble after a reset',
}

export class OverviewWords {
  /** what fixing a row would save: the time it lost and its tokens; each says not measured when it was not */
  static saves(lost: string | null, tokens: string | null): string {
    if (lost === null && tokens === null) return 'Savings not measured'
    if (lost === null) return `Could save ${tokens} tokens; time not measured`
    if (tokens === null) return `Could save up to ${lost}; tokens are logged per reply, not per step`
    return `Could save up to ${lost} and ${tokens} tokens`
  }

  /** what a stop-after-two-failures rule could save: only the failed runs after the second (RetrySavings) */
  static retrySaves(saved: string | null): string {
    return saved === null
      ? 'No task failed more than twice at one step, so a stop-after-two rule saves no time here yet'
      : `Could save ${saved}: the failed runs after the second in each task`
  }

  /** the fix for a broken built-in rule: one line to add to CLAUDE.md */
  static readonly RULE_FIX: Record<string, string> = {
    'read-before-edit': 'add to your rules file: read a file before you edit it',
    'test-before-commit': 'add to your rules file: run the tests before each commit',
    'stop-after-two-failures': 'add to your rules file: after two failures in a row, stop and ask',
  }

  /** "the last 7 days", but "all history" without "the" */
  static inPeriod(label: string): string {
    return label.startsWith('last ') ? `the ${label}` : label
  }

  static readonly NO_SCORE = 'Your sessions are recorded. More tasks will firm up your score.'
  /** the page as plain text, to paste into a chat with an AI or a note */
  static readonly COPY_LLM = 'Copy as text for an AI chat'
  static readonly COPIED = 'Copied'
  static readonly DOWNLOAD_MD = 'Download .md'
  static readonly DOWNLOAD_CSV = 'Steps as CSV'
  static readonly DOWNLOAD_XES = 'Steps for process-mining tools (XES)'
  static readonly KPI_HINT = 'Click a number to see what is behind it.'
  static readonly RADAR_HEADING = 'Score by area'
  static readonly RADAR_LINK = 'Open the score ›'
  static readonly DEEPER_HEADING = 'Go deeper'
  static readonly ABOUT_THE_SAME = 'about the same'
  static readonly NOT_READ = 'Your scores could not be read.'
  static readonly PROBLEMS_NOT_READ = 'Not read. See the note at the top of the page.'
  static readonly EMPTY_ATTENTION = 'No recurring failure modes in the selected sessions.'
  static readonly EMPTY_STAGES = 'No active stage time recorded in the selected sessions.'
  static readonly EMPTY_NEXT = 'No fix options are available for the selected sessions yet.'
  static readonly EMPTY_PATHS = 'No stage paths recorded in the selected sessions.'

  static readonly SUB_TABS: Array<{ id: OverviewSubTab; label: string }> = [
    { id: 'attention', label: 'Needs attention' },
    { id: 'stages', label: 'Time by stage' },
    { id: 'next', label: 'What to do next' },
    { id: 'paths', label: 'Task paths' },
  ]

  static readonly DEEPER_LINKS: Array<{ title: string; subtitle: string; href: string }> = [
    { title: 'Score ›', subtitle: 'How well it went, by area', href: '#score' },
    { title: 'Evidence ›', subtitle: 'Every problem step, with proof', href: '#problems/evidence' },
    { title: 'Mistakes ›', subtitle: 'Fixes to try, with the reason', href: '#problems/mistakes' },
    { title: 'Files ›', subtitle: 'Files that cause the most trouble', href: '#problems/files' },
    { title: 'Tasks ›', subtitle: 'Every step, in order', href: '#work/tasks' },
  ]

  static readonly BLOCK_MEANING: Record<string, string> = {
    'overview.headline': 'Summarizes your overall harness score and the main issue holding it back.',
    'overview.kpis': 'Five headline counts for this project; click any number to see the steps behind it.',
    'overview.attention': 'Shows the top recurring failure modes ordered by time lost so you know what to fix first.',
    'overview.stages': 'Shows how active agent time split across stages, leaving out long idle gaps.',
    'overview.next': 'Lists the highest-ranked practical fixes drawn from your recorded failure modes.',
    'overview.paths': 'Highlights the most common stage paths tasks took across the selected sessions.',
    'overview.radar': 'Compares your score across six areas, showing which areas are strongest and weakest.',
    'overview.deeper': 'Links directly to the detailed Score, Evidence, Mistakes, Files and Tasks pages.',
  }

  static modeName(id: string, fallback: string): string {
    return MODE_SHORT_NAMES[id] ?? fallback.replace(/\s*\([^)]*\)\s*$/, '').trim()
  }

  static headline(score: number, delta: number | null, topIssue: string | null): string {
    let lead = `Your harness scores ${score} out of 100.`
    if (delta !== null && delta > 0) lead = `Your harness scores ${score} out of 100, up ${delta}.`
    else if (delta !== null && delta < 0) lead = `Your harness scores ${score} out of 100, down ${Math.abs(delta)}.`
    return topIssue ? `${lead} ${topIssue} is what holds it back most.` : lead
  }

  static sessionsTrend(sessions: number): string {
    return `in ${sessions} ${sessions === 1 ? 'session' : 'sessions'}`
  }

  static scoreTrend(delta: number | null): { trend: string; tone: 'good' | 'bad' | 'neutral' } {
    if (delta === null || delta === 0) return { trend: OverviewWords.ABOUT_THE_SAME, tone: 'neutral' }
    if (delta > 0) return { trend: `▲ ${delta} above your usual`, tone: 'good' }
    return { trend: `▼ ${Math.abs(delta)} below your usual`, tone: 'bad' }
  }

  static correctionsTrend(delta: number | null): { trend: string; tone: 'good' | 'bad' | 'neutral' } {
    if (delta === null || delta === 0) return { trend: OverviewWords.ABOUT_THE_SAME, tone: 'neutral' }
    if (delta < 0) return { trend: `${Math.abs(delta)} fewer than usual`, tone: 'good' }
    return { trend: `${delta} more than usual`, tone: 'bad' }
  }

  static failRateTrend(delta: number | null): { trend: string; tone: 'good' | 'bad' | 'neutral' } {
    if (delta === null || delta === 0) return { trend: OverviewWords.ABOUT_THE_SAME, tone: 'neutral' }
    if (delta > 0) return { trend: `${delta} points up`, tone: 'bad' }
    return { trend: `${Math.abs(delta)} points down`, tone: 'good' }
  }

  static tokensTrend(current: number, usual: number | null | undefined): { trend: string; tone: 'good' | 'bad' | 'neutral' } {
    if (usual === null || usual === undefined || usual <= 0) return { trend: OverviewWords.ABOUT_THE_SAME, tone: 'neutral' }
    const pct = Math.round(((current - usual) / usual) * 100)
    if (Math.abs(pct) < 5) return { trend: OverviewWords.ABOUT_THE_SAME, tone: 'neutral' }
    return pct < 0
      ? { trend: `${Math.abs(pct)}% lower than usual`, tone: 'good' }
      : { trend: `${pct}% higher than usual`, tone: 'bad' }
  }

  static axesScoredNote(scored: number, total: number): string {
    return `${scored} of ${total} axes scored`
  }
}
