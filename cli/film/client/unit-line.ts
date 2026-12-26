/** The line that says what one mark stands for, kept true when the player changes the scale. */
export class UnitLine {
  private static readonly SHAPE = /^(1 (?:[\p{L}-]+ )*?(?:dot|circle|mark|square) = )(\D*?)(\d+(?:,\d{3})*(?:\.\d+)?)([kKmM]?)(\s*)(\S*)(.*)$/u

  /** the number the story's own line gives, e.g. 1 in "1 dot = 1 minute, active time" */
  static declared(unit: string | undefined): number | undefined {
    const m = UnitLine.SHAPE.exec(unit ?? '')
    if (!m || m[4]) return undefined
    const n = Number(m[3]!.replaceAll(',', ''))
    return n > 0 ? n : undefined
  }

  static write(given: string | undefined, step: number, noun: string): string {
    if (!given) return `1 dot = ${UnitLine.amount(step, noun)}`
    const m = UnitLine.SHAPE.exec(given)
    if (!m) return step === 1 ? given : `${given} · 1 dot = ${UnitLine.amount(step, noun)}`
    const [, head, before, number, suffix, , word, rest] = m
    const said = Number(number!.replaceAll(',', ''))
    // a bare number says nothing; the noun completes it
    if (!before && !suffix && noun && (!word || /^[,.;]/.test(word))) return `${head}${UnitLine.amount(step, noun)}${word}${rest}`
    // a suffix ("1M") is part of the unit, so the step counts in those
    if (said === step || (suffix && step === 1)) return given
    if (suffix) return `${head}${before}${UnitLine.number(said * step)}${suffix}${m[5]}${word}${rest}`
    if (!word || /^[%,.;]/.test(word)) return `${head}${before}${UnitLine.number(step)}${m[5]}${word}${rest}`
    const comma = /^(.*?)([,.;:]?)$/.exec(word)!
    return `${head}${before}${UnitLine.amount(step, comma[1]!)}${comma[2]}${rest}`
  }

  /** "5 minutes", "1 hour", "1 minute" */
  static amount(step: number, noun: string): string {
    const name = noun.split(',')[0]!.trim()
    if (/^min(ute)?s?$/.test(name) && step >= 60 && step % 60 === 0) return UnitLine.amount(step / 60, 'hours')
    if (!name) return UnitLine.number(step)
    const words = name.split(' ')
    // the word that carries the number: the first plural one, else the last before "of"
    const many = words.findIndex((w) => UnitLine.single(w) !== w)
    if (step === 1 && many >= 0) words[many] = UnitLine.single(words[many]!)
    if (step !== 1 && many < 0) {
      const of = words.indexOf('of')
      const at = of > 0 ? of - 1 : words.length - 1
      words[at] = UnitLine.plural(words[at]!)
    }
    return `${UnitLine.number(step)} ${words.join(' ')}`
  }

  static number(n: number): string {
    if (n >= 1e6) return `${Number((n / 1e6).toFixed(1))}M`
    return n.toLocaleString('en-US', { maximumFractionDigits: 6 })
  }

  private static readonly IRREGULAR: Record<string, string> = { people: 'person', children: 'child' }

  private static plural(word: string): string {
    if (word.length < 3 || !/^[a-z]+$/i.test(word)) return word
    const known = Object.entries(UnitLine.IRREGULAR).find(([, one]) => one === word)
    if (known) return known[0]
    if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`
    return /(s|x|ch|sh)$/.test(word) ? `${word}es` : `${word}s`
  }

  private static single(word: string): string {
    if (UnitLine.IRREGULAR[word]) return UnitLine.IRREGULAR[word]!
    if (/(ss|us|is)$/.test(word) || word.length < 4) return word
    if (/(sses|xes|ches|shes)$/.test(word)) return word.slice(0, -2)
    return word.endsWith('ies') ? `${word.slice(0, -3)}y` : word.replace(/s$/, '')
  }
}
