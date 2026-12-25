import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { CdpClient } from './cdp-client'
import { GettingStartedSketch } from './getting-started-sketch'
import { GifRecorder, type Shot } from './gif-recorder'
import { TerminalScenes } from './terminal-scenes'

const FPS = 12
const WIDE = 1100
const PAGE = { x: 16, y: 176, width: 1408, height: 760 }

/** The two pictures of "Get going": the sketch of the four steps, and a short film of them. */
export class GettingStartedPictures {
  /** `report` is the made-up project's page; `tmp` is for working files */
  static async make(cdp: CdpClient, report: string, tmp: string, out: string): Promise<void> {
    await GettingStartedPictures.sketches(cdp, tmp, out)
    await GettingStartedPictures.film(cdp, report, tmp, out)
  }

  private static async sketches(cdp: CdpClient, tmp: string, out: string): Promise<void> {
    for (const theme of ['light', 'dark'] as const) {
      const file = join(tmp, `sketch-${theme}.html`)
      writeFileSync(file, `<!doctype html><meta charset=utf-8><body style="margin:0;background:${theme === 'light' ? '#ffffff' : '#0d1117'}"><div class="tm-stage">${GettingStartedSketch.svg(theme)}</div>`)
      const page = await GifRecorder.open(cdp, { file, theme, route: '', clip: { x: 0, y: 0, width: WIDE, height: 332 }, scale: 2, window: WIDE })
      writeFileSync(join(out, `getting-started-${theme}.png`), await page.picture())
      await page.close()
    }
  }

  /** the terminal, then the report's overview and its repeated mistakes */
  private static async film(cdp: CdpClient, report: string, tmp: string, out: string): Promise<void> {
    const frames = mkdtempSync(join(tmp, 'getting-started-'))
    const terminal = join(tmp, 'terminal.html')
    writeFileSync(terminal, TerminalScenes.html())
    const shots: [Shot, number][] = [
      [{ file: terminal, theme: 'dark', route: '', clip: { x: 0, y: 0, width: WIDE, height: 594 }, scale: 1, window: WIDE }, TerminalScenes.seconds()],
      [{ file: report, theme: 'light', route: '#overview', clip: PAGE, scale: WIDE / PAGE.width }, 6],
      [{ file: report, theme: 'light', route: '#problems/mistakes', clip: PAGE, scale: WIDE / PAGE.width }, 5],
    ]
    let n = 0
    for (const [shot, seconds] of shots) {
      const page = await GifRecorder.open(cdp, shot)
      for (let i = 0; i < seconds * FPS; i++) {
        await page.tick(1000 / FPS)
        writeFileSync(join(frames, `${String(n++).padStart(4, '0')}.png`), await page.picture())
      }
      await page.close()
    }
    const p = Bun.spawnSync(['ffmpeg', '-v', 'error', '-y', '-framerate', String(FPS), '-i', join(frames, '%04d.png'), '-vf', `scale=${WIDE}:594,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, join(out, 'getting-started.gif')])
    if (p.exitCode !== 0) throw new Error(`ffmpeg: ${p.stderr.toString()}`)
  }
}
