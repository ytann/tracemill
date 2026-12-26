/** a run of this many words in common is taken as the user's own text */
const RUN = 3
/** scripts without spaces: each character counts as a word */
const TOKEN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])[\p{L}\p{N}\p{M}])+/gu
const COMMON = new Set('about after again also back because been before being could does done down each every first from have here into just like made make many more most much need only other over same should some than that their them then there these they thing this those time very want well were what when where which while will with work would your'.split(' '))

/** Finds the words of a list of typed texts in another text, whatever the case and the punctuation. */
export class TypedWords {
  private readonly runs = new Set<string>()
  /** texts too short to hold a run */
  private readonly short = new Set<string>()
  private readonly notable = new Set<string>()
  readonly none: boolean

  constructor(texts: string[]) {
    const all = texts.map((t) => TypedWords.tokens(t)).filter((w) => w.length > 0)
    this.none = all.length === 0
    for (const words of all) {
      if (words.length < RUN) this.short.add(words.join(' '))
      for (let i = 0; i + RUN <= words.length; i++) this.runs.add(words.slice(i, i + RUN).join(' '))
      for (const w of words) if (w.length > 3 && !COMMON.has(w)) this.notable.add(w)
    }
  }

  /** holds a run of a typed text, or is a short one as a whole */
  in(text: string): boolean {
    const words = TypedWords.tokens(text)
    return this.short.has(words.join(' ')) || words.some((_, i) => i + RUN <= words.length && this.runs.has(words.slice(i, i + RUN).join(' ')))
  }

  /** has a telling word in common with a typed text */
  near(text: string): boolean {
    return TypedWords.tokens(text).some((w) => this.notable.has(w))
  }

  private static tokens(text: string): string[] {
    // letters that cannot be seen would hide a word
    return (text.replace(/\p{Cf}/gu, '').normalize('NFKC').match(TOKEN) ?? []).map((w) => w.normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase().toLowerCase()).filter((w) => w !== '')
  }
}
