import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'bun:test'

import { FilmStories } from './client/film-stories-fixture'
import { FilmCheck } from './film-check-fixture'
import { FilmChrome } from './film-chrome'
import { FilmPage } from './film-page'
import type { FilmStory } from './film-story'
import { FilmVideo } from './film-video'

const dir = mkdtempSync(join(tmpdir(), 'tm-film-spec-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const chrome = await FilmChrome.find()

const evil = '</script><script>window.owned=1</script><img src=x onerror="window.owned=1">\u2028'
const story: FilmStory = {
  ...FilmStories.story([FilmStories.path([FilmStories.row(12, { caption: evil, label: evil })], { heading: evil })]),
  title: evil, covers: evil,
}

describe('film page', () => {
  test('is one file that may not reach the network', async () => {
    const html = await FilmPage.html(FilmStories.all().full!)
    const policy = /Content-Security-Policy" content="([^"]+)"/.exec(html)![1]!
    const script = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'))
    expect(policy).toContain("default-src 'none'")
    expect(policy).toContain(createHash('sha256').update(script).digest('base64'))
    expect(html).not.toMatch(/(src|href)="https?:/)
    expect(html).toContain('Made up for a test')
  })

  test('story text cannot leave its place', async () => {
    const html = await FilmPage.html(story)
    expect(html.match(/<\/script>/g)!.length).toBe(2)
    expect(html).not.toContain('<img')
    const kept = /<script id="story" type="application\/json">(.*?)<\/script>/s.exec(html)![1]!
    expect(JSON.parse(kept)).toEqual(JSON.parse(JSON.stringify(story)))
  })

  test('captions off leaves them out of the file', async () => {
    const said = FilmStories.story([FilmStories.path([FilmStories.row(12, { caption: 'private words' })])])
    expect(await FilmPage.html(said)).toContain('private words')
    expect(await FilmPage.html(said, { captions: false })).not.toContain('private words')
  })
})

describe('text from the log', () => {
  const said = FilmStories.story([
    FilmStories.path([FilmStories.row(12, { label: 'Fix the login', caption: 'no, not that one', marker: { text: 'Always ask Dana', when: 'after' } })], {
      heading: 'After “fix  the login”', opening: { start: { heading: 'fix the login' }, leave: { heading: 'Off' } },
    }),
    { kind: 'columns', heading: 'Goals', noun: 'tokens', columns: [{ label: 'fix the login', amount: { low: 5 }, text: '5' }, { label: 'go', amount: { low: 5 }, text: '5' }, { label: 'Other work', amount: { low: 2 }, text: '2' }] },
    { kind: 'split', heading: 'Going well', parts: [{ label: 'fix the login', percent: 60, tone: 'good' }, { label: 'rest', percent: 40, tone: 'bad' }] },
  ], { title: 'Fix the login', covers: 'Two days. Goals: fix the login, go.', logText: ['fix the login', 'go', 'Always ask Dana', 'no, not that one', ''] })

  test('captions off takes every piece out of the file, wherever it stands', async () => {
    const html = await FilmPage.html(said, { captions: false })
    const kept = JSON.parse(/<script id="story" type="application\/json">(.*?)<\/script>/s.exec(html)![1]!) as FilmStory
    const page = html.slice(0, html.lastIndexOf('<script>'))
    for (const text of [/fix\s+the\s+login/i, /Dana/, /not that one/, /\bgo\b/i, /logText/]) expect(page).not.toMatch(text)
    const [path, columns, split] = kept.scenes as [{ rows: { label: string }[]; heading: string; opening: { start: { heading: string } } }, { columns: { label: string }[] }, { heading: string; parts: { label: string }[] }]
    expect(columns.columns.map((c) => c.label)).toEqual(['Goal 1', 'Goal 2', 'Other work'])
    expect(split.parts.map((p) => p.label)).toEqual(['Part 1', 'rest'])
    expect(split.heading).toBe('Going well')
    expect(path.rows[0]!.label).toBe('Row 1')
    expect(path.opening.start.heading).toBe('On track')
  })

  test('the list itself is never in the file', async () => {
    expect(await FilmPage.html(said)).not.toContain('logText')
    expect(await FilmPage.html(said)).toContain('no, not that one')
  })

  test('texts that do not fit are named in full', () => {
    const long = 'A heading that goes on for so very long that no letter size could ever fit it on one line of a film'
    expect(FilmPage.cuts(FilmStories.story([{ kind: 'grid', heading: long, amount: { low: 5 }, noun: 'cups' }]))).toEqual([long])
    expect(FilmPage.cuts(FilmStories.all().full!)).toEqual([])
    expect(FilmPage.cuts(said, { captions: false })).toEqual([])
  })
})

describe('film video', () => {
  test('says when there is no page to film', async () => {
    const r = await FilmVideo.write(join(dir, 'none.html'), join(dir, 'x.mp4'), {})
    expect(r.ok).toBe(false)
  })

  test('names the GIF after the video', () => {
    expect(FilmVideo.gifPath('/a/b.mp4')).toBe('/a/b.gif')
    expect(FilmVideo.gifPath('/a/b')).toBe('/a/b.gif')
  })
})

describe.skipIf(!chrome)('film page in Chrome', () => {
  test('plays, pauses and scrubs, with hostile text and no error', async () => {
    const path = join(dir, 'evil.html')
    await Bun.write(path, await FilmPage.html(story))
    const page = await FilmChrome.open(chrome!, `file://${path}`)
    try {
      const time = (): Promise<number> => page.evaluate('Number(document.getElementById("time").value)')
      const press = (key: string): Promise<unknown> => page.evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,cancelable:true}))`)
      await page.until('Number(document.getElementById("time").value)>0.3')
      await press(' ')
      const stopped = await time()
      await Bun.sleep(200)
      expect(await time()).toBe(stopped)
      expect(await page.evaluate<string>('document.getElementById("play").textContent')).toBe('Play')
      await press('ArrowRight')
      expect(await time()).toBeCloseTo(stopped + 1, 1)
      await press('Home')
      expect(await time()).toBe(0)
      expect(await page.evaluate<boolean>('window.owned===undefined && document.images.length===0')).toBe(true)
      expect(page.errors).toEqual([])
    } finally {
      await page.close()
    }
  }, 60_000)

  test('player and text are in view together, on a small laptop and a phone', async () => {
    const path = join(dir, 'fit.html')
    await Bun.write(path, await FilmPage.html({ ...FilmStories.all().one!, covers: '15 to 23 December, 68 tasks in shop. A detour runs from your request to your correction. Not measured: money, and work that went wrong without a correction from you.' }))
    const page = await FilmChrome.open(chrome!, `file://${path}`)
    try {
      for (const [width, height] of [[1280, 720], [1440, 900], [380, 760]]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
        await Bun.sleep(100)
        const got = await page.evaluate<{ bottom: number; wide: number; film: number }>(`(()=>{const b=document.querySelector('.covers').getBoundingClientRect().bottom,c=document.getElementById('film').getBoundingClientRect();return{bottom:b,wide:document.documentElement.scrollWidth,film:Math.min(c.height,c.width*1.25)}})()`)
        expect(got.bottom).toBeLessThanOrEqual(height!)
        expect(got.wide).toBeLessThanOrEqual(width!)
        expect(got.film).toBeGreaterThan(400)
      }
    } finally {
      await page.close()
    }
  }, 60_000)

  for (const [name, film] of Object.entries(FilmStories.all())) {
    // every frame of every story takes minutes; TRACEMILL_FILM=1 does it, otherwise the fullest story stands for all
    const every = name === 'full' || process.env.TRACEMILL_FILM === '1'
    test(`${name}: the loop closes${every ? ' and nothing jumps' : ''}`, async () => {
      const path = join(dir, `${name}.html`)
      await Bun.write(path, await FilmPage.html(film))
      const page = await FilmChrome.open(chrome!, `file://${path}#capture`)
      try {
        await page.until('window.film')
        const { seam, jumps } = await FilmCheck.run(page, every)
        expect(seam).toBeLessThan(0.5)
        // text settling on whole pixels gives up to about 0.6, as in the film this one follows
        expect(jumps.filter(([, change]) => change > 0.8)).toEqual([])
        expect(page.errors).toEqual([])
      } finally {
        await page.close()
      }
    }, 120_000)
  }

  test.skipIf(!Bun.which('ffmpeg'))('makes a playable video and leaves nothing half done', async () => {
    const path = join(dir, 'short.html')
    const out = join(dir, 'short.mp4')
    await Bun.write(path, await FilmPage.html(FilmStories.story([])))
    expect(await FilmVideo.write(path, out, { gif: true })).toEqual({ ok: true })
    const bytes = new Uint8Array(await Bun.file(out).slice(4, 8).arrayBuffer())
    expect(new TextDecoder().decode(bytes)).toBe('ftyp')
    expect(await Bun.file(join(dir, 'short.gif')).slice(0, 4).text()).toBe('GIF8')
    expect(await Bun.file(`${out}.part.mp4`).exists()).toBe(false)
  }, 120_000)
})
