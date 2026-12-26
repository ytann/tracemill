import type { Film } from './film'
import { VideoSaver } from './video-saver'

/** Play, pause, scrub and save. With reduced motion the film waits on a full picture. */
export class Player {
  private static readonly SKIP = 1
  private playing: boolean
  private t: number
  private last = 0
  private saver: VideoSaver | null = null

  constructor(
    private readonly film: Film,
    private readonly canvas: HTMLCanvasElement,
    private readonly toggle: HTMLButtonElement,
    private readonly bar: HTMLInputElement,
    private readonly save: HTMLButtonElement,
    private readonly note: HTMLElement,
    private readonly name: string,
    still: boolean,
  ) {
    this.playing = !still
    this.t = still ? film.poster : 0
    bar.max = String(film.end)
    toggle.addEventListener('click', () => this.setPlaying(!this.playing))
    bar.addEventListener('input', () => this.seek(Number(bar.value)))
    save.addEventListener('click', () => void this.saveVideo())
    if (!VideoSaver.available()) {
      save.disabled = true
      note.textContent = 'This browser cannot save video. Use film --video instead.'
    }
    document.addEventListener('keydown', (e) => this.key(e))
  }

  start(): void {
    this.setPlaying(this.playing)
    this.draw()
    requestAnimationFrame((now) => this.frame(now))
  }

  private frame(now: number): void {
    if (this.playing && !this.saver) {
      this.t = (this.t + Math.min(0.05, Math.max(0, (now - this.last) / 1000))) % this.film.end
      this.draw()
    }
    this.last = now
    requestAnimationFrame((next) => this.frame(next))
  }

  private draw(): void {
    this.film.render(this.t)
    this.bar.value = String(this.t)
    this.bar.setAttribute('aria-valuetext', `${Math.round(this.t)} of ${Math.round(this.film.end)} seconds`)
  }

  private setPlaying(on: boolean): void {
    this.playing = on
    this.toggle.textContent = on ? 'Pause' : 'Play'
  }

  private seek(t: number): void {
    if (this.saver) return
    this.t = Math.max(0, Math.min(this.film.end - 0.01, t))
    this.setPlaying(false)
    this.draw()
  }

  private key(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    // a focused button answers space and enter itself
    if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) this.setPlaying(!this.playing)
    else if (e.key === 'ArrowRight') this.seek(this.t + Player.SKIP)
    else if (e.key === 'ArrowLeft') this.seek(this.t - Player.SKIP)
    else if (e.key === 'Home') this.seek(0)
    else if (e.key === 'End') this.seek(this.film.end)
    else return
    e.preventDefault()
  }

  private async saveVideo(): Promise<void> {
    if (this.saver) return this.saver.cancel()
    const saver = this.saver = new VideoSaver(this.film, this.canvas)
    this.save.textContent = 'Stop saving'
    this.bar.disabled = this.toggle.disabled = true
    try {
      const file = await saver.record((t) => {
        this.bar.value = String(t)
        this.note.textContent = `Recording ${Math.floor(t)} of ${Math.ceil(this.film.end)} seconds. Keep this tab in front.`
      })
      if (file) {
        const link = document.createElement('a')
        link.href = URL.createObjectURL(file.blob)
        link.download = `${this.name}.${file.extension}`
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
        this.note.textContent = `Saved ${link.download}`
      } else this.note.textContent = 'Not saved: the recording was stopped.'
    } catch (err) {
      this.note.textContent = `Not saved: ${err instanceof Error ? err.message : 'recording failed'}.`
    } finally {
      this.saver = null
      this.save.textContent = 'Save video'
      this.bar.disabled = this.toggle.disabled = false
      this.draw()
    }
  }
}
