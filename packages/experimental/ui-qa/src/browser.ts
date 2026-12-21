/**
 * Minimal Chrome DevTools Protocol driver.
 *
 * The prototype deliberately depends on nothing but Node built-ins and a
 * Chromium-family executable, so it runs anywhere the harness runs without a
 * package install or a Playwright browser download.
 * @module @deepseek-ai/dsh-experimental-ui-qa
 */

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

/** Viewport size in CSS pixels. */
export interface ViewportSize {
  readonly width: number
  readonly height: number
}

/** Launch and observation options. */
export interface BrowserOptions {
  /** Chromium-family executable; defaults to a platform search. */
  readonly chromePath?: string | undefined
  /** Run without a window; defaults to true. */
  readonly headless?: boolean | undefined
  /** Initial viewport; defaults to 1280x800. */
  readonly viewport?: ViewportSize | undefined
  /** Profile directory; a fresh temporary one is created when omitted. */
  readonly userDataDir?: string | undefined
  /** Navigation and selector timeout; defaults to 20 seconds. */
  readonly timeoutMs?: number | undefined
}

/** One CDP message that carries an event. */
interface CdpEvent {
  readonly method: string
  readonly params: Record<string, unknown>
  readonly sessionId?: string | undefined
}

/** One in-flight CDP request. */
interface CdpPending {
  readonly resolve: (value: Record<string, unknown>) => void
  readonly reject: (error: Error) => void
}

/** A resolved element center, in CSS pixels. */
interface Point {
  readonly x: number
  readonly y: number
}

/** Candidate executable locations, in preference order. */
const CHROME_CANDIDATES: readonly string[] = [
  process.env['CHROME_PATH'],
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter((path): path is string => path !== undefined && path.length > 0)

/**
 * Find a usable Chromium-family executable.
 * @param preferred - caller-supplied path that wins when present.
 * @returns the executable path.
 * @throws when no candidate exists.
 */
export function resolveChromePath(preferred?: string): string {
  const candidates = preferred === undefined ? CHROME_CANDIDATES : [preferred, ...CHROME_CANDIDATES]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new Error('ui-qa: no Chromium-family browser found; set CHROME_PATH')
}

/**
 * A live headless browser page.
 */
export class Browser {
  private readonly pending = new Map<number, CdpPending>()
  private readonly listeners = new Map<string, Set<(event: CdpEvent) => void>>()
  private nextId = 0
  private closed = false

  private constructor(
    private readonly child: ReturnType<typeof spawn>,
    private readonly socket: WebSocket,
    private sessionId: string,
    private readonly userDataDir: string | undefined,
    private readonly timeoutMs: number,
  ) {
    socket.onmessage = event => {
      const data = event.data
      if (typeof data === 'string') this.handleMessage(data)
    }
  }

  /**
   * Launch a browser and attach to a fresh tab.
   * @param options - launch options.
   * @returns the connected browser.
   */
  static async launch(options: BrowserOptions = {}): Promise<Browser> {
    const executable = resolveChromePath(options.chromePath)
    const userDataDir = options.userDataDir ?? mkdtempSync(join(tmpdir(), 'dsh-ui-qa-'))
    const args = [
      options.headless === false ? '--headless=old' : '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-gpu',
      'about:blank',
    ]
    const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString() })
    try {
      const port = await readDevToolsPort(userDataDir)
      const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json() as {
        webSocketDebuggerUrl?: string
      }
      const url = version.webSocketDebuggerUrl
      if (url === undefined) throw new Error('ui-qa: Chrome did not report a debugger URL')
      const socket = await connect(url)
      const browser = new Browser(child, socket, '', userDataDir, options.timeoutMs ?? 20_000)
      const target = await browser.send('Target.createTarget', { url: 'about:blank' }) as { targetId: string }
      const attached = await browser.send('Target.attachToTarget', { targetId: target.targetId, flatten: true }) as { sessionId: string }
      browser.sessionId = attached.sessionId
      await browser.send('Page.enable', {})
      await browser.send('Runtime.enable', {})
      await browser.setViewport(options.viewport ?? { width: 1280, height: 800 })
      return browser
    } catch (error) {
      child.kill()
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`ui-qa: failed to launch ${executable}: ${detail}${stderr === '' ? '' : `\n${stderr.slice(0, 500)}`}`)
    }
  }

  /**
   * Resize the emulated viewport.
   * @param viewport - new size in CSS pixels.
   */
  async setViewport(viewport: ViewportSize): Promise<void> {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: 1,
      mobile: viewport.width < 500,
    })
  }

  /**
   * Navigate the tab and wait for the load event.
   * @param url - destination URL or file path.
   */
  async navigate(url: string): Promise<void> {
    const destination = /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : pathToFileURL(resolve(url)).href
    const loaded = this.waitFor('Page.loadEventFired', this.timeoutMs)
    const response = await this.send('Page.navigate', { url: destination }) as { errorText?: string }
    if (response.errorText !== undefined) throw new Error(`ui-qa: navigation failed: ${response.errorText}`)
    await loaded
  }

  /**
   * Evaluate an expression and return its JSON value.
   * @param expression - JavaScript evaluated in the page.
   * @returns the returned value.
   */
  async evaluate(expression: string): Promise<unknown> {
    const response = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }) as {
      result?: { value?: unknown }
      exceptionDetails?: { text?: string; exception?: { description?: string } }
    }
    if (response.exceptionDetails !== undefined) {
      const detail = response.exceptionDetails.exception?.description
        ?? response.exceptionDetails.text
        ?? 'unknown error'
      throw new Error(`ui-qa: page evaluation failed: ${detail}`)
    }
    return response.result?.value
  }

  /**
   * Capture the current viewport.
   * @returns PNG bytes.
   */
  async screenshot(): Promise<Buffer> {
    const response = await this.send('Page.captureScreenshot', { format: 'png' }) as { data: string }
    return Buffer.from(response.data, 'base64')
  }

  /**
   * Wait until a selector matches at least one element.
   * @param selector - CSS selector.
   * @param timeoutMs - override the default timeout.
   */
  async waitForSelector(selector: string, timeoutMs?: number): Promise<void> {
    const deadline = Date.now() + (timeoutMs ?? this.timeoutMs)
    while (Date.now() < deadline) {
      const found = await this.evaluate(`document.querySelector(${JSON.stringify(selector)}) !== null`) as boolean
      if (found === true) return
      await delay(100)
    }
    throw new Error(`ui-qa: timed out waiting for selector "${selector}"`)
  }

  /**
   * Click the center of the first element matching a selector.
   * @param selector - CSS selector.
   */
  async click(selector: string): Promise<void> {
    const point = await this.centerOf(selector)
    await this.mouse('mousePressed', point)
    await this.mouse('mouseReleased', point)
  }

  /**
   * Focus a control and replace its contents.
   * @param selector - CSS selector of the control.
   * @param text - text to insert.
   */
  async type(selector: string, text: string): Promise<void> {
    await this.click(selector)
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 4, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 })
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 4, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 })
    await this.send('Input.insertText', { text })
  }

  /**
   * Scroll the page.
   * @param direction - scroll direction.
   */
  async scroll(direction: 'down' | 'up' | 'bottom'): Promise<void> {
    const expression = direction === 'bottom'
      ? 'window.scrollTo(0, document.documentElement.scrollHeight)'
      : `window.scrollBy(0, ${direction === 'down' ? 600 : -600})`
    await this.evaluate(expression)
    await delay(200)
  }

  /**
   * Close the tab, the connection, and the browser process.
   */
  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    for (const pending of this.pending.values()) pending.reject(new Error('ui-qa: browser closed'))
    this.pending.clear()
    try {
      this.socket.close()
    } catch {
      // A socket already closed by the browser needs no further handling.
    }
    this.child.kill()
    for (let attempt = 0; attempt < 50 && this.child.exitCode === null; attempt += 1) await delay(100)
    if (this.child.exitCode === null) this.child.kill('SIGKILL')
    if (this.userDataDir !== undefined) {
      try {
        rmSync(this.userDataDir, { recursive: true, force: true })
      } catch {
        // A locked profile directory is left for the operating system to reclaim.
      }
    }
  }

  /**
   * Find the clickable center of one element.
   * @param selector - CSS selector.
   * @returns viewport coordinates.
   */
  private async centerOf(selector: string): Promise<Point> {
    const expression = `(() => {
      const element = document.querySelector(${JSON.stringify(selector)})
      if (element === null) return null
      const rect = element.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    })()`
    const point = await this.evaluate(expression) as Point | null
    if (point === null) throw new Error(`ui-qa: selector matched no element: "${selector}"`)
    return point
  }

  /**
   * Dispatch one mouse button event.
   * @param type - CDP mouse event type.
   * @param point - viewport coordinates.
   */
  private async mouse(type: 'mousePressed' | 'mouseReleased', point: Point): Promise<void> {
    await this.send('Input.dispatchMouseEvent', {
      type,
      x: Math.round(point.x),
      y: Math.round(point.y),
      button: 'left',
      clickCount: 1,
    })
    await delay(60)
  }

  /**
   * Send one command and await its response.
   * @param method - CDP method name.
   * @param params - method parameters.
   * @returns the response result.
   */
  private send(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (this.closed) return Promise.reject(new Error('ui-qa: browser is closed'))
    const id = (this.nextId += 1)
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      this.pending.set(id, {
        resolve: value => resolve(value),
        reject,
      })
      const frame: Record<string, unknown> = { id, method, params }
      if (this.sessionId.length > 0) frame['sessionId'] = this.sessionId
      this.socket.send(JSON.stringify(frame))
    })
  }

  /**
   * Await one protocol event.
   * @param method - event method name.
   * @param timeoutMs - maximum wait.
   * @returns the event payload.
   */
  private waitFor(method: string, timeoutMs: number): Promise<Record<string, unknown>> {
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeListener(method, listener)
        reject(new Error(`ui-qa: timed out waiting for ${method}`))
      }, timeoutMs)
      const listener = (event: CdpEvent): void => {
        clearTimeout(timer)
        this.removeListener(method, listener)
        resolve(event.params)
      }
      this.addListener(method, listener)
    })
  }

  /**
   * Register an event listener.
   * @param method - event method name.
   * @param listener - callback.
   */
  private addListener(method: string, listener: (event: CdpEvent) => void): void {
    const bucket = this.listeners.get(method)
    if (bucket === undefined) this.listeners.set(method, new Set([listener]))
    else bucket.add(listener)
  }

  /**
   * Remove an event listener.
   * @param method - event method name.
   * @param listener - callback to remove.
   */
  private removeListener(method: string, listener: (event: CdpEvent) => void): void {
    this.listeners.get(method)?.delete(listener)
  }

  /**
   * Handle one raw socket message.
   * @param data - serialized CDP frame.
   */
  private handleMessage(data: string): void {
    let frame: { id?: number; result?: Record<string, unknown>; error?: { message?: string }; method?: string; params?: Record<string, unknown>; sessionId?: string }
    try {
      frame = JSON.parse(data) as typeof frame
    } catch {
      return
    }
    if (frame.id !== undefined) {
      const pending = this.pending.get(frame.id)
      if (pending === undefined) return
      this.pending.delete(frame.id)
      if (frame.error !== undefined) pending.reject(new Error(`ui-qa: ${frame.error.message ?? 'protocol error'}`))
      else pending.resolve(frame.result ?? {})
      return
    }
    if (frame.method === undefined) return
    const event: CdpEvent = { method: frame.method, params: frame.params ?? {}, sessionId: frame.sessionId }
    const bucket = this.listeners.get(frame.method)
    if (bucket === undefined) return
    for (const listener of [...bucket]) listener(event)
  }
}

/**
 * Read the port Chrome wrote into its profile directory.
 * @param userDataDir - profile directory.
 * @returns the debugger port.
 */
async function readDevToolsPort(userDataDir: string): Promise<number> {
  const portFile = join(userDataDir, 'DevToolsActivePort')
  for (let attempt = 0; attempt < 300; attempt += 1) {
    try {
      const text = readFileSync(portFile, 'utf8')
      const port = Number(text.split('\n')[0])
      if (Number.isInteger(port) && port > 0) return port
    } catch {
      // Chrome has not written the port yet.
    }
    await delay(100)
  }
  throw new Error('ui-qa: Chrome never reported a debugging port')
}

/**
 * Open a websocket connection and bind the browser's message handler.
 * @param url - debugger websocket URL.
 * @returns the connected socket.
 */
async function connect(url: string): Promise<WebSocket> {
  const socket = new WebSocket(url)
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = () => reject(new Error('ui-qa: debugger websocket failed to open'))
  })
  return socket
}
