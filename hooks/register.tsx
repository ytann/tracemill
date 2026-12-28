import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { LogGuard } from './log-guard'
import { ManifestStage } from './manifest-stage'
import { ModFileStore } from './mod-file-store'
import { HookRecorder, type RecorderHost } from './process-recorder'
import { ConfigLoader } from './process/config'
import { ErrorKinds } from './process/error-kind'
import { JudgeConsent } from './judge-consent'
import { GuardFile } from './process/guard/guard-file'
import { GuardRecorder } from './process/guard/guard-recorder'
import { LiveGuards, type LiveDecision } from './process/guard/live-guards'
import { SessionNotice } from './session-notice'
import { REPLY_SCHEMA, StageSetup } from './stage-setup'
import { StatusLineHook } from './status-line/status-line-hook'
import { TracemillCommand } from './tracemill-command'
import { WelcomeNote } from './welcome-note'

// per session, so one terminal never picks up another's project
const chosen = atom({ plugin: 'pipeline', key: 'folder' } as const, '', { shape: 'folder-1' })

type Live = { stage: ManifestStage; folder: string; cwd: string }

// this session's copy
const live: Live = { stage: new ManifestStage(), folder: '', cwd: '' }
const recorder = new HookRecorder()
// the status line's extra text; null until a session has started
let statusLine: StatusLineHook | null = null
// whether this session has found the project it belongs to
let placed = false
// the rules the user switched on for this project; null, and free, when there are none
let guards: { rules: LiveGuards; record: GuardRecorder | null } | null = null
// a run of the lab: it only loads the rule under test, and leaves no trace in the user's own logs
let lab = false

function hostOf($: EngineInterface): RecorderHost {
  return {
    now: () => $.clock.now(),
    home: async () => (await $.env.get('HOME')) ?? '',
    transcriptPath: async () => (await $.session.info()).transcriptPath,
    fs: {
      read: (path, options) => $.fs.read(path, options),
      write: (path, data) => $.fs.write(path, data),
      stat: (path, options) => $.fs.stat(path, options),
      list: (path) => $.fs.list(path),
    },
    every: (ms, work) => {
      $.clock.every(ms, work)
    },
    toast: (text) => $.ui.toast(text),
  }
}

/** A command reply for the screen only; Claude never reads it, so it costs no tokens. */
function shown(text: string): { text: string; isTextDisplayOnly: true } {
  return { text, isTextDisplayOnly: true }
}

/** A recorder fault must never change what a hook answers. */
async function quietly(work: () => unknown): Promise<void> {
  try {
    await work()
  } catch {
    /* the recorder warns for itself */
  }
}

async function readText($: EngineInterface, path: string): Promise<string | null> {
  try {
    return String(await $.fs.read(path))
  } catch {
    return null
  }
}

/** Re-read the manifest, so recorded events carry the stage the work is in. */
async function refresh($: EngineInterface): Promise<void> {
  if (!live.folder) return
  const text = await readText($, `${live.folder}/PROJECT_MANIFEST.md`)
  const stage = text === null ? null : ManifestStage.stageOf(text)
  if (stage === null) return
  const moved = live.stage.see(stage)
  recorder.onStage(live.stage.name, await $.clock.now(), moved)
}

/** The folder this session's work is filed under: recording and both viewer builds must use the same one. */
const projectFolder = (): string => live.folder || live.cwd
const nameOf = (folder: string): string => folder.replace(/\/+$/, '').split('/').pop() ?? ''

/** Loads the rules the user switched on for this project (`guards <case> --watch <id>`); a change counts from the next session. */
async function loadGuards($: EngineInterface): Promise<void> {
  guards = null
  const name = nameOf(projectFolder())
  const home = (await $.env.get('HOME')) ?? ''
  if (name === '' || home === '') return
  const dir = `${home}/.claude/pipeline`
  const rules = new LiveGuards(GuardFile.parse(await readText($, GuardFile.path(dir, name))))
  if (!rules.active) return
  const session = ((await $.session.info()).transcriptPath.split('/').pop() ?? '').replace(/\.jsonl$/, '')
  guards = { rules, record: new GuardRecorder(new ModFileStore(hostOf($).fs), dir, name, session) }
}

/** The one line the last build left for this project (see NoticeBuilder), unless `warnings` is off. */
async function showNotice($: EngineInterface): Promise<void> {
  const name = nameOf(projectFolder())
  const home = (await $.env.get('HOME')) ?? ''
  if (name === '' || home === '') return
  const dir = `${home}/.claude/pipeline`
  let config = ConfigLoader.merge(null)
  try { config = ConfigLoader.merge(JSON.parse(String(await $.fs.read(`${dir}/process-config.json`)))) } catch { /* defaults */ }
  if (!config.warnings) return
  const host = {
    read: (path: string) => $.fs.read(path),
    write: (path: string, data: string) => $.fs.write(path, data),
    toast: (text: string) => $.ui.toast(text),
  }
  await new SessionNotice(host, dir, () => $.clock.now()).show(name)
}

/** In a lab run (`lab run` sets TRACEMILL_LAB), loads the rule file it names; `none` is a run without a rule. False in any other session. */
async function openLab($: EngineInterface): Promise<boolean> {
  const path = (await $.env.get('TRACEMILL_LAB')) ?? ''
  // only the two values the lab writes: anything else is a normal session, which must be recorded
  if (path !== 'none' && !/\/rules-[\w-]+\.json$/.test(path)) return false
  guards = null
  const rules = new LiveGuards(path === 'none' ? [] : GuardFile.parse(await readText($, path)))
  if (rules.active) guards = { rules, record: null }
  return true
}

/** Files the session under a folder that has a manifest. */
async function open($: EngineInterface, path: string): Promise<boolean> {
  const folder = path.replace(/\/+$/, '')
  if ((await readText($, `${folder}/PROJECT_MANIFEST.md`)) === null) return false
  if (folder !== live.folder) {
    live.folder = folder
    live.stage = new ManifestStage()
    await update($, chosen, () => folder)
  }
  await refresh($)
  return true
}

/** Builds the viewer file for a case. Returns its path, or '' when bun is missing or the build fails. Never throws. */
async function buildViewer($: EngineInterface, name: string): Promise<{ path: string; count: string; missing: boolean; error: string }> {
  // bun obeys a bunfig.toml where it starts, which can run any script: never start it in the project
  const built = await $.process.run(['bun', `${$.plugin.root}/cli/main.ts`, 'view', name], { cwd: $.plugin.root })
  if (built.exitCode !== 0) {
    const missing = built.exitCode === 127 || /not found|ENOENT/i.test(built.stderr)
    return { path: '', count: '0', missing, error: built.stderr.trim() || built.stdout.trim() }
  }
  return { path: /^wrote (.+)$/m.exec(built.stdout)?.[1] ?? '', count: /^(\d+) events$/m.exec(built.stdout)?.[1] ?? '0', missing: false, error: '' }
}

/** false when the opener could not run or reported a failure, as on a computer without a desktop */
async function openFile($: EngineInterface, path: string): Promise<boolean> {
  const platform = (await $.session.machine()).system
  let opened = false
  await quietly(async () => { opened = (await $.process.run([platform === 'Darwin' ? 'open' : 'xdg-open', path])).exitCode === 0 })
  return opened
}

async function welcome($: EngineInterface): Promise<void> {
  const host = {
    read: (path: string) => $.fs.read(path),
    write: (path: string, data: string) => $.fs.write(path, data),
    toast: (text: string) => $.ui.toast(text),
  }
  await new WelcomeNote(host, `${await $.env.get('HOME')}/.claude/pipeline/welcomed.json`).showOnce()
}

/** Asks once how to name the stages of the user's work (see StageSetup). Runs in the background: the question waits for them. */
async function setUpStages($: EngineInterface, home: string, cwd: string): Promise<void> {
  const host = {
    read: (path: string) => $.fs.read(path),
    write: (path: string, data: string) => $.fs.write(path, data),
    list: async (dir: string) => (await $.fs.list(dir)).map((e) => e.name),
    ask: (question: string, options: string[]) => $.ui.ask(question, { options, header: 'Stages' }),
    complete: async (prompt: string) => {
      const reply = await $.model.complete({ model: 'haiku', prompt, schema: REPLY_SCHEMA, maxTokens: 2000, timeoutMs: 60000 })
      if (!reply.isAnswered) throw new Error(reply.reason)
      return reply.text
    },
    toast: (text: string) => $.ui.toast(text),
  }
  await new StageSetup(host, home, cwd).run()
}

/** Asks once whether the judge may send steps and tasks to the user's own Claude (see JudgeConsent). Nothing is judged before a yes. */
async function askForJudge($: EngineInterface, home: string): Promise<void> {
  const host = {
    read: (path: string) => $.fs.read(path),
    write: (path: string, data: string) => $.fs.write(path, data),
    list: async (dir: string) => (await $.fs.list(dir)).map((e) => e.name),
    ask: (question: string, options: string[]) => $.ui.ask(question, { options, header: 'Judge' }),
  }
  await new JudgeConsent(host, home).run()
}

/** The first-use questions, one at a time: both write the same settings file. */
async function firstUse($: EngineInterface, cwd: string): Promise<void> {
  const home = (await $.env.get('HOME')) ?? ''
  await quietly(() => setUpStages($, home, cwd))
  await quietly(() => askForJudge($, home))
}

/** Keeps the viewer file current without being asked (viewer.autoBuild). The build runs in the background at session start. */
async function autoBuild($: EngineInterface, opening: boolean): Promise<void> {
  const home = (await $.env.get('HOME')) ?? ''
  let config = ConfigLoader.merge(null)
  try { config = ConfigLoader.merge(JSON.parse(String(await $.fs.read(`${home}/.claude/pipeline/process-config.json`)))) } catch { /* defaults */ }
  if (!config.viewer.autoBuild) return
  const name = nameOf(projectFolder())
  if (!name) return
  const built = await buildViewer($, name)
  if (built.path && opening && config.viewer.openOnStart) await openFile($, built.path)
}

/** Refreshes the file the status line reads for the hotspot rank, in the background. bun starts in the plugin folder for the same reason as the viewer build. */
async function refreshRankCache($: EngineInterface): Promise<void> {
  const name = nameOf(projectFolder())
  if (!name) return
  await $.process.run(['bun', `${$.plugin.root}/cli/main.ts`, 'statuscache', name], { cwd: $.plugin.root })
}

export const register: Register = on => {
  Object.assign(live, { stage: new ManifestStage(), folder: '', cwd: '' })
  statusLine = null

  on('session.start', async ($, e, next) => {
    live.cwd = e.cwd
    lab = false
    await quietly(async () => { lab = await openLab($) })
    if (lab) {
      placed = true
      return next(e)
    }
    await quietly(async () => {
      const transcript = (await $.session.info()).transcriptPath
      const session = (transcript.split('/').pop() ?? '').replace(/\.jsonl$/, '')
      statusLine = new StatusLineHook({
        now: () => $.clock.now(),
        home: async () => (await $.env.get('HOME')) ?? '',
        fs: { read: (p, o) => $.fs.read(p, o), stat: (p) => $.fs.stat(p) },
        sessionId: () => session,
        caseFolder: () => nameOf(projectFolder()).replace(/[^A-Za-z0-9._-]/g, '_'),
        isRecording: () => recorder.isRunning(),
      })
    })
    await quietly(() => recorder.start(hostOf($), projectFolder))
    // the mod cannot set a file's mode, so the logs and pages are closed to other users here
    // and the folder is there and closed before the first log is, so later files are out of reach too
    void quietly(async () => {
      const dir = `${(await $.env.get('HOME')) ?? ''}/.claude/pipeline`
      await quietly(() => $.process.run(['mkdir', '-p', dir], { cwd: $.plugin.root }))
      await $.process.run(['chmod', '-R', 'go-rwx', dir], { cwd: $.plugin.root })
    })
    if (e.isInteractive) {
      await quietly(() => welcome($))
      void quietly(() => firstUse($, e.cwd))
    }
    // this session's own choice (kept across reloads), else the folder it runs in
    const mine = await read($, chosen)
    placed = (mine !== '' && (await open($, mine))) || (await open($, e.cwd))
    // once per session: looking at another project's manifest must not change the rules, or forget what was read
    await quietly(() => loadGuards($))
    // read before the build below writes the next one, so starting is not slowed
    if (e.isInteractive) await quietly(() => showNotice($))
    // after the project is chosen, so the build names the same folder as the log
    void quietly(() => autoBuild($, true))
    void quietly(() => refreshRankCache($))
    await $.command.register({ name: 'process-view', description: 'Build the process viewer for this project (or a given case) and open it' })
    await $.command.register({ name: 'tracemill', description: 'Change a Tracemill setting, for example /tracemill judge claude', argumentHint: '<setting> <value>' })
    // a manifest written by a shell command raises no file event
    $.clock.every(1000, async () => {
      await quietly(() => refresh($))
    })
    return next(e)
  })

  on('command.run', { command: 'process-view' }, async ($, e) => {
    const asked = (e.args ?? '').trim()
    const name = asked || nameOf(projectFolder() || (await $.session.cwd()))
    const built = await buildViewer($, name)
    if (!built.path) return shown(built.missing ? 'The viewer needs bun. Install it from https://bun.sh, then run /process-view again.' : `Viewer failed: ${built.error}`)
    const path = built.path
    const count = built.count
    const opened = await openFile($, path)
    return shown(`Viewer for ${name}: ${path} (${count} events). ${opened ? 'Opened in your browser.' : 'Could not open a browser. Open the file yourself.'}`)
  })

  on('command.run', { command: 'tracemill' }, async ($, e) =>
    shown(await new TracemillCommand({ run: (argv) => $.process.run(argv, { cwd: $.plugin.root }) }, `${$.plugin.root}/cli/main.ts`).handle(e.args ?? '')),
  )

  on('tool.check', async ($, e, next) => {
    const verdict = await next(e)
    // the time is kept only for a question or a refusal
    await quietly(async () => recorder.onToolCheck(verdict.decision === 'allow' ? 0 : await $.clock.now(), e, verdict))
    // a rule only ever tightens: a refusal or a question that already stands is left as it is
    const ask = guards?.rules.takeAsk(e.tool_use_id) ?? null
    return ask !== null && verdict.decision === 'allow' ? { decision: 'ask', reason: ask } : verdict
  })

  on('tool.run', async ($, e, next) => {
    // the clock is read only for a call that was asked about: that is the only one a run time is kept for
    if (recorder.awaitsRun(e.tool_use_id)) await quietly(async () => recorder.onToolRun(await $.clock.now(), e))
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    // the event log is append-only for the agent; a guard that fails must allow the call
    let reason: string | null = null
    try {
      const input = 'input' in e ? e.input : e
      // the home folder is only looked up for a call that names the log: most calls cost nothing here
      if (LogGuard.mayTouch(e.tool, input)) {
        const home = (await $.env.get('HOME')) ?? ''
        if (home !== '') reason = new LogGuard(home).check(e.tool, input)
      }
    } catch {
      reason = null
    }
    if (reason !== null) {
      const refusal = { deny: reason }
      await quietly(async () => recorder.onToolCall(await $.clock.now(), e, refusal))
      return refusal
    }
    const loop = 'agentId' in e && typeof e.agentId === 'string' ? e.agentId : 'main'
    const callInput = 'input' in e ? e.input : e
    let decision: LiveDecision | null = null
    // a rule that fails must allow the call
    await quietly(() => { decision = guards?.rules.before(e.tool, callInput, loop, e.tool_use_id) ?? null })
    const said = decision as LiveDecision | null
    if (said !== null && said.deny !== null) {
      const refusal = { deny: said.deny }
      await quietly(async () => recorder.onToolCall(await $.clock.now(), e, refusal))
      await quietly(async () => guards?.record?.add(await $.clock.now(), e.tool, said.fired, null))
      return refusal
    }
    const ran = await next(e)
    // only a refusal is recorded here, and asking the host for the time costs something on every call
    if (typeof ran.deny === 'string') await quietly(async () => recorder.onToolCall(await $.clock.now(), e, ran))
    if (said !== null) {
      await quietly(async () => {
        const refused = typeof ran.deny === 'string'
        guards?.rules.takeAsk(e.tool_use_id)
        const unknown = refused || (ran.isError === true && LiveGuards.declined(ran.text ?? ''))
        const error = !unknown && ran.isError === true ? ErrorKinds.of(ran.text ?? '', false) : undefined
        if (!unknown) guards?.rules.after(e.tool, callInput, loop, ran.isError !== true, error)
        if (said.fired.length > 0) await guards?.record?.add(await $.clock.now(), e.tool, said.fired, unknown ? null : ran.isError !== true, error)
      })
    }
    const path = 'file_path' in e && typeof e.file_path === 'string' ? e.file_path : ''
    if (path) statusLine?.onFile(path)
    if (path.endsWith('/PROJECT_MANIFEST.md')) {
      const dir = path.slice(0, -'/PROJECT_MANIFEST.md'.length)
      // the home folder is not a project
      if (dir !== (await $.env.get('HOME'))) {
        const opened = await open($, dir)
        // started above its project: the first one opened is where its steps are filed, so its rules apply
        if (opened && !placed) {
          placed = true
          if (guards === null) await quietly(() => loadGuards($))
        }
      }
    }
    if (said !== null && said.hints.length > 0 && typeof ran.deny !== 'string') return { ...ran, context: [...(ran.context ?? []), ...said.hints] }
    return ran
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    await quietly(async () => recorder.onSpawn(await $.clock.now(), e, started.agentId ?? ''))
    return started
  })

  on('agent.report', async ($, e, next) => {
    const out = await next(e)
    await quietly(async () => recorder.onReport(await $.clock.now(), e))
    return out
  })

  on('session.end', async ($, e, next) => {
    const out = await next(e)
    if (lab) return out
    await quietly(() => recorder.sync(true))
    await quietly(() => autoBuild($, false))
    void quietly(() => refreshRankCache($))
    return out
  })

  // adds the friction count and the hotspot rank to the status line; a fault leaves the line as it was
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    try {
      const props = e.props as { text: string | null; maxRows: number }
      const text = await statusLine?.compose(props.text, props.maxRows)
      return next(text === undefined ? e : { ...e, props: { ...e.props, text } })
    } catch {
      return next(e)
    }
  })

  on('turn.complete', async ($, e, next) => {
    await quietly(() => refresh($))
    const out = await next(e)
    if (!e.agentId) await quietly(() => recorder.sync())
    return out
  })
}
