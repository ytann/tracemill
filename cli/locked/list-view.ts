import { JudgeText } from '../judge/judge-text'

const HIDDEN = /[\p{C}\u2028\u2029]/gu
/** text a person or an agent wrote about an item */
const SHOWN = new Set(['title', 'note', 'reason'])

/** an answer made safe to print: text from the list and from checks is data */
export class ListView {
  /** every text in the answer is cleaned; a check command is shown in full, as it will run */
  static clean(value: unknown, key = '', check: (command: string) => string = ListView.command): unknown {
    if (typeof value === 'string') {
      if (key === 'check') return check(value)
      return SHOWN.has(key) ? ListView.text(value) : JudgeText.clean(value, 300)
    }
    if (Array.isArray(value)) return value.map((v) => ListView.clean(v, key, check))
    if (typeof value !== 'object' || value === null) return value
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, ListView.clean(v, k, check)]))
  }

  /** the answer as JSON: a check command is given as it is, and hidden characters are written as JSON escapes, so that reading it gives them back */
  static json(value: unknown, space?: number): string {
    // the line breaks of the layout are the only real control characters JSON.stringify leaves
    return JSON.stringify(ListView.clean(value, '', (c) => c), null, space).replace(HIDDEN, (c) =>
      c === '\n' ? c : Array.from({ length: c.length }, (_, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''))
  }

  /** a title, note or reason: hidden and direction characters are written out */
  static text(value: string, max = 300): string {
    return JudgeText.clean(value.replace(HIDDEN, ListView.escape), max)
  }

  /** quoted, with every hidden character written out: nothing is cut or left out */
  static command(text: string): string {
    return JSON.stringify(text).replace(HIDDEN, ListView.escape)
  }

  private static escape(c: string): string {
    return `\\u{${c.codePointAt(0)!.toString(16)}}`
  }
}
