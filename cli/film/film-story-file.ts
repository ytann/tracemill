import type { FileStore } from '../../hooks/process/file-store'
import type { FilmStory } from './film-story'
import { JsonPlace } from './json-place'
import { FilmStoryCheck } from './story/film-story-check'

export type ReadStory = { ok: true; story: FilmStory } | { ok: false; reason: string }

/** Reads and writes a story file. What is wrong with a file is one plain sentence. */
export class FilmStoryFile {
  static async read(files: FileStore, path: string): Promise<ReadStory> {
    let text: string | null
    try {
      text = await files.read(path)
    } catch (e) {
      return { ok: false, reason: `${path} cannot be read (${e instanceof Error ? e.message : String(e)}).` }
    }
    if (text === null) return { ok: false, reason: `There is no story file at ${path}.` }
    let value: unknown
    try {
      value = JSON.parse(text.replace(/^\uFEFF/, ''))
    } catch (e) {
      const place = JsonPlace.problem(text.replace(/^\uFEFF/, '')) ?? (e instanceof Error ? e.message : String(e))
      return { ok: false, reason: `${path} is not valid JSON, ${place}.` }
    }
    const problem = FilmStoryCheck.problem(value)
    return problem === null ? { ok: true, story: value as FilmStory } : { ok: false, reason: `${path}: ${problem}${problem.endsWith('?') ? '' : '.'}` }
  }

  /** false when something is there already: an edited story is never lost */
  static async create(files: FileStore, path: string, story: FilmStory): Promise<boolean> {
    // a folder cannot be read as a file; it is there all the same
    if ((await files.read(path).catch(() => '')) !== null) return false
    await files.write(path, `${JSON.stringify(story, null, 2)}\n`)
    return true
  }
}
