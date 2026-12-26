import { Dom } from '../../../viewer/client/dom'
import { SIDE_PANEL_WORDS } from '../words/side-panel-words'
import { Motion } from './motion'

interface PanelContent {
  title: string
  body: HTMLElement
}

interface PanelTrigger {
  buttons: HTMLElement[]
  build: () => PanelContent
}

/** Which trigger opened the panel: the `index`th one registered under `id`, so a redraw can find it again. */
interface OpenerPlace {
  id: string
  index: number
}

/** What a redraw of the same page would otherwise lose. */
interface KeptPanel {
  id: string
  openerAt: OpenerPlace | null
  scrollTop: number
  /** Child positions from the panel down to the focused element. */
  focusPath: number[] | null
}

type Focusable = { focus?: (options?: { preventScroll: boolean }) => void }

/** The one panel on the right that holds a page's detail. `more=<id>` in the hash says which one is open. */
export class SidePanel {
  private static host: HTMLElement | null = null
  private static readonly triggers = new Map<string, PanelTrigger>()
  private static openId: string | null = null
  private static opener: Element | null = null
  private static openerAt: OpenerPlace | null = null
  private static panel: HTMLElement | null = null
  private static kept: KeptPanel | null = null

  /** Called by the shell before it removes the old page. */
  static keep(samePage: boolean): void {
    const panel = SidePanel.panel
    SidePanel.kept = samePage && SidePanel.openId !== null && panel
      ? { id: SidePanel.openId, openerAt: SidePanel.openerAt, scrollTop: panel.scrollTop ?? 0, focusPath: SidePanel.pathTo(panel, document.activeElement) }
      : null
  }

  /** Called by the shell before it draws a page: the panel lives in `host`, and the page registers its triggers anew. */
  static attach(host: HTMLElement | null): void {
    SidePanel.host = host
    SidePanel.triggers.clear()
    SidePanel.openId = null
    SidePanel.opener = null
    SidePanel.openerAt = null
    SidePanel.panel = null
  }

  /** Makes the panel agree with the `more=` value of the hash. */
  static sync(more: string | undefined): void {
    if (more !== undefined && SidePanel.triggers.has(more)) {
      if (SidePanel.openId !== more) SidePanel.show(more, false)
      SidePanel.addPageEntry()
      return
    }
    SidePanel.hide()
  }

  static trigger(id: string, label: string = SIDE_PANEL_WORDS.more, build: () => PanelContent): HTMLElement {
    const button = Dom.el('button', { type: 'button', class: 'tm-panel-more', 'data-more': id, 'aria-haspopup': 'dialog' }, label)
    button.addEventListener('click', () => {
      SidePanel.record(id)
      SidePanel.show(id, true, button)
    })
    SidePanel.triggers.set(id, { buttons: [...(SidePanel.triggers.get(id)?.buttons ?? []), button], build })
    return button
  }

  static open(id: string, title: string, body: HTMLElement): void {
    SidePanel.draw(id, { title, body }, true)
  }

  static close(): void {
    if (!SidePanel.isOpen()) return
    SidePanel.hide()
    SidePanel.forget()
  }

  static isOpen(): boolean {
    return SidePanel.openId !== null
  }

  /** Keeps Tab inside the open panel: past its last control comes the first, and back; from the dimmed page it comes in. */
  static holdTab(e: { shiftKey?: boolean; preventDefault?: () => void }): void {
    const panel = SidePanel.panel
    if (!SidePanel.isOpen() || !panel) return
    const stops = SidePanel.stops(panel)
    if (stops.length === 0) return
    const at = document.activeElement
    const inside = at !== null && SidePanel.pathTo(panel, at) !== null
    const edge = e.shiftKey ? stops[0]! : stops[stops.length - 1]!
    if (inside && at !== edge && at !== panel) return
    e.preventDefault?.()
    // unlike opening, moving by key scrolls the panel to the control
    ;((e.shiftKey ? stops[stops.length - 1]! : stops[0]!) as Focusable).focus?.()
  }

  /** the controls Tab stops at, in order; what is hidden or closed away is none */
  private static stops(node: Element): Element[] {
    const attr = (n: Element, name: string): string | null => n.getAttribute?.(name) ?? (n.attributes as unknown as Record<string, string | undefined>)[name] ?? null
    const out: Element[] = []
    for (const child of Array.from(node.children)) {
      const seen = (child as { checkVisibility?: () => boolean }).checkVisibility?.() ?? attr(child, 'hidden') === null
      if (!seen) continue
      const tag = child.nodeName.toLowerCase()
      const native = ['button', 'input', 'select', 'textarea', 'summary'].includes(tag) || (tag === 'a' && attr(child, 'href') !== null)
      if ((native || attr(child, 'tabindex') !== null) && attr(child, 'tabindex') !== '-1' && attr(child, 'disabled') === null) out.push(child)
      out.push(...SidePanel.stops(child))
    }
    return out
  }

  /** The hash without its `more=` value: the page under the panel. */
  static baseHash(hash: string): string {
    const at = hash.indexOf('?')
    if (at < 0) return hash
    const kept = hash.slice(at + 1).split('&').filter((pair) => pair !== '' && pair !== 'more' && !pair.startsWith('more='))
    return kept.length ? `${hash.slice(0, at)}?${kept.join('&')}` : hash.slice(0, at)
  }

  private static show(id: string, animate: boolean, clicked?: HTMLElement): void {
    const found = SidePanel.triggers.get(id)
    if (found) SidePanel.draw(id, found.build(), animate, clicked)
  }

  private static draw(id: string, content: PanelContent, animate: boolean, clicked?: HTMLElement): void {
    const host = SidePanel.host
    if (!host) return
    const kept = SidePanel.kept?.id === id ? SidePanel.kept : null
    SidePanel.kept = null
    // swapping panels keeps the first opener: that is where the reader was on the page
    if (!SidePanel.isOpen()) SidePanel.rememberOpener(id, clicked, kept?.openerAt ?? null)
    SidePanel.openId = id
    Dom.clear(host)

    const scrim = Dom.el('div', { class: 'tm-side-panel-scrim', 'aria-hidden': 'true' })
    scrim.addEventListener('click', () => SidePanel.close())
    const closeButton = Dom.el('button', {
      type: 'button',
      class: 'tm-side-panel-close',
      'data-control': 'close-side-panel',
      'aria-label': SIDE_PANEL_WORDS.closeLabel,
    }, SIDE_PANEL_WORDS.close)
    closeButton.addEventListener('click', () => SidePanel.close())

    host.appendChild(scrim)
    const panel = Dom.el('aside', {
      class: animate && !Motion.reduced() ? 'tm-side-panel tm-side-panel-in' : 'tm-side-panel',
      role: 'dialog',
      'aria-modal': 'false',
      'aria-label': content.title,
    },
    Dom.el('div', { class: 'tm-side-panel-head' }, Dom.el('h2', { class: 'tm-side-panel-title' }, content.title), closeButton),
    Dom.el('div', { class: 'tm-side-panel-body' }, content.body))
    host.appendChild(panel)
    SidePanel.panel = panel
    if (kept) panel.scrollTop = kept.scrollTop
    SidePanel.focus((kept?.focusPath && SidePanel.elementAt(panel, kept.focusPath)) || closeButton)
  }

  private static rememberOpener(id: string, clicked: HTMLElement | undefined, place: OpenerPlace | null): void {
    const at = clicked ? { id, index: SidePanel.triggers.get(id)?.buttons.indexOf(clicked) ?? 0 } : (place ?? { id, index: 0 })
    SidePanel.openerAt = at
    SidePanel.opener = clicked ?? SidePanel.triggers.get(at.id)?.buttons[at.index] ?? document.activeElement
  }

  private static pathTo(from: Element, target: Element | null): number[] | null {
    if (from === target) return []
    for (const [index, child] of Array.from(from.children).entries()) {
      const rest = SidePanel.pathTo(child, target)
      if (rest) return [index, ...rest]
    }
    return null
  }

  private static elementAt(from: Element, path: number[]): Element | null {
    return path.reduce<Element | null>((node, index) => node?.children[index] ?? null, from)
  }

  private static hide(): void {
    if (!SidePanel.isOpen()) return
    SidePanel.openId = null
    if (SidePanel.host) Dom.clear(SidePanel.host)
    SidePanel.focus(SidePanel.opener)
    SidePanel.opener = null
    SidePanel.openerAt = null
    SidePanel.panel = null
  }

  /** An address with `more=` reached from outside (deep link, in-app link) has no entry for the page under it: add one, so Back closes the panel. */
  private static addPageEntry(): void {
    if (typeof history === 'undefined' || typeof location === 'undefined') return
    if ((history.state as { tmPanel?: boolean } | null)?.tmPanel) return
    const current = location.hash
    const base = SidePanel.baseHash(current)
    if (current === base) return
    history.replaceState(null, '', base)
    history.pushState({ tmPanel: true }, '', current)
  }

  private static focus(element: Element | null): void {
    ;(element as Focusable | null)?.focus?.({ preventScroll: true })
  }

  private static record(id: string): void {
    if (typeof location === 'undefined') return
    const current = location.hash || '#overview'
    const base = SidePanel.baseHash(current)
    const next = `${base}${base.includes('?') ? '&' : '?'}more=${encodeURIComponent(id)}`
    // swapping one panel for another keeps the single entry that the first one added
    if (typeof history === 'undefined') location.hash = next
    else if (current !== base) history.replaceState(history.state, '', next)
    // marked, so that closing knows it may step back over this entry
    else history.pushState({ tmPanel: true }, '', next)
  }

  private static forget(): void {
    if (typeof location === 'undefined') return
    const current = location.hash
    const base = SidePanel.baseHash(current)
    if (current === base) return
    if (typeof history === 'undefined') location.hash = base
    else if ((history.state as { tmPanel?: boolean } | null)?.tmPanel) history.back()
    else history.replaceState(null, '', base)
  }
}
