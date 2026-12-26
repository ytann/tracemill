import { chmodSync, renameSync, rmSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { FilmChrome } from './film-chrome'
import type { FilmProgress } from './film-progress'

export interface FilmVideoOptions {
  gif?: boolean
  /** told once the film is open, and after every round of frames */
  progress?: FilmProgress
}

/** Turns a film page into a video file: every frame is drawn in headless Chrome and piped to ffmpeg. */
export class FilmVideo {
  static readonly RATE = 60

  static async write(htmlPath: string, out: string, opts: FilmVideoOptions = {}): Promise<{ ok: true } | { ok: false; reason: string }> {
    const binary = await FilmChrome.find()
    const ffmpeg = Bun.which('ffmpeg')
    const missing = [binary ? '' : 'Chrome or Chromium', ffmpeg ? '' : 'ffmpeg'].filter(Boolean)
    if (!binary || !ffmpeg) return { ok: false, reason: `${missing.join(' and ')} not found. Open the page and use its Save video button instead.` }
    if (!await Bun.file(htmlPath).exists()) return { ok: false, reason: `No film page at ${htmlPath}` }
    // written beside the target first, so a failure never leaves half a video under the final name
    const part = `${out}.part.mp4`
    const gifPart = `${out}.part.gif`
    const tidy = (): void => [part, gifPart].forEach((path) => rmSync(path, { force: true }))
    const release = FilmVideo.onStop(tidy)
    const lanes: FilmChrome[] = []
    try {
      const url = `${pathToFileURL(resolve(htmlPath)).href}#capture`
      // packing a frame takes far longer than drawing it, so a few browsers share the frames
      const opened = await Promise.allSettled(Array.from({ length: Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3))) }, () => FilmChrome.open(binary, url)))
      for (const o of opened) if (o.status === 'fulfilled') lanes.push(o.value)
      if (!lanes.length) throw (opened[0] as PromiseRejectedResult).reason
      await Promise.all(lanes.map((lane) => lane.until('window.film')))
      await FilmVideo.frames(lanes, ffmpeg, part, opts.progress)
      const wrong = lanes.flatMap((lane) => lane.errors)[0]
      if (wrong) return { ok: false, reason: `The film page reported an error: ${wrong}` }
      if (opts.gif) await FilmVideo.gif(ffmpeg, part, gifPart)
      chmodSync(part, 0o600)
      renameSync(part, out)
      if (opts.gif) renameSync(gifPart, FilmVideo.gifPath(out))
      return { ok: true }
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) }
    } finally {
      opts.progress?.end()
      await Promise.all(lanes.map((lane) => lane.close()))
      tidy()
      release()
    }
  }

  private static encoder: Bun.Subprocess | null = null

  /** Ctrl+C or a stop from outside: end our own browsers and encoder, remove what is half done, then leave. Returns the undo. */
  private static onStop(tidy: () => void): () => void {
    const codes = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const
    const handlers = Object.entries(codes).map(([signal, code]) => {
      const handler = (): void => {
        FilmVideo.encoder?.kill('SIGKILL')
        FilmChrome.stopAll()
        tidy()
        process.exit(code)
      }
      process.on(signal, handler)
      return () => { process.off(signal, handler) }
    })
    return () => { for (const undo of handlers) undo() }
  }

  static gifPath(out: string): string {
    return /\.\w+$/.test(out) ? out.replace(/\.\w+$/, '.gif') : `${out}.gif`
  }

  private static async frames(lanes: FilmChrome[], ffmpeg: string, out: string, progress?: FilmProgress): Promise<void> {
    const count = Math.round(await lanes[0]!.evaluate<number>('film.end') * FilmVideo.RATE)
    const proc = Bun.spawn([
      ffmpeg, '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FilmVideo.RATE), '-c:v', 'png', '-i', '-',
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-crf', '16', '-movflags', '+faststart', out,
    ], { stdin: 'pipe', stdout: 'ignore', stderr: 'pipe' })
    FilmVideo.encoder = proc
    const said = new Response(proc.stderr).text()
    const batch = 16
    progress?.start(count / FilmVideo.RATE, lanes.length)
    try {
      for (let i = 0; i < count; i += batch * lanes.length) {
        const shots = await Promise.all(lanes.map((lane, k) => {
          const from = i + k * batch
          return from < count ? lane.evaluate<string[]>(FilmVideo.shoot(from, Math.min(batch, count - from))) : []
        }))
        for (const shot of shots.flat()) proc.stdin.write(Buffer.from(shot, 'base64'))
        await proc.stdin.flush()
        progress?.step(Math.min(count, i + batch * lanes.length), count)
      }
      await proc.stdin.end()
    } catch (err) {
      proc.kill()
      const text = (await said).trim()
      throw text ? new Error(`ffmpeg failed: ${text.split('\n')[0]}`) : err
    }
    if (await proc.exited) throw new Error(`ffmpeg failed: ${(await said).trim().split('\n')[0]}`)
  }

  /** page code that draws n frames from the i-th on; the browser packs them side by side on its own threads */
  private static shoot(i: number, n: number): string {
    return `Promise.all(Array.from({length:${n}},(_,k)=>new Promise((done,fail)=>{
      film.render((${i}+k)/${FilmVideo.RATE})
      document.getElementById('film').toBlob(b=>{
        if(!b)return fail(new Error('a frame could not be read'))
        const r=new FileReader();r.onload=()=>done(r.result.split(',')[1]);r.onerror=()=>fail(r.error);r.readAsDataURL(b)
      },'image/png')
    })))`
  }

  private static async gif(ffmpeg: string, video: string, out: string): Promise<void> {
    const proc = Bun.spawn([
      ffmpeg, '-y', '-loglevel', 'error', '-i', video, '-vf',
      'fps=20,scale=540:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=48[p];[b][p]paletteuse=dither=none', out,
    ], { stdout: 'ignore', stderr: 'pipe' })
    FilmVideo.encoder = proc
    const said = await new Response(proc.stderr).text()
    if (await proc.exited) throw new Error(`the GIF could not be made: ${said.trim().split('\n')[0]}`)
    chmodSync(out, 0o600)
  }
}
