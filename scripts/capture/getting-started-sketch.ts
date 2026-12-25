import type { ThemeName } from './capture-page'
import { SketchPen } from './sketch-pen'

/** the four steps of getting started, drawn by hand, with the loop back */

export class GettingStartedSketch {
  static svg(theme: ThemeName): string {
    const c = theme === 'light'
      ? { ink: '#2b2a27', soft: '#6b675f', blue: '#2f5d8a', red: '#c2452d', green: '#4f7a3a' }
      : { ink: '#e8e4da', soft: '#a8a398', blue: '#8ab4e0', red: '#ee7a62', green: '#9cc57f' }
    const p = new SketchPen(c.ink)
    const X = [130, 410, 690, 970]
    // 1 a terminal
    p.rect(80, 50, 100, 72); p.line(80, 68, 180, 68)
    p.path([[94, 82], [106, 92], [94, 102]], c.blue); p.line(112, 104, 140, 104, c.blue)
    // 2 a laptop with a speech bubble
    p.rect(362, 66, 92, 56); p.path([[346, 134], [362, 122], [454, 122], [470, 134], [346, 134]])
    p.path([[430, 34], [486, 34], [486, 62], [452, 62], [442, 74], [444, 62], [430, 62], [430, 34]], c.blue)
    for (const x of [444, 458, 472]) p.circle(x, 48, 2, c.blue)
    // 3 a page with a score and bars
    p.path([[652, 40], [712, 40], [730, 58], [730, 134], [652, 134], [652, 40]]); p.path([[712, 40], [712, 58], [730, 58]])
    p.circle(678, 70, 13, c.green)
    p.line(668, 122, 668, 104, c.blue, 5); p.line(688, 122, 688, 94, c.blue, 5); p.line(708, 122, 708, 110, c.red, 5)
    // 4 a magnifier over a fix
    p.circle(962, 78, 34); p.line(986, 104, 1012, 134, c.ink, 5)
    p.path([[946, 78], [958, 92], [982, 64]], c.green, 4)

    const title = ['1  Install once', '2  Work as usual', '3  Open your report', '4  Fix what repeats']
    const under = ['npx tracemill@beta', 'every session is recorded', '/process-view', 'copy the fix, or add a guard']
    const small = ['add "install agy" for Antigravity', 'nothing to do, nothing sent', 'agy: open the file', 'undo takes it back']
    X.forEach((x, i) => {
      p.text(x, 172, title[i]!, { size: 24, bold: true })
      p.text(x, 202, under[i]!, { mono: i === 0 || i === 2, size: i === 0 || i === 2 ? 16 : 19, color: c.blue })
      p.text(x, 228, small[i]!, { size: 16, color: c.soft })
    })
    for (const x of [222, 502, 782]) p.arrow([x, 92], [x + 46, 70], [x + 96, 90])
    p.arrow([968, 250], [690, 322], [414, 250], c.red)
    p.text(690, 318, 'then check it helped, in Before and after', { size: 18, color: c.red })
    return p.svg(1100, 332)
  }
}
