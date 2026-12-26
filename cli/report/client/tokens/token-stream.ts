import { Dom } from '../../../viewer/client/dom'
import { Motion } from '../ui/motion'
import { SidePanel } from '../ui/side-panel'
import { TOKEN_WORDS as W } from '../words/token-efficiency-words'
import { isWaste } from './band-use'
import { StreamLayout, type StreamBand } from './stream-layout'
import type { TokenShare, TokenShares } from './token-shares'

export interface StreamInput {
  shares: TokenShares
  /** what to say when some work is not in the stream */
  leftOut: string | null
  /** draw it in from the left */
  animate: boolean
  panel: (share: TokenShare) => { title: string; body: HTMLElement }
}

/** All counted output as one stream: what reached a result runs through, the wasted parts peel off to their own labels. */
export class TokenStream {
  static render(input: StreamInput): HTMLElement {
    const { shares } = input
    const plan = StreamLayout.of(shares)
    const root = Dom.el('section', { class: `tm-te-stream${input.animate && !Motion.reduced() ? ' in' : ''}`, 'aria-label': W.stream.name })
    const readout = Dom.el('span', { class: 'tm-te-readout', 'aria-hidden': 'true' }, W.stream.idle)
    root.appendChild(Dom.el('div', { class: 'tm-te-head' },
      Dom.el('p', { class: 'tm-te-all' }, W.stream.title(shares.counted),
        ...(input.leftOut === null ? [] : [Dom.el('span', { class: 'tm-te-all-note' }, `, ${input.leftOut}`)])),
      readout))

    const height = StreamLayout.HEIGHT + (shares.wasted.length ? StreamLayout.DROP : 0)
    const svg = Dom.svg('svg', { class: 'tm-te-svg', viewBox: `0 0 ${StreamLayout.WIDTH} ${height}`, style: `--tall: ${height / StreamLayout.HEIGHT}`, preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' })
    const flow = Dom.el('div', { class: 'tm-te-flow' }, svg)
    const both = shares.reached.tokens > 0 && shares.unproven.tokens > 0
    const side = Dom.el('div', { class: both ? 'tm-te-side both' : 'tm-te-side', style: `--first: ${((plan.bands[0]?.h ?? 0) / 2 / StreamLayout.HEIGHT).toFixed(3)}` })
    const below = Dom.el('div', { class: 'tm-te-below', style: `grid-template-columns: ${[plan.columnsAt, ...plan.columns].map((c) => `${(c / 10).toFixed(2)}%`).join(' ')}` },
      Dom.el('span', {}))

    const byUse = new Map(shares.shown.map((s) => [s.use, s]))
    for (const band of plan.bands) {
      const share = byUse.get(band.use)!
      const path = Dom.svg('path', { class: `tm-te-band ${isWaste(band.use) ? 'wasted' : band.use}`, d: StreamLayout.path(band), 'data-band': band.use })
      const button = TokenStream.button(share, input, band)
      const point = (): void => {
        root.setAttribute('data-on', band.use)
        path.setAttribute('data-lit', '')
        readout.textContent = W.hint(share.use, share.tokens)
      }
      const leave = (): void => {
        root.removeAttribute('data-on')
        path.removeAttribute('data-lit')
        readout.textContent = W.stream.idle
      }
      for (const el of [path, button]) {
        el.addEventListener('mouseenter', point)
        el.addEventListener('mouseleave', leave)
      }
      button.addEventListener('focus', point)
      button.addEventListener('blur', leave)
      path.addEventListener('click', () => { button.click() })
      svg.appendChild(path)
      if (isWaste(band.use)) below.appendChild(button)
      else {
        button.setAttribute('style', `--mid: ${((band.y + band.h / 2) / StreamLayout.HEIGHT).toFixed(3)}`)
        side.appendChild(button)
      }
    }
    root.appendChild(Dom.el('div', { class: 'tm-te-plot' }, flow, side, ...(shares.wasted.length ? [below] : [])))
    return root
  }

  /** the label of a band; it is the band's button for the keyboard */
  private static button(share: TokenShare, input: StreamInput, band: StreamBand): HTMLElement {
    const label = W.label(share.use)
    const button = SidePanel.trigger(`use-${share.use}`, '', () => input.panel(share))
    Dom.clear(button)
    button.setAttribute('class', `tm-te-label ${isWaste(share.use) ? 'wasted' : share.use}`)
    button.setAttribute('data-use', share.use)
    button.setAttribute('aria-label', `${share.text} ${label}. ${W.hint(share.use, share.tokens)}`)
    // the label comes in as the drawing passes it
    if (isWaste(share.use)) button.setAttribute('style', `--at: ${(band.out / StreamLayout.WIDTH).toFixed(2)}`)
    button.appendChild(Dom.el('span', { class: share.text.length > 4 ? 'tm-te-pct long' : 'tm-te-pct' }, share.text))
    button.appendChild(Dom.el('span', { class: 'tm-te-word' }, label))
    return button
  }
}
