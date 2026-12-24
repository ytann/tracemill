import { homedir } from 'node:os'
import { join } from 'node:path'

import type { Proposal } from '../hooks/process/analysis/proposals'
import type { FileStore } from '../hooks/process/file-store'
import type { InstallLog } from './installs/install-log'
import { RuleTarget } from './rule-target'
import { Undoer } from './installs/undoer'

export interface WriteResult { ok: boolean; message: string }

const HEADING = '## Process tracking guardrails'
const TEXT_MAX = 500
const TARGETS = ['~/.claude/CLAUDE.md', '~/.claude/skills/softdev/SKILL.md', RuleTarget.AGY]

/** Appends an approved guardrail to a proposal's target file. Nothing else is written. */
export class ProposalWriter {
  private readonly files: FileStore

  constructor(files: FileStore, private readonly log?: InstallLog) {
    this.files = files
  }

  async apply(p: Proposal, approvedText: string, confirm: string): Promise<WriteResult> {
    if (confirm !== `APPLY ${p.id}`) return ProposalWriter.refuse('confirmation does not match')
    if (!TARGETS.includes(p.target)) return ProposalWriter.refuse('target not allowed')
    const invalid = ProposalWriter.invalid(approvedText)
    if (invalid !== null) return ProposalWriter.refuse(invalid)
    const path = join(homedir(), p.target.slice(2))
    const current = await this.files.read(path)
    if (current === null) return ProposalWriter.refuse('target missing')
    const newline = current !== '' && !current.endsWith('\n') ? '\n' : ''
    const heading = ProposalWriter.hasHeading(current) ? '' : `\n${HEADING}\n`
    const bullet = `- ${approvedText}`
    const added = `${newline}${heading}\n${bullet}\n`
    const write = (): Promise<void> => this.files.append(path, added)
    if (this.log === undefined) await write()
    else await this.log.around({ kind: 'text', id: p.id, path, added, bullet, heading: HEADING, before: Undoer.hash(current), twin: current.split(/\r?\n/).includes(bullet) }, write)
    return { ok: true, message: `applied to ${p.target}` }
  }

  private static invalid(text: string): string | null {
    if (text.trim() === '') return 'approved text is empty'
    if (Array.from(text).length > TEXT_MAX) return `approved text is over ${TEXT_MAX} characters`
    if (/[\r\n]/.test(text)) return 'approved text must be one line'
    if (text.includes('```') || text.includes('~~~')) return 'approved text has a code fence'
    if (text.split('\n').some((line) => line.trimStart().startsWith('#'))) return 'approved text has a heading line'
    return null
  }

  private static hasHeading(text: string): boolean {
    return text.split('\n').some((line) => line.trim() === HEADING)
  }

  private static refuse(message: string): WriteResult {
    return { ok: false, message }
  }
}
