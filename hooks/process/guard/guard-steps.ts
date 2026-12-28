import { EventLine } from '../event'
import { ShellChain, type ShellPart } from '../shell-chain'
import type { GuardCall } from './guard-history'

/** words in front of the command that is really run: `timeout 60 bun test`, `then git commit` */
const WRAPPERS = /^(?:(?:then|do|else|if|while|!|\{|time|command|exec|nohup)\s+|[A-Za-z_]\w*=\S*\s+|timeout\s+(?:-[ks]\s+\S+\s+|-\S+\s+)*\d+(?:\.\d+)?[smhd]?\s+)+/
const MODULE = /^(?:python[\d.]*|uv\s+run|poetry\s+run)\s+(?:-m\s+)?(?=pytest\b)/
const SCRIPT = /^(bun|npm)\s+run\s+(?=test(?:\s|$))/

/** `hidden`: the result of the chain does not say how this step went: `! bun test` turns it round, `bun test &` does not wait for it */
export interface GuardStep { step: Omit<GuardCall, 'ok'>; before: string; hidden?: 'turned' | 'background' }

/** git's own options before its command: `git -C dir commit`, `git --no-pager commit` */
const GIT_OPTIONS = /(\bgit)(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))+(?=\s)/

/** the steps of one live call: a shell chain gives one per command, any other tool gives one */
export class GuardSteps {
  static of(tool: string, input: unknown): GuardStep[] {
    const fields = typeof input === 'object' && input !== null ? input as Record<string, unknown> : {}
    if (tool !== 'Bash' || typeof fields.command !== 'string') {
      const path = [fields.file_path, fields.notebook_path].find((p): p is string => typeof p === 'string' && p !== '')
      return [{ step: { tool, head: '', sub: '', files: path === undefined ? [] : [path] }, before: '' }]
    }
    return ShellChain.parts(fields.command)
      .map((p) => ({ text: GuardSteps.plain(p.text), before: p.before, hidden: GuardSteps.hidden(p) }))
      .map((p) => ({ step: { tool, head: EventLine.commandHead(p.text), sub: EventLine.commandSub(p.text), files: [] }, before: p.before, ...(p.hidden === null ? {} : { hidden: p.hidden }) }))
      .filter((s) => s.step.head !== '' && s.step.head !== 'cd')
  }

  private static hidden(p: ShellPart): GuardStep['hidden'] | null {
    if (p.background) return 'background'
    return /(?:^|\s)!\s/.test(WRAPPERS.exec(p.text)?.[0] ?? '') ? 'turned' : null
  }

  private static plain(command: string): string {
    return command.replace(WRAPPERS, '').replace(MODULE, '').replace(SCRIPT, '$1 ').replace(GIT_OPTIONS, '$1')
  }
}
