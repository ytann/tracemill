import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

interface Message { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { message: string } }

/** One page in a headless Chrome of our own, driven through the DevTools protocol. close() ends it and removes its profile. */
export class FilmChrome {
  private static readonly NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', 'msedge']
  private static readonly PLACES = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ]
  private static readonly LIMIT = 30_000
  /** the browsers this process started and has not ended yet */
  private static readonly alive = new Map<Bun.Subprocess, string>()
  readonly errors: string[] = []
  private next = 1
  private readonly waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  private readonly heard: ((message: Message) => void)[] = []

  private constructor(private readonly proc: Bun.Subprocess, private readonly profile: string, private readonly socket: WebSocket) {
    socket.addEventListener('message', (e) => this.receive(JSON.parse(String(e.data)) as Message))
    socket.addEventListener('close', () => {
      for (const w of this.waiting.values()) w.reject(new Error('Chrome closed'))
      this.waiting.clear()
    })
  }

  static async find(): Promise<string | null> {
    for (const name of FilmChrome.NAMES) {
      const found = Bun.which(name)
      if (found) return found
    }
    for (const path of FilmChrome.PLACES) if (await Bun.file(path).exists()) return path
    return null
  }

  /** url must be a file on this machine; the browser is kept off the network */
  static async open(binary: string, url: string): Promise<FilmChrome> {
    if (new URL(url).protocol !== 'file:') throw new Error('only a film page on this machine can be opened')
    const profile = mkdtempSync(join(tmpdir(), 'tm-film-'))
    const proc = Bun.spawn([
      binary, '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
      '--force-device-scale-factor=1', '--font-render-hinting=none', '--window-size=1100,1500',
      '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps',
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--disable-breakpad', '--disable-crash-reporter', 'about:blank',
    ], { stdout: 'ignore', stderr: 'ignore', detached: process.platform !== 'win32' })
    FilmChrome.alive.set(proc, profile)
    try {
      const { address, port } = await FilmChrome.page(proc, profile)
      const socket = await FilmChrome.connect(address, port)
      const chrome = new FilmChrome(proc, profile, socket)
      await chrome.send('Runtime.enable')
      await chrome.send('Log.enable')
      await chrome.send('Page.enable')
      const loaded = chrome.heardOnce('Page.loadEventFired')
      await chrome.send('Page.navigate', { url })
      await loaded
      return chrome
    } catch (err) {
      await FilmChrome.end(proc, profile)
      throw err
    }
  }

  send(method: string, params: object = {}): Promise<unknown> {
    const id = this.next++
    return FilmChrome.within(new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      this.socket.send(JSON.stringify({ id, method, params }))
    }), method)
  }

  async evaluate<T>(expression: string): Promise<T> {
    const answer = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }) as {
      result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } }
    }
    if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text)
    return answer.result.value
  }

  async until(expression: string, ms = 15_000): Promise<void> {
    const end = Date.now() + ms
    while (!await this.evaluate<boolean>(`!!(${expression})`)) {
      if (Date.now() > end) throw new Error(`the page did not get ready${this.errors.length ? `: ${this.errors[0]}` : ''}`)
      await Bun.sleep(50)
    }
  }

  async close(): Promise<void> {
    await Promise.race([this.send('Browser.close').catch(() => null), Bun.sleep(1000)])
    this.socket.close()
    await FilmChrome.end(this.proc, this.profile)
  }

  private heardOnce(method: string): Promise<void> {
    return FilmChrome.within(new Promise((resolve) => {
      this.heard.push((m) => { if (m.method === method) resolve() })
    }), method)
  }

  private receive(message: Message): void {
    if (message.id !== undefined) {
      const w = this.waiting.get(message.id)
      this.waiting.delete(message.id)
      if (message.error) w?.reject(new Error(message.error.message))
      else w?.resolve(message.result)
      return
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const d = message.params?.exceptionDetails as { text: string; exception?: { description?: string } }
      this.errors.push(d.exception?.description ?? d.text)
    }
    if (message.method === 'Log.entryAdded') {
      const entry = message.params?.entry as { level: string; text: string }
      if (entry.level === 'error') this.errors.push(entry.text)
    }
    for (const h of this.heard) h(message)
  }

  /** Chrome writes the port it chose into its profile */
  private static async page(proc: Bun.Subprocess, profile: string): Promise<{ address: string; port: number }> {
    const end = Date.now() + FilmChrome.LIMIT
    while (Date.now() < end) {
      if (proc.exitCode !== null) throw new Error(`Chrome stopped with code ${proc.exitCode}`)
      const file = Bun.file(join(profile, 'DevToolsActivePort'))
      if (await file.exists()) {
        const port = Number((await file.text()).split('\n')[0])
        const pages = !Number.isInteger(port) || port < 1 ? [] : await fetch(`http://127.0.0.1:${port}/json/list`, { redirect: 'error' }).then((r) => r.json()).catch(() => []) as { type: string; webSocketDebuggerUrl: string }[]
        const page = pages.find((p) => p.type === 'page')
        if (page) return { address: page.webSocketDebuggerUrl, port }
      }
      await Bun.sleep(50)
    }
    throw new Error('Chrome did not start in 30 seconds')
  }

  /** the address back when it is the browser we started, on this machine and the port it wrote down; else an error */
  static own(address: string, port: number): string {
    const url = new URL(address)
    if (url.protocol !== 'ws:' || url.hostname !== '127.0.0.1' || Number(url.port) !== port || url.username || url.password) {
      throw new Error('Chrome gave an address that is not its own')
    }
    return url.href
  }

  /** ends every browser this process started, at once, for when the process itself is being stopped */
  static stopAll(): void {
    const started = [...FilmChrome.alive]
    FilmChrome.alive.clear()
    for (const [proc] of started) FilmChrome.kill(proc)
    for (const [, profile] of started) {
      for (let i = 0; i < 40 && existsSync(profile); i++) {
        try {
          rmSync(profile, { recursive: true, force: true })
        } catch {
          // a helper is still writing; look again
        }
        Bun.sleepSync(25)
      }
    }
  }

  /** the browser with all its helpers: it runs in a group of its own, so nothing else is reached */
  private static kill(proc: Bun.Subprocess): void {
    try {
      if (process.platform === 'win32') proc.kill('SIGKILL')
      else process.kill(-proc.pid, 'SIGKILL')
    } catch {
      // the group is gone already
    }
  }

  private static connect(address: string, port: number): Promise<WebSocket> {
    return FilmChrome.within(new Promise((resolve, reject) => {
      const socket = new WebSocket(FilmChrome.own(address, port))
      socket.addEventListener('open', () => resolve(socket), { once: true })
      socket.addEventListener('error', () => reject(new Error('could not talk to Chrome')), { once: true })
    }), 'connect')
  }

  private static within<T>(work: Promise<T>, what: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout>
    return Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Chrome gave no answer to ${what} in 30 seconds`)), FilmChrome.LIMIT)
    })]).finally(() => clearTimeout(timer))
  }

  private static async end(proc: Bun.Subprocess, profile: string): Promise<void> {
    FilmChrome.kill(proc)
    await proc.exited
    // Chrome's helpers may write to the profile for a moment after it is gone
    for (let i = 0; i < 20; i++) {
      try {
        rmSync(profile, { recursive: true, force: true })
        await Bun.sleep(50)
        if (!existsSync(profile)) break
      } catch {
        await Bun.sleep(100)
      }
    }
    FilmChrome.alive.delete(proc)
  }
}
