export type About = 'detours' | 'mistakes' | 'tokens'
export const ABOUTS: About[] = ['detours', 'mistakes', 'tokens']
const VALUED = ['--about', '--init', '--story', '--out', '--video', '--since', '--until', '--captions', '--root']
const SWITCHES = ['--demo', '--gif']
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

export interface FilmOptions {
  caseName: string | null
  demo: boolean
  about: About | null
  story: string | null
  init: string | null
  out: string | null
  video: string | null
  gif: boolean
  captions: boolean
  /** ms; both ends are inside the period */
  since: number
  until: number
}

/** Reads the words after `film`; a wrong one gives one plain sentence. */
export class FilmArgs {
  static parse(args: string[]): FilmOptions | string {
    const flags = new Map<string, string>()
    const names: string[] = []
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!
      if (!a.startsWith('--')) names.push(a)
      else if (SWITCHES.includes(a)) flags.set(a, '')
      else if (VALUED.includes(a)) {
        const value = args[++i]
        if (value === undefined || value.startsWith('--')) return `${a} needs a value.`
        flags.set(a, value)
      } else return `film does not know ${a}.`
    }
    const get = (name: string): string | null => flags.get(name) ?? null
    const [story, about, captions] = [get('--story'), get('--about'), get('--captions')]
    if (names.length > 1) return `film takes one project, not ${names.length}.`
    const sources = names.length + (story === null ? 0 : 1) + (flags.has('--demo') ? 1 : 0)
    if (sources === 0) return 'Give a project, --story <file> or --demo.'
    if (sources > 1) return 'Give only one of: a project, --story, --demo.'
    if (about !== null && !ABOUTS.includes(about as About)) return `--about is one of: ${ABOUTS.join(', ')}.`
    if (captions !== null && captions !== 'on' && captions !== 'off') return '--captions is on or off.'
    if (story !== null) {
      const unfit = ['--about', '--init', '--since', '--until'].find((f) => flags.has(f))
      if (unfit !== undefined) return `${unfit} is for a film made from logs; with --story, edit the file.`
    }
    if (flags.has('--init')) {
      const unfit = ['--out', '--video', '--gif'].find((f) => flags.has(f))
      if (unfit !== undefined) return `--init only writes the story; use ${unfit} when you play it with --story.`
    }
    const [out, video] = [get('--out'), get('--video')]
    if (out !== null && !/\.html?$/i.test(out)) return '--out needs a file name that ends in .html.'
    if (video !== null && !/\.mp4$/i.test(video)) return '--video needs a file name that ends in .mp4.'
    const [since, until] = [FilmArgs.day(get('--since'), 0), FilmArgs.day(get('--until'), 1)]
    if (since === null || until === null) return `${since === null ? '--since' : '--until'} needs a date like 2026-12-31.`
    if (since > until) return '--since is after --until.'
    return { caseName: names[0] ?? null, demo: flags.has('--demo'), about: about as About | null, story, init: get('--init'), out, video, gif: flags.has('--gif'), captions: captions !== 'off', since, until }
  }

  /** the first ms of a local day, or with `add` 1 its last; an open end when not given; null when it is no date */
  private static day(text: string | null, add: 0 | 1): number | null {
    if (text === null) return add === 0 ? -Infinity : Infinity
    const m = DAY.exec(text)
    if (m === null) return null
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
    const real = new Date(y, mo - 1, d)
    if (real.getMonth() !== mo - 1 || real.getDate() !== d) return null
    return new Date(y, mo - 1, d + add).getTime() - add
  }
}
