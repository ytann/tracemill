/** Says what saving a film takes: one plain line at the start, then a share that updates in place on a terminal. */
export class FilmProgress {
  private last = -1

  /** say: a finished line; live: writes to a terminal, or null when nobody is watching */
  constructor(private readonly say: (line: string) => void, private readonly live: ((text: string) => void) | null) {}

  /** film: length of the film in seconds; browsers: how many share the frames */
  start(film: number, browsers: number): void {
    this.say(`Saving a ${Math.round(film)} s film takes ${FilmProgress.wait(film, browsers)}.`)
  }

  step(done: number, total: number): void {
    const percent = Math.floor(done / Math.max(1, total) * 100)
    if (!this.live || percent === this.last) return
    this.last = percent
    this.live(`\r${percent}% of the frames saved`)
  }

  /** clears the updating line, so what follows starts on a clean one */
  end(): void {
    if (this.live && this.last >= 0) this.live(`\r${' '.repeat(30)}\r`)
    this.last = -1
  }

  /** measured on one machine: about 1.3 s per film second with four browsers, near four times that with one */
  static wait(film: number, browsers: number): string {
    const seconds = film * 1.3 * 4 / Math.max(1, browsers)
    if (seconds < 40) return 'less than a minute'
    const minutes = Math.max(1, Math.round(seconds / 60))
    return minutes === 1 ? 'about a minute' : `about ${minutes} minutes`
  }
}
