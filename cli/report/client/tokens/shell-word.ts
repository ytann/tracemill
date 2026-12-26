/** One word of a command to paste. Names come from the log, so anything but plain characters is quoted and control characters are dropped. */
export class ShellWord {
  static of(text: string): string {
    // eslint-disable-next-line no-control-regex
    const clean = text.replace(/[\u0000-\u001f\u007f]/g, '')
    return /^[\w./:@+-]+$/.test(clean) ? clean : `'${clean.replace(/'/g, `'\\''`)}'`
  }
}
