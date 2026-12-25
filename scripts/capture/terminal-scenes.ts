/** one line of the made-up terminal: the mark before it, the words, and how it looks (`type` is typed out) */
type Line = [mark: string, text: string, kind: 'type' | 'out' | 'dim' | 'ok' | 'note' | 'hand']
interface Scene { step: string; title: string; lines: Line[] }

const TYPED_MS = 600, SHOWN_MS = 500, KEY_MS = 45, HOLD_MS = 2200

// what the program prints is quoted as it is; our own remarks start with #
const SCENES: Scene[] = [
  { step: '1  Install once', title: 'your terminal  ·  made-up project', lines: [['$ ', 'npx tracemill@beta', 'type'], ['', 'tracemill: installed. Start a new Claude Code session; every project is now recorded.', 'out'], ['', 'Read your past Claude Code sessions on this computer, so there is something to look at now?', 'out'], ['', 'Nothing is sent anywhere. [Y/n] y', 'out'], ['# ', 'for Antigravity:  npx tracemill@beta install agy', 'dim']] },
  { step: '2  Work as usual', title: 'claude, in your project', lines: [['', 'Tracemill: "edit without reading" happened 3 more times since Monday.  /process-view', 'note'], ['> ', 'fix the failing checkout test', 'type'], ['', '● Read checkout.spec.ts', 'dim'], ['', '● Edit checkout.ts', 'dim'], ['', '● Bash bun test   12 passed', 'ok'], ['', 'recorded on your machine', 'hand']] },
  { step: '3  Open your report', title: 'claude, in your project', lines: [['> ', '/process-view', 'type'], ['', 'Viewer for shop: ~/.claude/pipeline/viewer/shop.html. Opened in your browser.', 'out'], ['# ', 'with agy, open that file and refresh it', 'dim']] },
  { step: '4  Fix what repeats', title: 'the report says what to fix first', lines: [['# ', 'copy the fix from the page, or try a guard on your past sessions', 'dim'], ['$ ', 'npx tracemill@beta guards shop', 'type'], ['# ', 'changed your mind?  npx tracemill@beta undo', 'dim']] },
]

/** A made-up terminal that types itself, driven by the page's own clock. */
export class TerminalScenes {
  /** how long the whole film lasts */
  static seconds(): number {
    const ms = SCENES.flatMap((s) => s.lines).reduce((sum, [, text, kind]) => sum + (kind === 'type' ? TYPED_MS + KEY_MS * text.length : SHOWN_MS), SCENES.length * HOLD_MS)
    return ms / 1000
  }

  static html(): string {
    return `<!doctype html><meta charset=utf-8><style>
body{margin:0;width:1100px;height:594px;background:#16161a;color:#e8e4da;font:17px/1.9 'IBM Plex Mono',monospace;overflow:hidden}
h1{font:700 30px 'Comic Neue';margin:0;padding:34px 56px 0;color:#f2c879}
h2{font:400 14px 'IBM Plex Sans';margin:6px 56px 26px;color:#8d897f;border-bottom:1px solid #34343a;padding-bottom:12px}
p{margin:0 56px 8px;white-space:pre-wrap}.dim{color:#8d897f}.ok{color:#9cc57f}.note{color:#8ab4e0}.hand{font-family:'Comic Neue';font-size:22px;color:#ee7a62;margin-top:22px}
</style><div class="tm-stage"></div><script>
const stage = document.querySelector('.tm-stage')
let at = 0
const later = (ms, f) => { at += ms; setTimeout(f, at) }
for (const s of ${JSON.stringify(SCENES)}) {
  later(0, () => { stage.innerHTML = ''; const h = document.createElement('h1'); h.textContent = s.step; const t = document.createElement('h2'); t.textContent = s.title; stage.append(h, t) })
  for (const [mark, text, kind] of s.lines) {
    let p
    later(kind === 'type' ? ${TYPED_MS} : ${SHOWN_MS}, () => { p = document.createElement('p'); p.className = kind; p.textContent = mark + (kind === 'type' ? '' : text); stage.append(p) })
    if (kind === 'type') for (let i = 1; i <= text.length; i++) later(${KEY_MS}, () => { p.textContent = mark + text.slice(0, i) })
  }
  at += ${HOLD_MS}
}
</script>`
  }
}
