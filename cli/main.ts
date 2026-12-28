import { readFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { createInterface } from 'node:readline'

import { Backfill } from './backfill'
import { ApplyCommand } from './commands/apply-command'
import { CliArgs } from './commands/cli-args'
import type { CliEnv } from './commands/cli-env'
import { DemoCommand } from './demo/demo-command'
import { CompareCommand } from './commands/compare-command'
import { ExportCommand } from './commands/export-command'
import { FactsCommand } from './commands/facts-command'
import { FlagsCommand } from './commands/flags-command'
import { GapsCommand } from './commands/gaps-command'
import { ListCommand } from './commands/list-command'
import { OutcomesCommand } from './commands/outcomes-command'
import { ChecksCommand } from './commands/checks-command'
import { GuardsCommand } from './commands/guards-command'
import { ImportCommand } from './commands/import-command'
import { ImportAgyCommand } from './commands/import-agy-command'
import { ImportRecentCommand } from './commands/import-recent-command'
import { AgyHookCommand, type AgyHookDeps } from './commands/agy-hook-command'
import { ConfigCommand } from './commands/config-command'
import { FilmCommand } from './commands/film-command'
import { FILM_DEPS } from './commands/film-deps'
import { FixCommand } from './commands/fix-command'
import { HandCheckCommand } from './commands/handcheck-command'
import { LabCommand } from './commands/lab-command'
import { HotspotsCommand } from './commands/hotspots-command'
import { MigrateCommand } from './commands/migrate-command'
import { RestoreCommand } from './commands/restore-command'
import { RecoverCommand } from './commands/recover-command'
import { SamplesCommand } from './commands/samples-command'
import { ProveCommand } from './commands/prove-command'
import { ProposalsCommand } from './commands/proposals-command'
import { TokensCommand } from './commands/tokens-command'
import { UndoCommand } from './commands/undo-command'
import { ViewCommand } from './commands/view-command'
import { spawn } from 'node:child_process'
import { FileLock } from './proof/file-lock'
import { ReportJudge } from './judge/report-judge'
import { ReportCommand } from './commands/report-command'
import { StatusCacheCommand } from './commands/status-cache-command'
import { BaselinesCommand } from './commands/baselines-command'
import { JudgeCommand } from './commands/judge-command'
import { QueryCommand } from './commands/query-command'
import { DoctorCommand } from './commands/doctor-command'
import { ForgetCommand } from './commands/forget-command'
import { IngestCommand } from './commands/ingest-command'
import { NodeFileStore } from './node-file-store'
import { SessionNames } from './session-names'
import { Totals } from './totals'
import { ConfigLoader } from '../hooks/process/config'
import { EventStore } from '../hooks/process/event-store'
import { NearWord } from './near-word'

const USAGE = [
  'usage:',
  '  bun cli/main.ts backfill <projectFolder> [--out <eventsRoot>] [--until <ISO time>]',
  '  bun cli/main.ts backfill --recent <days> [--max <n>]',
  '  bun cli/main.ts totals --root <eventsRoot> --case <name> [--until <ISO time>]',
  '  bun cli/main.ts view <case> [--root <eventsRoot>] [--out <file>] [--compare <case2>]',
  '  bun cli/main.ts report [<case>] [--root <eventsRoot>] [--db <path>] [--out <file>] [--demo]',
  '  bun cli/main.ts demo [--out <file>]',
  '  bun cli/main.ts facts <case> [--root <eventsRoot>] [--db <path>] [--out <file>] | facts --demo | facts --diff <a.json> <b.json>',
  '  bun cli/main.ts flags <case> [--root <eventsRoot>]',
  '  bun cli/main.ts gaps <case> [--order seen|rate|expected] [--check order] [--root <eventsRoot>] [--json]',
  '  bun cli/main.ts tokens <case> [--goal <name>] [--weights input=..,output=..,cache-read=..,cache-write=..] [--json] [--root <eventsRoot>]',
  '  bun cli/main.ts tokens <case> --aside <task> | --keep <task> | --name "<goal>" --tasks <task,task> | --unname "<goal>"',
  '  bun cli/main.ts film <case> [--about detours|mistakes|tokens] [--since <date>] [--until <date>] [--captions off] [--out <file.html>] [--video <file.mp4>] [--gif] [--root <eventsRoot>]',
  '  bun cli/main.ts film <case> --init <story.json> | film --story <story.json> | film --demo',
  '  bun cli/main.ts guards <case> [--watch <id> | --on <id> | --off <id>] [--root <eventsRoot>] [--json]',
  '  bun cli/main.ts outcomes <case> --repo <folder> [--ci <file.json>] [--json] [--root <eventsRoot>]',
  '  bun cli/main.ts checks <case> [--json] [--root <eventsRoot>]',
  '  bun cli/main.ts list <project> --folder <path> --draft <items.json> | --approve | --next [--by <name>] | --submit <item> | --give-back <item> | --status | --finish | --mcp  [--json]',
  '  bun cli/main.ts list <project> --folder <path> --add <item.json> | --set-check <item> --check "<command>" | --block <item> --reason "<text>" | --unblock <item> | --assume <item> --note "<text>"',
  '  bun cli/main.ts prove <case> <guard> --plan <plan.json> [--root <eventsRoot>]',
  '  bun cli/main.ts proposals <case> [--root <eventsRoot>]',
  '  bun cli/main.ts proposals applied <id> --on <date> [--case <case>]',
  '  bun cli/main.ts import <file> --case <name> [--root <eventsRoot>]',
  '  bun cli/main.ts import-agy <transcript.jsonl> --case <name> [--root <eventsRoot>] [--build]',
  '  bun cli/main.ts import-agy --recent <days> [--max <n>] [--agy-dir <path>] [--root <eventsRoot>] [--build]',
  '  bun cli/main.ts export <case> --format csv|xes [--with-text] [--out <file>]',
  '  bun cli/main.ts compare <caseA> <caseB> [--root <eventsRoot>]',
  '  bun cli/main.ts compare <case> --by harness|model|branch|run [--sides a,b] [--only dim=value] [--format md|csv|json] [--root <eventsRoot>]',
  '  bun cli/main.ts apply <proposal id> --text "<text>" [--case <case>] [--agent claude|agy] [--root <eventsRoot>]',
  '  bun cli/main.ts undo [<id>] [--case <case>]',
  '  bun cli/main.ts migrate [--root <eventsRoot>]',
  '  bun cli/main.ts restore [--logs <backupDir>] [--force] [--root <eventsRoot>]',
  '  bun cli/main.ts recover commits [<case>] [--apply] [--root <eventsRoot>]',
  '  bun cli/main.ts hotspots <case> [--root <eventsRoot>] [--window all|30d] [--limit <n>] [--format text|json] [--check stability] [--db <path>]',
  '  bun cli/main.ts samples [--count <n>] [--seed <n>] [--root <eventsRoot>]',
  '  bun cli/main.ts handcheck draw <detector> --outputs <file> [--out <file>]',
  '  bun cli/main.ts handcheck run <detector> [--set <file>] [--outputs <file>]',
  '  bun cli/main.ts handcheck status',
  '  bun cli/main.ts handcheck experiments',
  '  bun cli/main.ts lab run <plan.json> [--max-runs N] [--minutes N] [--sealed]',
  '  bun cli/main.ts lab report <plan.json> [--open-sealed]',
  '  bun cli/main.ts fix <option-id> accept|edit|reject [--text "<text>"] [--note "<text>"]',
  '  bun cli/main.ts fix outcomes',
  '  bun cli/main.ts config [<key> [<value>] [--key-env NAME] [--model NAME] [--confirm-send-data]]',
  '  bun cli/main.ts statuscache <case> [--root <eventsRoot>] [--db <path>]',
  '  bun cli/main.ts baselines [--root <eventsRoot>]',
  '  bun cli/main.ts judge mark',
  '  bun cli/main.ts judge test',
  '  bun cli/main.ts judge mark --tasks [<task id>]',
  '  bun cli/main.ts judge test --tasks',
  '  bun cli/main.ts judge show',
  '  bun cli/main.ts query score|failures|hotspots|steps [--project P] [--session S] [--file F] [--mode M] [--scope session|project|week] [--window all|30d] [--limit N] [--json] [--refresh] [--root <eventsRoot>]',
  '  bun cli/main.ts doctor [--root <eventsRoot>] [--json]',
  '  bun cli/main.ts forget <case> [--yes] [--root <eventsRoot>]',
  '  bun cli/main.ts ingest [--wait] [--root <eventsRoot>]',
  '  agy-hook   (run by the agy plugin)',
].join('\n')

const HELP = [
  'Tracemill. The commands most people need:',
  '  bun cli/main.ts report <project>             make the report page',
  '  bun cli/main.ts gaps <project>               mistakes that keep coming back',
  '  bun cli/main.ts tokens <project>             how much of the output reached a result that stood',
  '  bun cli/main.ts film <project>               an animated story from your logs',
  '  bun cli/main.ts guards <project>             checks that fit those mistakes',
  '  bun cli/main.ts undo                         what you installed, and how to take it back',
  '  bun cli/main.ts backfill --recent 30         read past sessions again',
  '  bun cli/main.ts doctor                       check that all is well',
  '  bun cli/main.ts forget <project>             delete the data of one project (shows it first)',
  'All commands: bun cli/main.ts help all',
  'From any folder, `npx tracemill@beta <command>` does the same. Where a message says `tracemill <command>`, use that.',
].join('\n')

const home = homedir()
/** sessions started in these are scratch work, not projects */
const TEMP_FOLDERS = [tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders']
const pipelineDir = `${home}/.claude/pipeline`

function parse(args: string[]): { positional: string[]; flags: Map<string, string> } {
  const positional: string[] = []
  const flags = new Map<string, string>()
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith('--') && i + 1 < args.length) {
      flags.set(a, args[i + 1])
      i++
    } else positional.push(a)
  }
  return { positional, flags }
}

async function config(): Promise<ReturnType<typeof ConfigLoader.merge>> {
  try {
    return ConfigLoader.merge(JSON.parse(await readFile(`${pipelineDir}/process-config.json`, 'utf8')))
  } catch {
    return ConfigLoader.merge(null)
  }
}

function until(flags: Map<string, string>): number | undefined | null {
  const raw = flags.get('--until')
  if (raw === undefined) return undefined
  const ms = Date.parse(raw)
  return Number.isNaN(ms) ? null : ms
}

async function backfill(args: string[]): Promise<number> {
  const { positional, flags } = parse(args)
  const end = until(flags)
  if (positional.length !== 1 || end === null) return fail('backfill needs <projectFolder> and a valid --until')
  const report = await new Backfill().run({
    projectFolder: positional[0],
    projectsDir: `${home}/.claude/projects`,
    pipelineDir,
    eventsRoot: flags.get('--out') ?? `${pipelineDir}/events`,
    config: await config(),
    until: end,
  })
  if (report.sessions === 0) console.error(`No Claude Code sessions found for ${positional[0]}. Give the folder the sessions were started in.`)
  console.log(JSON.stringify(report, null, 2))
  return 0
}

async function totals(args: string[]): Promise<number> {
  const { flags } = parse(args)
  const root = flags.get('--root')
  const name = flags.get('--case')
  const end = until(flags)
  if (root === undefined || name === undefined || end === null) return fail('totals needs --root, --case and a valid --until')
  const store = new EventStore({ files: new NodeFileStore(), root, config: await config(), warn: (m) => console.error(m) })
  const events = (await store.readCase(name)).filter((e) => end === undefined || e.ts <= end)
  console.log(JSON.stringify(Totals.summarize(events)))
  return 0
}

function readStdinLine(): Promise<string | null> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin })
    rl.once('line', (line) => {
      // first: closing answers null at once
      resolve(line)
      rl.close()
    })
    rl.once('close', () => resolve(null))
  })
}

/** starts `judge run` for a project as its own process, so the report build never waits for the judge */
function startJudge(caseName: string): void {
  try {
    const child = spawn(process.execPath, [`${import.meta.dir}/main.ts`, 'judge', 'run', caseName], { detached: true, stdio: 'ignore', env: process.env })
    child.on('error', () => {})
    child.unref()
  } catch { /* the report is still fine without it */ }
}

function viewerEnv(args: string[]): CliEnv {
  return {
    pipelineDir,
    eventsRoot: new CliArgs(args).flag('--root') ?? `${pipelineDir}/events`,
    out: (s) => console.log(s),
    err: (s) => console.error(s),
    files: new NodeFileStore(),
    now: () => Date.now(),
    sessionNames: (ids) => new SessionNames(`${home}/.claude/projects`).read(ids),
    sessionBranches: (ids) => new SessionNames(`${home}/.claude/projects`).branches(ids),
    readLine: readStdinLine,
    lock: (path, work) => FileLock.hold(path, work),
    judgeRun: async (dbPath, caseName) => new ReportJudge({ start: (name) => startJudge(name) }).run(dbPath, caseName, await JudgeCommand.settings({ pipelineDir, files: new NodeFileStore() } as CliEnv)),
  }
}

/** the real hook: stdin is read to the end, and the record step runs as its own process so the session does not wait */
function agyHookDeps(): AgyHookDeps {
  return {
    stdin: async () => {
      let text = ''
      for await (const chunk of process.stdin) text += chunk
      return text
    },
    spawnDetached: (args) => {
      try {
        const child = spawn(process.execPath, [`${import.meta.dir}/main.ts`, ...args], { detached: true, stdio: 'ignore', env: process.env })
        child.on('error', () => {})
        child.unref()
      } catch { /* the page is rebuilt at the next stop */ }
    },
  }
}

function fail(message: string): number {
  console.error(`${message}\n${USAGE}`)
  return 2
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv
  if (command === 'backfill') return rest.includes('--recent') ? ImportRecentCommand.run(rest, viewerEnv(rest), `${home}/.claude/projects`, TEMP_FOLDERS) : backfill(rest)
  if (command === 'totals') return totals(rest)
  if (command === 'view') return ViewCommand.run(rest, viewerEnv(rest))
  if (command === 'report') return ReportCommand.run(rest, viewerEnv(rest))
  if (command === 'demo') return DemoCommand.run(rest, viewerEnv(rest))
  if (command === 'facts') return FactsCommand.run(rest, viewerEnv(rest))
  if (command === 'flags') return FlagsCommand.run(rest, viewerEnv(rest))
  if (command === 'gaps') return GapsCommand.run(rest, viewerEnv(rest))
  if (command === 'tokens') return TokensCommand.run(rest, viewerEnv(rest))
  if (command === 'film') return FilmCommand.run(rest, viewerEnv(rest), FILM_DEPS)
  if (command === 'outcomes') return OutcomesCommand.run(rest, viewerEnv(rest))
  if (command === 'checks') return ChecksCommand.run(rest, viewerEnv(rest))
  // only a person at a terminal may approve: an agent could send the project name through a pipe
  if (command === 'list') return ListCommand.run(rest, { ...viewerEnv(rest), ...(process.stdin.isTTY ? {} : { readLine: undefined }) })
  if (command === 'guards') return GuardsCommand.run(rest, viewerEnv(rest))
  if (command === 'prove') return ProveCommand.run(rest, viewerEnv(rest))
  if (command === 'proposals') return ProposalsCommand.run(rest, viewerEnv(rest))
  if (command === 'compare') return CompareCommand.run(rest, viewerEnv(rest))
  if (command === 'import') return ImportCommand.run(rest, viewerEnv(rest))
  if (command === 'import-agy') return ImportAgyCommand.run(rest, viewerEnv(rest))
  if (command === 'agy-hook') return AgyHookCommand.run(rest, viewerEnv(rest), agyHookDeps())
  if (command === 'export') return ExportCommand.run(rest, viewerEnv(rest))
  if (command === 'apply') return ApplyCommand.run(rest, viewerEnv(rest))
  if (command === 'undo') return UndoCommand.run(rest, viewerEnv(rest))
  if (command === 'statuscache') return StatusCacheCommand.run(rest, viewerEnv(rest))
  if (command === 'baselines') return BaselinesCommand.run(rest, viewerEnv(rest))
  if (command === 'judge') return JudgeCommand.run(rest, viewerEnv(rest))
  if (command === 'query') return QueryCommand.run(rest, viewerEnv(rest))
  if (command === 'doctor') return DoctorCommand.run(rest, viewerEnv(rest))
  if (command === 'forget') return ForgetCommand.run(rest, viewerEnv(rest))
  if (command === 'ingest') return IngestCommand.run(rest, viewerEnv(rest))
  if (command === 'migrate') return MigrateCommand.run(rest, viewerEnv(rest))
  if (command === 'restore') return RestoreCommand.run(rest, viewerEnv(rest))
  if (command === 'recover') return RecoverCommand.run(rest, viewerEnv(rest), `${home}/.claude/projects`)
  if (command === 'hotspots') return HotspotsCommand.run(rest, viewerEnv(rest))
  if (command === 'samples') return SamplesCommand.run(rest, viewerEnv(rest))
  if (command === 'handcheck') return HandCheckCommand.run(rest, viewerEnv(rest))
  if (command === 'lab') return LabCommand.run(rest, viewerEnv(rest))
  if (command === 'fix') return FixCommand.run(rest, viewerEnv(rest))
  if (command === 'config') return ConfigCommand.run(rest, viewerEnv(rest))
  if (command === undefined || command === 'help' || command === '--help' || command === '-h') {
    console.log(rest[0] === 'all' ? USAGE : HELP)
    return command === undefined ? 2 : 0
  }
  const near = NearWord.of(command, [...new Set([...USAGE.matchAll(/cli\/main\.ts ([a-z][a-z-]*)/g)].map((m) => m[1]!))])
  if (near !== null) {
    console.error(`unknown command: ${command}. Did you mean ${near}?`)
    return 2
  }
  return fail(`unknown command: ${command}`)
}

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (e) {
  // a person sees what went wrong, not a stack trace; TRACEMILL_DEBUG=1 shows it
  console.error(process.env.TRACEMILL_DEBUG === '1' ? e : `Not finished: ${e instanceof Error ? e.message : String(e)}`)
  process.exitCode = 1
}
