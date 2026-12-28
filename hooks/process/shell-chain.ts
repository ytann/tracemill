/** `before` is the operator in front: '' for the first, then '&&', '||', '|', '&' or ';' (also for a new line); `background` on the last part when the command ends in `&` */
export interface ShellPart { before: string; text: string; background?: true }

/** splits a shell command into its simple commands; quoted text, substitutions and heredoc bodies are blanked */
export class ShellChain {
  static parts(command: string): ShellPart[] {
    const out: ShellPart[] = []
    let before = ''
    let text = ''
    let closedBy = ''
    const end = (next: string): void => {
      const t = text.trim()
      if (t !== '') out.push({ before, text: t })
      if (t !== '' || next !== '') closedBy = next
      // `a &&` then a new line: the stronger operator stays
      if (t !== '' || before === '') before = out.length === 0 ? '' : next
      text = ''
    }
    const heredocs: string[] = []
    let i = 0
    while (i < command.length) {
      const c = command[i]!
      const two = command.slice(i, i + 2)
      if (c === '\\') {
        text += command[i + 1] === '\n' ? ' ' : command.slice(i, i + 2)
        i += 2
      } else if (c === "'" || c === '"' || c === '`' || two === '$(') {
        i = ShellChain.skip(command, i)
        text += c === '$' ? '$()' : c + c
      } else if (two === '<<' && command[i + 2] !== '<') {
        const m = /^<<-?\s*(['"]?)([\w.-]+)\1/.exec(command.slice(i))
        if (m) heredocs.push(m[2]!)
        i += m ? m[0].length : 2
      } else if (c === '\n') {
        i += 1
        while (heredocs.length > 0) i = ShellChain.afterHeredoc(command, i, heredocs.shift()!)
        end(';')
      } else if (two === '&&' || two === '||') {
        end(two)
        i += 2
      } else if (c === ';' || c === '|' || (c === '&' && command[i - 1] !== '>' && command[i + 1] !== '>')) {
        end(c)
        i += 1
      } else if (c === '(' || c === ')') {
        text += ' '
        i += 1
      } else {
        text += c
        i += 1
      }
    }
    end('')
    const last = out[out.length - 1]
    if (closedBy === '&' && last !== undefined) last.background = true
    return out
  }

  /** the index after the quoted text or substitution that starts at `i`; the end of the command when it never closes */
  private static skip(s: string, i: number): number {
    if (s[i] === "'" || s[i] === '`') {
      const close = s.indexOf(s[i]!, i + 1)
      return close < 0 ? s.length : close + 1
    }
    const quoted = s[i] === '"'
    let j = i + (quoted ? 1 : 2)
    let depth = 1
    while (j < s.length) {
      if (s[j] === '\\') j += 2
      else if (quoted && s[j] === '"') return j + 1
      else if (s.startsWith('$(', j)) j = ShellChain.skip(s, j)
      else if (quoted) j += 1
      else if (s.startsWith('<<', j) && s[j + 2] !== '<') {
        const m = /^<<-?\s*(['"]?)([\w.-]+)\1[^\n]*\n/.exec(s.slice(j))
        j = m ? ShellChain.afterHeredoc(s, j + m[0].length, m[2]!) : j + 2
      } else if (s[j] === "'" || s[j] === '"' || s[j] === '`') j = ShellChain.skip(s, j)
      else {
        if (s[j] === '(') depth += 1
        if (s[j] === ')') depth -= 1
        j += 1
        if (depth === 0) return j
      }
    }
    return s.length
  }

  /** the index after the closing word of a heredoc whose body starts at `from` */
  private static afterHeredoc(s: string, from: number, word: string): number {
    let i = from
    while (i < s.length) {
      const nl = s.indexOf('\n', i)
      const stop = nl < 0 ? s.length : nl
      const line = s.slice(i, stop).trim()
      if (line === word) return stop
      i = stop + 1
    }
    return s.length
  }
}
