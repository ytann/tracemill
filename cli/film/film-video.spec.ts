import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'bun:test'

import { FilmStories } from './client/film-stories-fixture'
import { FilmChrome } from './film-chrome'
import { FilmPage } from './film-page'

const dir = mkdtempSync(join(tmpdir(), 'tm-video-spec-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const chrome = await FilmChrome.find()
const ffmpeg = Bun.which('ffmpeg')
const module = join(import.meta.dir, 'film-video.ts')
const page = join(dir, 'film.html')
await Bun.write(page, await FilmPage.html(FilmStories.all().one!))

/** saves a film in a process of its own, whose temporary folder and PATH the test controls */
function save(name: string, path: string): { proc: Bun.Subprocess<'ignore', 'pipe', 'inherit'>; temp: string; out: string } {
  const temp = join(dir, `${name}-temp`)
  mkdirSync(temp)
  const out = join(dir, `${name}.mp4`)
  const code = `const { FilmVideo } = await import(${JSON.stringify(module)}); console.log(JSON.stringify(await FilmVideo.write(${JSON.stringify(page)}, ${JSON.stringify(out)}, { gif: true })))`
  const proc = Bun.spawn([process.execPath, '-e', code], { env: { ...process.env, PATH: path, TMPDIR: temp }, stdin: 'ignore', stdout: 'pipe', stderr: 'inherit' })
  return { proc, temp, out }
}

describe('the browser a film is saved with', () => {
  test('only its own address on this machine is accepted', () => {
    expect(FilmChrome.own('ws://127.0.0.1:9333/devtools/page/A', 9333)).toBe('ws://127.0.0.1:9333/devtools/page/A')
    for (const other of ['ws://example.com:9333/x', 'ws://127.0.0.1:9334/x', 'wss://127.0.0.1:9333/x', 'ws://127.0.0.1.example.com:9333/x', 'ws://a@127.0.0.1:9333/x']) {
      expect(() => FilmChrome.own(other, 9333)).toThrow('not its own')
    }
  })

  test('only a page on this machine is opened', async () => {
    await expect(FilmChrome.open('/no/such/chrome', 'https://example.com')).rejects.toThrow('on this machine')
  })
})

describe('what is missing is named', () => {
  const bin = join(dir, 'bin')
  mkdirSync(bin)

  // Chrome is also looked for in fixed places on macOS and Windows, where an empty PATH does not hide it
  test.skipIf(process.platform !== 'linux')('both', async () => {
    const { proc } = save('none', join(dir, 'empty'))
    expect(JSON.parse(await new Response(proc.stdout).text())).toEqual({ ok: false, reason: 'Chrome or Chromium and ffmpeg not found. Open the page and use its Save video button instead.' })
  })

  test.skipIf(!chrome || process.platform !== 'linux')('ffmpeg alone', async () => {
    symlinkSync(chrome!, join(bin, 'google-chrome'))
    const { proc } = save('no-ffmpeg', bin)
    expect(JSON.parse(await new Response(proc.stdout).text()).reason).toStartWith('ffmpeg not found.')
  })
})

describe.skipIf(!chrome || !ffmpeg || process.platform === 'win32')('a save that is stopped', () => {
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) {
    test(`${signal} leaves no browser, folder or half a video`, async () => {
      const { proc, temp, out } = save(signal, process.env.PATH!)
      const half = `${out}.part.mp4`
      for (let i = 0; i < 600 && !existsSync(half); i++) await Bun.sleep(50)
      expect(existsSync(half)).toBe(true)
      expect(readdirSync(temp).some((n) => n.startsWith('tm-film-'))).toBe(true)
      proc.kill(signal)
      expect(await proc.exited).toBe(code)
      await Bun.sleep(300)
      expect(readdirSync(temp).filter((n) => n.startsWith('tm-film-'))).toEqual([])
      expect(readdirSync(dir).filter((n) => n.startsWith(`${signal}.mp4`))).toEqual([])
      expect(Bun.spawnSync(['pgrep', '-f', `user-data-dir=${temp}`]).stdout.toString()).toBe('')
    }, 60_000)
  }

  test('a failing encoder is reported and tidied up too', async () => {
    const bin = join(dir, 'broken')
    mkdirSync(bin)
    symlinkSync(chrome!, join(bin, 'google-chrome'))
    await Bun.write(join(bin, 'ffmpeg'), '#!/bin/sh\necho "no such encoder" >&2\nexit 1\n')
    Bun.spawnSync(['chmod', '+x', join(bin, 'ffmpeg')])
    const { proc, temp } = save('broken', `${bin}:/usr/bin:/bin`)
    const said = JSON.parse(await new Response(proc.stdout).text()) as { ok: boolean; reason: string }
    expect(said).toEqual({ ok: false, reason: 'ffmpeg failed: no such encoder' })
    expect(readdirSync(temp).filter((n) => n.startsWith('tm-film-'))).toEqual([])
    expect(readdirSync(dir).filter((n) => n.startsWith('broken.mp4'))).toEqual([])
  }, 60_000)
})

describe.skipIf(!chrome)('the Save video button', () => {
  const press = 'document.getElementById("save").click()'
  const note = 'document.getElementById("note").textContent'

  /** the page with the file it would hand over kept, and mp4 unknown to the browser when asked */
  async function open(mp4: boolean): Promise<FilmChrome> {
    const path = join(dir, 'short.html')
    await Bun.write(path, await FilmPage.html(FilmStories.story([])))
    const c = await FilmChrome.open(chrome!, `file://${path}`)
    await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const can = MediaRecorder.isTypeSupported.bind(MediaRecorder)
      ${mp4 ? '' : "MediaRecorder.isTypeSupported = (t) => !t.includes('mp4') && can(t)"}
      const make = URL.createObjectURL.bind(URL)
      URL.createObjectURL = (b) => { window.kept = b; return make(b) }
      HTMLAnchorElement.prototype.click = function () { window.name1 = this.download }` })
    await c.send('Page.reload')
    await Bun.sleep(500)
    await c.until('document.getElementById("save") && Number(document.getElementById("time").value) > 0')
    return c
  }

  test('falls back to webm where mp4 is unknown', async () => {
    const c = await open(false)
    try {
      await c.evaluate(press)
      await c.until(`/Saved|Not saved|cannot/.test(${note})`)
      expect(await c.evaluate<string>(note)).toBe('Saved a-made-up-film.webm')
      const bytes = await c.evaluate<string>('new Promise(d=>{const r=new FileReader();r.onload=()=>d(r.result);r.readAsDataURL(window.kept)})')
      expect(bytes).toStartWith('data:video/webm')
      const file = join(dir, 'saved.webm')
      await Bun.write(file, Buffer.from(bytes.split(',')[1]!, 'base64'))
      const probe = Bun.which('ffprobe')
      if (probe) {
        const read = Bun.spawnSync([probe, '-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames', '-of', 'csv=p=0', file])
        const [codec, width, height, frames] = read.stdout.toString().trim().split(',')
        expect([codec, width, height]).toEqual(['vp9', '1080', '1350'])
        expect(Number(frames)).toBeGreaterThan(20)
      }
      expect(c.errors).toEqual([])
    } finally {
      await c.close()
    }
  }, 60_000)

  test('pressed again it stops, saves nothing, and the film can be played', async () => {
    const c = await open(true)
    try {
      await c.evaluate(press)
      await c.until(`/Recording/.test(${note})`)
      await c.evaluate(press)
      await c.until(`/Not saved/.test(${note})`)
      expect(await c.evaluate<string>('[document.getElementById("save").textContent, document.getElementById("play").disabled, window.kept === undefined].join()')).toBe('Save video,false,true')
      expect(c.errors).toEqual([])
    } finally {
      await c.close()
    }
  }, 60_000)
})
