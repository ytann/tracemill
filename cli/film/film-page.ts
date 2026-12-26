import { join } from 'node:path'

import { ReportBuilder } from '../report/report-builder'
import { FilmCuts } from './film-cuts'
import { FilmRedaction } from './film-redaction'
import type { FilmStory } from './film-story'

/** Writes a film story as one page that plays by itself: no network, nothing to install. */
export class FilmPage {
  private static client: Promise<string> | null = null

  /** captions false leaves text taken from the log out of the file, not only off the screen */
  static async html(story: FilmStory, opts: { captions?: boolean } = {}): Promise<string> {
    const shown = FilmPage.shown(story, opts)
    const client = await (FilmPage.client ??= FilmPage.bundle())
    const title = FilmPage.escape(shown.title)
    return [
      '<!doctype html>',
      '<html lang="en">',
      '<head>',
      '<meta charset="utf-8">',
      `<meta http-equiv="Content-Security-Policy" content="${ReportBuilder.policy(client)}">`,
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      `<title>${title}</title>`,
      `<style>${FilmPage.STYLE}</style>`,
      '</head>',
      '<body>',
      '<main>',
      `<canvas id="film" width="1080" height="1350" role="img" aria-label="${title}"></canvas>`,
      '<div class="controls">',
      '<button id="play" type="button">Pause</button>',
      '<input id="time" type="range" min="0" step="0.01" value="0" aria-label="Time">',
      '<button id="save" type="button">Save video</button>',
      '</div>',
      '<p id="note" role="status"></p>',
      `<p class="covers">${FilmPage.escape(shown.covers)}</p>`,
      '</main>',
      `<script id="story" type="application/json">${FilmPage.json(shown)}</script>`,
      `<script>${client}</script>`,
      '</body>',
      '</html>',
      '',
    ].join('\n')
  }

  static json(story: FilmStory): string {
    return JSON.stringify(story).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  }

  /** the full texts that do not fit on the film and end in "…" there; the film itself shows no other sign of it */
  static cuts(story: FilmStory, opts: { captions?: boolean } = {}): string[] {
    return FilmCuts.of(FilmPage.shown(story, opts))
  }

  /** what goes into the file; the list of texts from the log never does, or a caption taken out by hand would still be in it */
  private static shown(story: FilmStory, opts: { captions?: boolean }): FilmStory {
    if (opts.captions === false) return FilmRedaction.of(story).story
    const { logText: _, ...rest } = story
    return rest
  }

  private static escape(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  private static async bundle(): Promise<string> {
    const result = await Bun.build({ entrypoints: [join(import.meta.dir, 'client', 'main.ts')], target: 'browser', minify: true })
    if (!result.success) throw new Error(result.logs.map(String).join('\n'))
    return (await result.outputs[0]!.text()).replace(/<\/script/gi, '<\\/script')
  }

  /** the film takes what height the window has left after the controls and the text, so both are in view together */
  private static readonly STYLE = [
    'body{margin:0;background:#E7DFCD;color:#2D2926;font:16px "IBM Plex Sans","Helvetica Neue",Arial,sans-serif;display:grid;justify-items:center;align-content:center;min-height:100vh}',
    'main{box-sizing:border-box;width:min(100vw,820px);height:min(100vh,calc(125vw + 220px));min-height:480px;padding-bottom:8px;display:grid;grid-template-rows:minmax(300px,1fr)}',
    'canvas{width:100%;height:100%;min-height:0;object-fit:contain;display:block}',
    '.controls{display:flex;gap:16px;align-items:center;padding:8px 12px 0}',
    'input{flex:1;min-width:0;accent-color:#2F4B6E}',
    'button{font:inherit;border:0;background:none;color:#2F4B6E;cursor:pointer;min-height:40px;min-width:60px;padding:0 4px}',
    'button:disabled{color:#7A6F63;cursor:default}',
    'button:focus-visible,input:focus-visible{outline:2px solid #2F4B6E;outline-offset:2px}',
    'p{margin:4px 12px;line-height:1.45;color:#5C5349;overflow-wrap:anywhere}',
    '#note:empty{display:none}',
  ].join('\n')
}
