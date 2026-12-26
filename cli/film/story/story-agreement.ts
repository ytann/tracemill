import type { FilmScene, FilmStory } from '../film-story'
import { StoryWords } from './story-words'

type At<K extends FilmScene['kind']> = { s: Extract<FilmScene, { kind: K }>; at: string }
const ROWS_SHOWN = 3
const SIZE: Record<string, number> = { k: 1e3, M: 1e6 }

/** Says where a story no longer agrees with itself, after a line was taken out or a number was changed by hand. */
export class StoryAgreement {
  static notes(story: FilmStory): string[] {
    const of = <K extends FilmScene['kind']>(kind: K): At<K>[] => story.scenes.flatMap((s, i) => (s.kind === kind ? [{ s: s as At<K>['s'], at: `scenes[${i}]` }] : []))
    const [path, count, grids, fields] = [of('path')[0], of('count')[0], of('grid').filter((g) => StoryAgreement.minutes(g.s.noun)), of('field').filter((f) => StoryAgreement.minutes(f.s.noun))]
    const out: string[] = []
    // the scenes of a story typed by hand may be about different things
    const one = story.source !== 'own'
    if (path && count) {
      const [rows, total] = [path.s.rows.length, count.s.total]
      if (rows > total || (one && rows < Math.min(ROWS_SHOWN, total))) out.push(`${path.at}.rows has ${StoryWords.count(rows, 'line')}, but ${count.at}.total is ${total}`)
      const left = [...count.s.sizes]
      const odd = one ? path.s.rows.findIndex((r) => { const k = left.indexOf(r.minutes); if (k !== -1) left.splice(k, 1); return k === -1 }) : -1
      if (odd !== -1) out.push(`${path.at}.rows[${odd}].minutes is ${path.s.rows[odd]!.minutes}, but ${count.at}.sizes has no such number left`)
    }
    const sum = count?.s.sizes.reduce((a, b) => a + b, 0) ?? 0
    for (const g of grids.slice(0, 1)) {
      // a size under a minute is drawn as 1
      if (one && count && sum > 0 && g.s.amount.high === undefined && Math.abs(sum - g.s.amount.low) > count.s.sizes.filter((n) => n === 1).length) out.push(`${count.at}.sizes add up to ${sum}, but ${g.at}.amount is ${g.s.amount.low}`)
      for (const f of one ? fields.slice(0, 1) : []) if (f.s.part.low !== g.s.amount.low) out.push(`${f.at}.part is ${f.s.part.low}, but ${g.at}.amount is ${g.s.amount.low}`)
    }
    story.scenes.forEach((s, i) => out.push(...StoryAgreement.figures(s, `scenes[${i}]`)))
    return out
  }

  /** a number that is written against the dots under it */
  private static figures(s: FilmScene, at: string): string[] {
    const said = s.figure?.value ?? ''
    const wrong = (path: string, text: string, dots: string): string => `${path} says "${text}", but ${dots}`
    switch (s.kind) {
      case 'count': return /^\d+$/.test(said) && ![s.total, s.sizes.length, s.sizes.reduce((a, b) => a + b, 0)].includes(Number(said)) ? [wrong(`${at}.figure.value`, said, `${at}.total is ${s.total}`)] : []
      case 'grid': return s.amount.high === undefined && StoryAgreement.differs(said, s.amount.low, StoryAgreement.minutes(s.noun)) ? [wrong(`${at}.figure.value`, said, `${at}.amount is ${s.amount.low}`)] : []
      case 'field': {
        if (s.part.high !== undefined || !/^[\d.]+%$/.test(said)) return StoryAgreement.minutes(s.noun) && s.part.high === undefined && StoryAgreement.differs(said, s.part.low, true) ? [wrong(`${at}.figure.value`, said, `${at}.part is ${s.part.low}`)] : []
        return StoryAgreement.differs(said.slice(0, -1), (100 * s.part.low) / s.whole, false) ? [wrong(`${at}.figure.value`, said, `${s.part.low} of ${s.whole} is ${StoryWords.share(s.part.low, s.whole)}`)] : []
      }
      case 'split': return /^\d+%$/.test(said) && said !== '0%' && !s.parts.some((p) => `${p.percent}%` === said) ? [wrong(`${at}.figure.value`, said, `no share in ${at}.parts is ${said}`)] : []
      case 'columns': return s.columns.flatMap((c, k) => (c.amount.high === undefined && StoryAgreement.differs(c.text, c.amount.low, StoryAgreement.minutes(s.noun ?? '')) ? [wrong(`${at}.columns[${k}].text`, c.text, `its amount is ${c.amount.low}`)] : []))
      case 'path': return []
    }
  }

  /** false when the text is no single number, or it is the number rounded as written */
  private static differs(text: string, amount: number, minutes: boolean): boolean {
    const m = /^\$?(\d[\d,]*(?:\.(\d+))?)([kM]?)(?: (hours?|min|minutes?|times?))?$/.exec(text.trim())
    if (m === null) return false
    const unit = (SIZE[m[3]!] ?? 1) * (minutes && /^hour/.test(m[4] ?? '') ? 60 : 1)
    return Math.abs(Number(m[1]!.replaceAll(',', '')) * unit - amount) > (unit / 10 ** (m[2]?.length ?? 0)) * 0.5001
  }

  private static minutes(noun: string): boolean {
    return /^min/.test(noun)
  }
}
