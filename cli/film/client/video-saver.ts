import type { Film } from './film'

/** Records the film from its own canvas while it plays once, in the browser, and hands over a file. Nothing is sent. */
export class VideoSaver {
  private static readonly TYPES = [
    'video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm',
  ]
  private stopped = false

  constructor(private readonly film: Film, private readonly canvas: HTMLCanvasElement) {}

  static type(supports: (type: string) => boolean): string | null {
    return VideoSaver.TYPES.find(supports) ?? null
  }

  static available(): boolean {
    return typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype
      && VideoSaver.type((t) => MediaRecorder.isTypeSupported(t)) !== null
  }

  cancel(): void {
    this.stopped = true
  }

  /** resolves with the file, or null when cancelled or when the tab was hidden, which stops the frames */
  async record(onTime: (seconds: number) => void): Promise<{ blob: Blob; extension: 'mp4' | 'webm' } | null> {
    const type = VideoSaver.type((t) => MediaRecorder.isTypeSupported(t))
    if (!type) return null
    this.film.render(0)
    const stream = this.canvas.captureStream(60)
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12_000_000 })
    const pieces: Blob[] = []
    recorder.ondataavailable = (e) => { if (e.data.size) pieces.push(e.data) }
    const done = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve()
      recorder.onerror = () => reject(new Error('the browser stopped recording'))
    })
    recorder.start(1000)
    await this.play(onTime)
    if (recorder.state !== 'inactive') recorder.stop()
    await done
    for (const track of stream.getTracks()) track.stop()
    if (this.stopped) return null
    return { blob: new Blob(pieces, { type: type.split(';')[0]! }), extension: type.startsWith('video/mp4') ? 'mp4' : 'webm' }
  }

  private play(onTime: (seconds: number) => void): Promise<void> {
    return new Promise((resolve) => {
      const began = performance.now()
      const frame = (): void => {
        const t = (performance.now() - began) / 1000
        if (document.hidden) this.stopped = true
        if (this.stopped || t >= this.film.end) return resolve()
        this.film.render(t)
        onTime(t)
        requestAnimationFrame(frame)
      }
      frame()
    })
  }
}
