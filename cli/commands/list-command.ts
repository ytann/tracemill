import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'

import { JudgeText } from '../judge/judge-text'
import type { Blocking } from '../locked/completion'
import { ListView } from '../locked/list-view'
import { LockedList, type Answer, type Draft } from '../locked/locked-list'
import { McpDoor } from '../locked/mcp-door'
import { ProjectHasher } from '../locked/project-hasher'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'

const USAGE = 'usage: list <project> --folder <path> --draft <items.json> | --approve | --next [--by <name>] | --submit <item> | --assume <item> --note "<text>" | --block <item> --reason "<text>" | --unblock <item> | --set-check <item> --check "<command>" | --give-back <item> | --add <item.json> | --status | --finish | --mcp  [--json]'
const SWITCHES = ['--approve', '--next', '--status', '--finish', '--mcp', '--json']
const VALUES = ['--draft', '--submit', '--assume', '--block', '--give-back', '--add', '--unblock', '--set-check']

/** the streams of the MCP server, so that a test can give its own */
export interface ListStreams {
  input: AsyncIterable<string | Uint8Array>
  write: (text: string) => void
}

interface Call { env: CliEnv; project: string; list: LockedList; args: CliArgs; json: boolean }

/** a locked list of items with checks: the user approves it, agents work through it, the checks say what is done */
export class ListCommand {
  static async run(args: string[], env: CliEnv, streams: ListStreams = { input: process.stdin, write: (t) => void process.stdout.write(t) }): Promise<number> {
    const on = SWITCHES.filter((s) => args.includes(s))
    const a = new CliArgs(args.filter((x) => !SWITCHES.includes(x)))
    const [project] = a.positional
    const folder = a.flag('--folder')
    const actions = [...on.filter((s) => s !== '--json'), ...VALUES.filter((v) => a.flag(v) !== undefined)]
    if (project === undefined || a.positional.length !== 1 || folder === undefined || actions.length !== 1) {
      env.err(USAGE)
      return 2
    }
    // the name is typed back to agree, and what is typed loses such spaces
    if (project !== project.trim()) {
      env.err('A project name cannot begin or end with a space.')
      return 2
    }
    try {
      const path = realpathSync(resolve(folder))
      const list = new LockedList({ files: env.files, pipelineDir: env.pipelineDir, project, folder: path, hasher: new ProjectHasher(path), now: env.now, lock: env.lock })
      if (actions[0] === '--mcp') {
        await new McpDoor(list).serve(streams.input, streams.write)
        return 0
      }
      return await ListCommand.act(actions[0]!, { env, project, list, args: a, json: on.includes('--json') })
    } catch (e) {
      env.err(`Not finished: ${JudgeText.clean(e instanceof Error ? e.message : String(e), 300)}`)
      return 2
    }
  }

  private static async act(action: string, c: Call): Promise<number> {
    const value = c.args.flag(action) ?? ''
    switch (action) {
      case '--draft': return ListCommand.done(c, await c.list.draft(await ListCommand.file(c, value) as Draft), () => 'Drafted. Nothing runs until you approve it with --approve.')
      case '--add': return ListCommand.done(c, await c.list.add(await ListCommand.file(c, value)), () => 'Added. It is not run until you approve it with --approve.')
      case '--give-back': return ListCommand.done(c, await c.list.giveBack(value), () => 'Given back.')
      case '--block': {
        const reason = c.args.flag('--reason')
        if (reason === undefined) return ListCommand.wrong(c.env)
        return ListCommand.done(c, await c.list.block(value, reason), () => 'Marked as blocked.')
      }
      case '--unblock': return ListCommand.done(c, await c.list.unblock(value), () => 'Open again.')
      case '--set-check': {
        const check = c.args.flag('--check')
        if (check === undefined) return ListCommand.wrong(c.env)
        return ListCommand.done(c, await c.list.changeCheck(value, check), () => 'Changed. It is not run until you approve it with --approve.')
      }
      case '--approve': return ListCommand.approve(c)
      case '--assume': return ListCommand.assume(c, value)
      case '--next': return ListCommand.next(c)
      case '--submit': return ListCommand.submit(c, value)
      case '--finish': return ListCommand.finish(c)
      default: return ListCommand.status(c)
    }
  }

  private static wrong(env: CliEnv): number {
    env.err(USAGE)
    return 2
  }

  private static async file(c: Call, path: string): Promise<unknown> {
    const text = await c.env.files.read(path)
    if (text === null) throw new Error(`there is no file ${path}`)
    try {
      return JSON.parse(text)
    } catch {
      throw new Error(`${path} is not JSON`)
    }
  }

  /** prints the answer; `code` is for an answer that was allowed */
  private static done<T extends object>(c: Call, answer: Answer<T>, say: (a: T) => string, code: (a: T) => number = () => 0): number {
    if (c.json) c.env.out(ListView.json(answer, 2))
    else if (answer.ok) c.env.out(say(ListView.clean(answer) as T))
    else c.env.err(JudgeText.clean(answer.why, 300))
    return answer.ok ? code(answer) : 2
  }

  private static async typed(c: Call): Promise<boolean> {
    // the question goes with the commands, not into the JSON
    const say = c.json ? c.env.err : c.env.out
    say(`Type the project name (${JudgeText.clean(c.project)}) to agree:`)
    const answer = c.env.readLine === undefined ? null : await c.env.readLine()
    if (answer?.trim() === c.project) return true
    c.env.err('Not agreed. Nothing changed.')
    return false
  }

  private static async approve(c: Call): Promise<number> {
    const p = await c.list.proposal()
    if (p.items.length === 0) return ListCommand.done(c, { ok: false, why: 'There is no list to approve.' }, () => '')
    const say = c.json ? c.env.err : c.env.out
    say(`These commands will be run on this computer. Each may run for ${p.checkMinutes} minutes.`)
    for (const i of p.items) {
      say(`${i.id}${i.approved ? '' : ' (new)'}: ${ListView.text(i.title, 200)}`)
      say(`   ${ListView.command(i.check)}`)
      say(`   files of the check: ${i.checkFiles.length === 0 ? 'none named, so a change to a script it runs is not noticed' : ListCommand.names(i.checkFiles)}${i.checkChanged ? ' (CHANGED since you approved: read them again)' : ''}`)
      if (i.files.length > 0) say(`   is about: ${ListCommand.names(i.files)}`)
      if (i.needs.length > 0) say(`   needs first: ${ListCommand.names(i.needs)}`)
    }
    if (!(await ListCommand.typed(c))) return 2
    return ListCommand.done(c, await c.list.approve(p.listHash), () => 'Approved. The list is locked.')
  }

  /** every name in full and quoted: a list that is approved must not hide a part */
  private static names(list: string[]): string {
    return list.map((n) => ListView.command(n)).join(', ')
  }

  private static async assume(c: Call, id: string): Promise<number> {
    const note = c.args.flag('--note')
    if (note === undefined) return ListCommand.wrong(c.env)
    const found = (await c.list.proposal()).items.find((i) => i.id === id)
    if (found === undefined) {
      c.env.err('There is no such item.')
      return 2
    }
    const say = c.json ? c.env.err : c.env.out
    say(`${found.id} will count as done. This check will not be run:`)
    say(`   ${ListView.command(found.check)}`)
    if (!(await ListCommand.typed(c))) return 2
    return ListCommand.done(c, await c.list.assume(id, note), () => 'Marked as assumed.')
  }

  private static async next(c: Call): Promise<number> {
    const answer = await c.list.next(c.args.flag('--by') ?? 'agent')
    if (!answer.ok) {
      const { complete } = await c.list.status()
      if (c.json) c.env.out(ListView.json({ ...answer, complete }, 2))
      else c.env.out(JudgeText.clean(answer.why, 300))
      return complete ? 0 : 1
    }
    return ListCommand.done(c, answer, (a) => `Yours: ${a.item.id}: ${a.item.title}\n   check: ${a.item.check}`)
  }

  private static async submit(c: Call, id: string): Promise<number> {
    return ListCommand.done(c, await c.list.submit(id), (a) => [
      ...a.output,
      `${a.item}: the check ${a.timedOut ? 'ran out of time' : a.passed ? 'passed' : 'failed'}. It is now ${a.state}.`,
      ...(a.unsteady ? ['The check both passed and failed on this version, so it proves nothing here.'] : []),
    ].join('\n'), (a) => (a.state === 'proven' ? 0 : 1))
  }

  private static async finish(c: Call): Promise<number> {
    return ListCommand.done(c, await c.list.finish(), (a) => [
      ...a.results.filter((r) => !r.passed).flatMap((r) => [`${r.item} failed:`, ...r.output]),
      `${a.results.filter((r) => r.passed).length} of ${a.results.length} checks passed.`,
      ...(a.moved ? ['The project changed while the checks ran, so this run does not count. A check may write files that git does not ignore.'] : []),
      ListCommand.verdict(a.complete, a.blocking),
    ].join('\n'), (a) => (a.complete ? 0 : 1))
  }

  private static async status(c: Call): Promise<number> {
    const s = await c.list.status()
    if (c.json) {
      c.env.out(ListView.json(s, 2))
      return s.complete ? 0 : 1
    }
    const view = ListView.clean(s) as typeof s
    c.env.out([
      ...view.items.map((i) => `${i.id}: ${i.state}${i.approved ? '' : ', not approved'}${i.unsteady ? ', unsteady' : ''}${i.checkChanged ? ', check files changed' : ''}: ${i.title}`),
      ...(view.torn > 0 ? [`Unfinished lines ignored in the record: ${view.torn}.`] : []),
      ListCommand.verdict(view.complete, view.blocking),
    ].join('\n'))
    return s.complete ? 0 : 1
  }

  private static verdict(complete: boolean, blocking: Blocking[]): string {
    return complete ? 'Complete.' : `Not complete. ${blocking.map((b) => `${b.item}: ${b.why}`).join('; ')}`
  }
}
