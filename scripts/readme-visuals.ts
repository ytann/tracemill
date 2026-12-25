// Records the README's pictures from the real report with its made-up project. bun scripts/readme-visuals.ts [--out docs/readme]. Needs Chrome, IBM Plex, Comic Neue and ffmpeg.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { ThemeName } from './capture/capture-page'
import { CdpClient } from './capture/cdp-client'
import { ChromeLauncher } from './capture/chrome-launcher'
import { FixtureBuilder } from './capture/fixture-builder'
import { GettingStartedPictures } from './capture/getting-started-pictures'
import { GifRecorder, type Clip } from './capture/gif-recorder'

const FPS = 15
const PAGE: Clip = { x: 16, y: 176, width: 1408, height: 760 }
const STILLS: { name: string; route: string; clip: Clip; window?: number }[] = [
  { name: 'flow', route: '#work/flow', clip: { x: 60, y: 250, width: 700, height: 566 } },
]

/** one step of a film: do something (or nothing), then let the page move for so many seconds */
interface Beat { seconds: number; hover?: string; click?: string }
interface Film { name: string; route: string; clip: Clip; beats: Beat[] }

const FILMS: Film[] = [
  // the score counts up, the steps draw in, the calls fill in, then two calls are pointed at
  { name: 'overview', route: '#overview', clip: PAGE, beats: [{ seconds: 5 }, { hover: '.tm-ofs-node:nth-of-type(5)', seconds: 1.5 }, { hover: '.tm-ocf-dot:nth-of-type(38)', seconds: 2.5 }] },
  // one mistake's story, then the next one's
  { name: 'mistakes', route: '#problems/mistakes', clip: { ...PAGE, height: 720 }, beats: [{ seconds: 4 }, { click: '.tm-t2-item:nth-of-type(2)', seconds: 3.5 }] },
  // the tokens flow in, then one name is followed from start to end
  { name: 'cost', route: '#work/cost', clip: { ...PAGE, height: 680 }, beats: [{ seconds: 3.5 }, { click: '[data-node="1:loop"]', seconds: 3.5 }] },
  // what comes next, on sample data: the line rises as fixes are added
  { name: 'growth', route: '#problems/growth?sample=1', clip: { ...PAGE, height: 704 }, beats: [{ seconds: 5 }, { click: '[data-fix="safe-edit"] .tm-hgchart-pin-label', seconds: 2.5 }] },
]

/** Makes every picture the README shows, in light and dark. */
export class ReadmeVisuals {
  static async run(out: string): Promise<void> {
    mkdirSync(out, { recursive: true })
    const tmp = mkdtempSync(join(tmpdir(), 'tm-readme-'))
    const chrome = await new ChromeLauncher().start()
    try {
      const cdp = await CdpClient.connect(chrome.wsUrl)
      const { file } = await new FixtureBuilder(tmp).build('demo')
      await Promise.all((['light', 'dark'] as const).map(async (theme) => {
        await Promise.all(FILMS.map((film) => ReadmeVisuals.film(cdp, file, theme, film, tmp, out)))
        for (const { name, ...still } of STILLS) {
          const page = await GifRecorder.open(cdp, { file, theme, ...still, scale: 2 })
          await page.finish()
          writeFileSync(join(out, `${name}-${theme}.png`), await page.picture())
          await page.close()
        }
      }))
      await GettingStartedPictures.make(cdp, file, tmp, out)
    } finally {
      await chrome.stop()
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  private static async film(cdp: CdpClient, file: string, theme: ThemeName, film: Film, tmp: string, out: string): Promise<void> {
    const page = await GifRecorder.open(cdp, { file, theme, route: film.route, clip: film.clip, scale: 0.8 })
    const frames = mkdtempSync(join(tmp, `${film.name}-${theme}-`))
    let n = 0
    for (const beat of film.beats) {
      if (beat.hover) await page.hover(beat.hover)
      if (beat.click) await page.click(beat.click)
      for (let i = 0; i < beat.seconds * FPS; i++) {
        await page.tick(1000 / FPS)
        writeFileSync(join(frames, `${String(n++).padStart(4, '0')}.png`), await page.picture())
      }
    }
    await page.close()
    const p = Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-framerate', String(FPS), '-i', join(frames, '%04d.png'), '-vf', 'split[a][b];[a]palettegen=max_colors=96:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', join(out, `${film.name}-${theme}.gif`)])
    if (p.exitCode !== 0) throw new Error(`ffmpeg: ${p.stderr.toString()}`)
  }
}

if (import.meta.main) {
  const i = process.argv.indexOf('--out')
  await ReadmeVisuals.run(i > 0 ? process.argv[i + 1]! : 'docs/readme')
}
