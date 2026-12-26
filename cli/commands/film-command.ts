import { basename, resolve } from 'node:path'

import { FilmRedaction, type Redacted } from '../film/film-redaction'
import type { FilmStory } from '../film/film-story'
import { FilmStoryFile } from '../film/film-story-file'
import { DetourStory } from '../film/story/detour-story'
import { FilmDemo } from '../film/story/film-demo'
import { ABOUTS, FilmArgs, type About, type FilmOptions } from '../film/story/film-args'
import { MistakeStory } from '../film/story/mistake-story'
import { StoryAgreement } from '../film/story/story-agreement'
import type { StoryDraft, StoryInput, UnnamedGoal } from '../film/story/story-draft'
import { StoryLog } from '../film/story/story-log'
import { TokenStory } from '../film/story/token-story'
import type { TokenEfficiency } from '../tokens/token-efficiency'
import type { ProcessConfig } from '../../hooks/process/config'
import type { ProcessEvent } from '../../hooks/process/event'
import { CaseData } from './case-data'
import type { CliEnv } from './cli-env'

const FILM = 'npx tracemill@beta film'
const USAGE = [
  `usage: ${FILM} <project> [--about detours|mistakes|tokens] [--since <date>] [--until <date>] [--captions off] [--out <file.html>] [--video <file.mp4>] [--gif] [--root <eventsRoot>]`,
  `       ${FILM} <project> --init <story.json>    write the story to a file you can edit`,
  `       ${FILM} --story <story.json>             play a story file, about anything`,
  `       ${FILM} --demo                           a film from made-up data`,
].join('\n')
const OWN = `You can also write a story by hand and play it with ${FILM} --story <file>: see docs/film.md.`

export interface FilmDeps {
  page: (story: FilmStory, options: { captions: boolean }) => string | Promise<string>
  video: (htmlPath: string, out: string, options: { gif: boolean; say?: (line: string) => void }) => Promise<{ ok: true } | { ok: false; reason: string }>
  /** full texts that do not fit where the film draws them */
  cuts?: (story: FilmStory, options: { captions: boolean }) => string[]
  tokens: (events: ProcessEvent[], config: ProcessConfig, env: CliEnv, caseName: string) => Promise<TokenEfficiency>
}

/** `film`: from logs, a story file or the demo data to an animated page, and a video when asked */
export class FilmCommand {
  static async run(args: string[], env: CliEnv, deps: FilmDeps): Promise<number> {
    if (args.includes('--help') || args.includes('-h')) {
      env.out(USAGE)
      return 0
    }
    const options = FilmArgs.parse(args)
    if (typeof options === 'string') {
      env.err(`${options}\n${USAGE}`)
      return 2
    }
    return options.story === null ? FilmCommand.fromEvents(options, env, deps) : FilmCommand.fromFile(options, options.story, env, deps)
  }

  private static async fromFile(o: FilmOptions, path: string, env: CliEnv, deps: FilmDeps): Promise<number> {
    const read = await FilmStoryFile.read(env.files, path)
    if (!read.ok) {
      env.err(read.reason)
      return 1
    }
    for (const note of StoryAgreement.notes(read.story)) env.out(`The story does not agree with itself: ${note}. It plays as it is.`)
    return FilmCommand.play(o, read.story, basename(path).replace(/\.json$/i, ''), env, deps)
  }

  private static async fromEvents(o: FilmOptions, env: CliEnv, deps: FilmDeps): Promise<number> {
    const input = o.demo ? FilmCommand.demo() : await FilmCommand.logs(o, env)
    if (input === null) return 1
    const events = input.events.filter((e) => e.ts >= o.since && e.ts <= o.until)
    if (events.length === 0) {
      env.err(`${input.caseName} has no events in that period.`)
      return 1
    }
    const draft = await FilmCommand.draft(o, { caseName: input.caseName, events: StoryLog.once(events), source: o.demo ? 'sample' : 'logs' }, input.config, env, deps)
    if (draft.story === null) {
      env.err(draft.reason)
      return 1
    }
    if (o.init === null) {
      const code = await FilmCommand.play(o, draft.story, input.caseName, env, deps)
      if (o.captions) FilmCommand.unnamed(draft.unnamed ?? [], env, false)
      return code
    }
    const path = resolve(o.init)
    const play = `${FILM} --story ${/^[\w./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`}`
    if (!(await FilmStoryFile.create(env.files, path, o.captions ? draft.story : FilmRedaction.of(draft.story).story))) {
      env.err(`${path} is there already and was left as it is. Give another name, or play it: ${play}`)
      return 1
    }
    env.out(`wrote ${path}`)
    if (o.captions) {
      FilmCommand.warn(draft.story, env)
      FilmCommand.unnamed(draft.unnamed ?? [], env, true)
    }
    env.out(`Edit it, then play it: ${play}`)
    return 0
  }

  private static async logs(o: FilmOptions, env: CliEnv): Promise<{ caseName: string; events: ProcessEvent[]; config: ProcessConfig } | null> {
    const caseName = o.caseName!
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    // a name with a path in it is no project
    const events = basename(caseName) === caseName ? await CaseData.events(env, caseName, config) : []
    if (events.length > 0) return { caseName, events, config }
    env.err(`No events for ${caseName}.${await CaseData.known(env)}`)
    return null
  }

  private static demo(): { caseName: string; events: ProcessEvent[]; config: ProcessConfig } {
    const demo = FilmDemo.build()
    return { caseName: demo.caseName, events: demo.events, config: demo.config }
  }

  private static async draft(o: FilmOptions, input: StoryInput, config: ProcessConfig, env: CliEnv, deps: FilmDeps): Promise<StoryDraft> {
    const make = async (about: About): Promise<StoryDraft> => {
      if (about === 'tokens') return TokenStory.make(input, await deps.tokens(input.events, config, env, input.caseName))
      return about === 'mistakes' ? MistakeStory.make(input) : DetourStory.make(input)
    }
    const asked = await make(o.about ?? 'detours')
    if (asked.story !== null) return asked
    if (o.about === null) {
      const mistakes = await make('mistakes')
      if (mistakes.story !== null) {
        env.out(`${asked.reason} This film is about repeated mistakes instead.`)
        return mistakes
      }
      return { story: null, reason: `${asked.reason} ${mistakes.reason} ${await FilmCommand.other(['tokens'], make)}` }
    }
    return { story: null, reason: `${asked.reason} ${await FilmCommand.other(ABOUTS.filter((a) => a !== o.about), make)}` }
  }

  /** names only what would make a film */
  private static async other(abouts: About[], make: (about: About) => Promise<StoryDraft>): Promise<string> {
    const works: About[] = []
    for (const about of abouts) if ((await make(about)).story !== null) works.push(about)
    return works.length === 0 ? `There is nothing else to film here yet. ${OWN}` : `There is enough for ${works.map((a) => `--about ${a}`).join(' or ')}. ${OWN}`
  }

  private static async play(o: FilmOptions, whole: FilmStory, name: string, env: CliEnv, deps: FilmDeps): Promise<number> {
    const clean = o.captions ? null : FilmRedaction.of(whole)
    const story = clean?.story ?? whole
    const path = resolve(o.out ?? `${env.pipelineDir}/viewer/${name}-film.html`)
    await env.files.write(path, await deps.page(story, { captions: o.captions }))
    env.out(`wrote ${path}`)
    env.out(`"${story.title}", ${story.scenes.length} ${story.scenes.length === 1 ? 'scene' : 'scenes'}${story.source === 'sample' ? ', all made up' : ''}. Open it in a browser.`)
    if (clean === null) FilmCommand.warn(whole, env)
    // a film made from the log just now holds no words the tool did not put there
    else if (o.story !== null) FilmCommand.hidden(clean, env)
    for (const text of deps.cuts?.(story, { captions: o.captions }) ?? []) env.out(`Too long for its place, so the film cuts it short: "${text}"`)
    if (o.video === null && !o.gif) return 0
    const out = resolve(o.video ?? path.replace(/\.html?$/i, '.mp4'))
    const made = await deps.video(path, out, { gif: o.gif, say: env.out })
    if (!made.ok) {
      const reason = `No video: ${made.reason.replace(/[.\s]+$/, '')}.`
      env.err(/save video/i.test(reason) ? reason : `${reason} The page has its own "Save video" button: open ${path}`)
      return 1
    }
    env.out(`wrote ${out}`)
    if (o.gif) env.out(`wrote ${out.replace(/\.mp4$/i, '.gif')}`)
    return 0
  }

  private static warn(story: FilmStory, env: CliEnv): void {
    const found = FilmRedaction.of(story)
    const n = story.source === 'sample' || (story.source === 'own' && !found.listed) ? 0 : found.captions + found.changed.length
    if (n > 0) env.out(`This film shows ${n} ${n === 1 ? 'text' : 'texts'} taken from your prompts. Read ${n === 1 ? 'it' : 'them'} before you share it, or hide ${n === 1 ? 'it' : 'them'} with --captions off.`)
  }

  /** what --captions off did to a saved story, and what it could not do */
  private static hidden(r: Redacted, env: CliEnv): void {
    if (r.captions > 0) env.out(`Took out ${r.captions} ${r.captions === 1 ? 'caption' : 'captions'}.`)
    if (r.changed.length > 0) env.out(`Took your prompt text out of: ${r.changed.join(', ')}.`)
    if (r.near.length > 0) env.out(`Shares words with your prompts and stays: ${r.near.join(', ')}. Read it before you share the film.`)
    if (!r.listed) env.out(`This file does not list which texts came from your prompts (logText), so ${r.captions > 0 ? 'only the captions and what repeats them' : 'nothing'} could be taken out. Read the whole film before you share it.`)
  }

  private static unnamed(goals: UnnamedGoal[], env: CliEnv, saved: boolean): void {
    if (goals.length === 0) return
    env.out('Goals without a name of their own have a number on the film. They started with:')
    for (const g of goals) env.out(`  ${g.label}: ${g.words}`)
    env.out(saved ? 'Give them a name in the story file.' : 'To name them, write the story with --init and change the labels.')
  }
}
