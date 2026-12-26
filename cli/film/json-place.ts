const SPACE = /[ \t\n\r]*/y
const TEXT = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y
const PLAIN = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w.])|(?:true|false|null)(?!\w)/y

/** where a text stops being JSON, and what is wrong there */
class Broken extends Error {
  constructor(readonly at: number, message: string) { super(message) }
}

/** Finds the first mistake in a JSON file. `JSON.parse` says that there is one, but not where. */
export class JsonPlace {
  private at = 0
  private constructor(private readonly text: string) {}

  /** "line 3, column 5: a comma is missing"; null when the text is JSON */
  static problem(text: string): string | null {
    const p = new JsonPlace(text)
    try {
      p.value()
      p.skip()
      if (p.at < text.length) p.fail('nothing should come after the end of the story')
      return null
    } catch (e) {
      if (e instanceof RangeError) return 'it is nested too deeply'
      if (!(e instanceof Broken)) throw e
      const before = text.slice(0, e.at).split('\n')
      return `line ${before.length}, column ${before.at(-1)!.length + 1}: ${e.message}`
    }
  }

  private value(): void {
    this.skip()
    const c = this.text[this.at]
    if (c === '{') return this.list('}', () => {
      if (this.text[this.at] !== '"') this.fail('a field name in "double quotes" is expected')
      this.string()
      this.skip()
      if (this.text[this.at] !== ':') this.fail('a colon is missing after the field name')
      this.at++
      this.value()
    })
    if (c === '[') return this.list(']', () => this.value())
    if (c === '"') return this.string()
    if (!this.take(PLAIN)) this.fail(c === undefined ? 'the file ends too early' : c === "'" || c === '“' ? 'text needs straight "double quotes"' : 'a value is expected')
  }

  private list(end: string, entry: () => void): void {
    this.at++
    this.skip()
    if (this.text[this.at] === end) return void this.at++
    for (;;) {
      entry()
      this.skip()
      const c = this.text[this.at]
      if (c === end) return void this.at++
      if (c === undefined) this.fail(`the file ends too early, a ${end} is missing`)
      if (c !== ',') this.fail(`a comma or a ${end} is missing`)
      const comma = this.at++
      this.skip()
      if (this.text[this.at] === end) {
        this.at = comma
        this.fail(`there is a comma too many before the ${end}`)
      }
    }
  }

  private string(): void {
    if (!this.take(TEXT)) this.fail('this text has no closing quote, or a line break or a single \\ in it')
  }

  private skip(): void {
    this.take(SPACE)
  }

  private take(shape: RegExp): boolean {
    shape.lastIndex = this.at
    if (!shape.test(this.text)) return false
    this.at = shape.lastIndex
    return true
  }

  private fail(message: string): never {
    throw new Broken(this.at, message)
  }
}
