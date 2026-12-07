import { useEffect, useState } from 'react'
import type { BoardId } from '../boards.ts'
import type { HubPort } from '../link/hub.ts'
import { callAndroid } from '../native/android.ts'
import { addAppLog } from '../native/appLog.ts'
import { header, ScreenRequestError, screenRequest } from '../native/http.ts'
import { olderVersion } from './firmware.ts'

/**
 * Talking to a screen over its own Wi-Fi (the website's firmware/main/wifi_update.h), with no cable.
 *
 * The phone joins the screen's Wi-Fi, ESPER-XXXXXX, with the password on the screen (and its QR
 * code) or on the card in the box. The website can't call the screen's plain-http address itself,
 * so it opens the screen's own page in a new tab and asks it to make each call. The app doesn't
 * need that: it makes the same calls itself (src/native/http.ts, through Rust), to the same routes:
 * GET /info, GET /log, POST /serial, POST /media, POST /update (signed) and POST /network. The rest
 * of this file is the website's, so its pages run here unchanged.
 *
 * For Boards, screens can also be on one Wi-Fi network together; then the calls go to a screen's
 * address on that network instead.
 */

/** The screen's address on its own Wi-Fi. */
export const OWN_WIFI_ADDRESS = 'http://192.168.4.1/'

/** The first player with its own Wi-Fi always on. */
export const SCREEN_WIFI_VERSION = '1.24.0'

/** What a screen says about itself (GET /info). */
export type ScreenInfo = {
  firmware: string
  version: string
  board: string
  hostname: string
  /** Its own Wi-Fi's name, "ESPER-A1B2C3". */
  own: string
  /** The network it was told to join, for Boards. */
  network: 'none' | 'joining' | 'joined' | 'failed' | 'paused'
  networkName: string
  /** Its address on that network, once joined. */
  address: string
  capacity: number
}

export type ScreenWifiProblem = 'blocked' | 'unreachable' | 'closed' | 'failed' | 'old-firmware' | 'other-board'

export class ScreenWifiError extends Error {
  readonly problem: ScreenWifiProblem
  constructor(problem: ScreenWifiProblem, message?: string) {
    super(message ?? WIFI_MESSAGES[problem])
    this.problem = problem
  }
}

export const WIFI_MESSAGES: Record<ScreenWifiProblem, string> = {
  // The website's new tab being refused: the app has no tab, so it never happens here.
  blocked: 'Your browser blocked the new tab this needs. Allow pop-ups for this site, then try again.',
  unreachable:
    'Your screen didn’t answer. Check this phone is on your screen’s Wi-Fi (ESPER-…), then try again. Your phone may ask whether to stay on a network with no internet: say yes.',
  closed: 'The connection to your screen was closed. Connect again to carry on.',
  failed: 'Your screen didn’t take it. Try again.',
  'old-firmware': `Your screen’s firmware is too old to use over Wi-Fi. Update it once over USB (version ${SCREEN_WIFI_VERSION} or newer).`,
  'other-board': 'That update is for a different board.',
}

type Reply = { status: number; text: string; logStart: string | null; logNext: string | null }

const BODY_MAX = 4096
const LOG_EVERY_MS = 150
const LOG_MISSES = 6

/** How long a call may take: a picture or a player at about 20 KB/s at worst, plus time to check it. */
function timeoutFor(body?: Uint8Array | string): number {
  const size = typeof body === 'string' ? body.length : (body?.length ?? 0)
  return size > BODY_MAX ? 30000 + Math.round(size / 20) : 8000
}

/**
 * On Android, sends the app's requests over Wi-Fi even though the screen's has no internet (and
 * the phone would otherwise use mobile data). Joined from the app, they go to the screen's Wi-Fi
 * already (MainActivity.kt).
 */
function overWifi() {
  const bound = callAndroid((bridge) => bridge.bindToWifi(true))
  if (bound && !bound.ok) addAppLog('wifi', `couldn't send requests over Wi-Fi: ${bound.detail ?? ''}`, 'warn')
}

/** One call to the screen at `address`. Status 0: it didn't reach the screen. */
async function callScreen(
  address: string,
  method: 'GET' | 'POST',
  path: string,
  body?: Uint8Array | string,
  type?: string,
  onProgress?: (fraction: number) => void,
): Promise<Reply> {
  try {
    const response = await screenRequest({
      method,
      url: new URL(path, address).toString(),
      body,
      contentType: type,
      timeoutMs: timeoutFor(body),
      onProgress: onProgress ? (sent, total) => onProgress(total ? sent / total : 0) : undefined,
    })
    return { status: response.status, text: response.body, logStart: header(response, 'X-Log-Start'), logNext: header(response, 'X-Log-Next') }
  } catch (error) {
    if (!(error instanceof ScreenRequestError)) throw error
    return { status: 0, text: error.message, logStart: null, logNext: null }
  }
}

/** A screen reached over Wi-Fi, at its own address (192.168.4.1) or its address on a shared network. */
export class ScreenWifi {
  readonly address: string
  info: ScreenInfo
  private ended = false
  private readonly lineListeners = new Set<(line: string) => void>()
  private serialChain: Promise<unknown> = Promise.resolve()
  private polling = false
  private partial = ''
  private since = -1
  private misses = 0

  constructor(info: ScreenInfo, address: string) {
    this.info = info
    this.address = address
  }

  /** True once closed: connecting again makes a new one. */
  get closed(): boolean {
    return this.ended
  }

  /** One call to the screen. Status 0: it didn't reach the screen. */
  call(method: 'GET' | 'POST', path: string, body?: Uint8Array | string, type?: string, onProgress?: (fraction: number) => void) {
    if (this.ended) return Promise.reject(new ScreenWifiError('closed'))
    return callScreen(this.address, method, path, body, type, onProgress)
  }

  private async post(path: string, body: Uint8Array | string, type: string, onProgress?: (fraction: number) => void) {
    const reply = await this.call('POST', path, body, type, onProgress)
    if (reply.status === 0) throw new ScreenWifiError(this.ended ? 'closed' : 'unreachable')
    let answer: { ok?: boolean; message?: string } = {}
    try {
      answer = JSON.parse(reply.text) as typeof answer
    } catch {
      // Not JSON: the status says enough.
    }
    if (reply.status >= 300 || answer.ok === false) {
      throw new ScreenWifiError(reply.status === 409 && /different board/.test(answer.message ?? '') ? 'other-board' : 'failed', answer.message || undefined)
    }
    return answer
  }

  /** Raw bytes into the screen's command reader, in order, as USB would carry them. */
  private serial(bytes: Uint8Array): Promise<void> {
    const next = this.serialChain.then(async () => {
      for (let at = 0; at < bytes.length; at += BODY_MAX) {
        await this.post('/serial', bytes.subarray(at, at + BODY_MAX), 'application/octet-stream')
      }
    })
    this.serialChain = next.catch(() => {})
    return next
  }

  sendLine(text: string): Promise<void> {
    return this.serial(new TextEncoder().encode(`${text}\n`))
  }

  sendBytes(bytes: Uint8Array): Promise<void> {
    return this.serial(bytes)
  }

  /** Each whole line the screen logs from now on. Returns a function that stops listening. */
  onLine(listener: (line: string) => void): () => void {
    this.lineListeners.add(listener)
    if (!this.polling) void this.poll()
    return () => {
      this.lineListeners.delete(listener)
    }
  }

  private async poll() {
    this.polling = true
    while (this.lineListeners.size && !this.ended) {
      const reply = await this.call('GET', `/log?since=${Math.max(0, this.since)}`).catch(() => null)
      if (!reply || reply.status !== 200) {
        if (++this.misses >= LOG_MISSES) changed()
      } else {
        if (this.misses >= LOG_MISSES) changed() // answering again
        this.misses = 0
        const start = Number(reply.logStart ?? 0)
        const next = Number(reply.logNext ?? 0)
        // The first read is what the screen said before: only what comes after counts.
        if (this.since >= 0) {
          if (start > this.since) this.partial = '' // lines were missed: start clean
          const lines = (this.partial + reply.text).split(/\r?\n/)
          this.partial = lines.pop() ?? ''
          for (const line of lines) if (line) this.lineListeners.forEach((listener) => listener(line))
        }
        this.since = next
      }
      await new Promise((resolve) => setTimeout(resolve, LOG_EVERY_MS))
    }
    this.polling = false
  }

  /** True while the screen answers. */
  get reachable(): boolean {
    return !this.ended && this.misses < LOG_MISSES
  }

  /** Sends a picture, as packMediaImage makes it. */
  async sendMedia(image: Uint8Array, onProgress: (fraction: number) => void): Promise<void> {
    await this.post('/media', image, 'application/octet-stream', onProgress)
    onProgress(1)
  }

  /** Sends signed firmware; the screen checks it and restarts on it. */
  async sendUpdate(player: { board: BoardId; bytes: Uint8Array; signature: string }, onProgress: (fraction: number) => void) {
    if (this.info.board && this.info.board !== player.board) throw new ScreenWifiError('other-board')
    const path = `/update?board=${encodeURIComponent(player.board)}&sig=${player.signature}`
    await this.post(path, player.bytes, 'application/octet-stream', onProgress)
    onProgress(1)
  }

  /** For Boards: the Wi-Fi network the screen joins from now on (an empty name forgets it). */
  async saveNetwork(name: string, password: string): Promise<void> {
    const body = `ssid=${encodeURIComponent(name)}&password=${encodeURIComponent(password)}`
    await this.post('/network', body, 'application/x-www-form-urlencoded')
  }

  /** Reads what the screen says about itself again. */
  async refresh(): Promise<ScreenInfo> {
    const reply = await this.call('GET', '/info')
    if (reply.status === 200) {
      try {
        this.info = { ...this.info, ...(JSON.parse(reply.text) as Partial<ScreenInfo>) }
        rememberAddress(this)
        changed()
      } catch {
        // Kept what it said before.
      }
    }
    return this.info
  }

  /** The lines and commands, for the hub on the Boards and Proximity pages. */
  port(): HubPort {
    return {
      sendLine: (text) => this.sendLine(text),
      sendBytes: (bytes) => this.sendBytes(bytes),
      onLine: (listener) => this.onLine(listener),
    }
  }

  close() {
    this.ended = true
    this.lineListeners.clear()
  }
}

/** The screen's address from what was typed: "172.20.10.3" or a full http address. */
export function screenWifiAddress(input: string): string | null {
  const text = input.trim()
  if (!text) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`
  try {
    const url = new URL(withScheme)
    if (url.protocol !== 'http:' || !url.hostname) return null
    return `${url.origin}/`
  } catch {
    return null
  }
}

/**
 * Asks the screen at `address` what it is (GET /info), and keeps it if it's a screen with its own
 * Wi-Fi (player 1.24.0 or newer).
 */
export async function openScreenWifi(address = OWN_WIFI_ADDRESS, timeoutMs = 12000): Promise<ScreenWifi> {
  overWifi()
  const started = Date.now()
  let reply: Reply = { status: 0, text: '', logStart: null, logNext: null }
  // The phone may still be settling on the screen's Wi-Fi: ask a few times.
  while (Date.now() - started < timeoutMs) {
    reply = await callScreen(address, 'GET', '/info')
    if (reply.status !== 0) break
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  if (reply.status !== 200) {
    addAppLog('wifi', `no screen at ${address}: ${reply.status ? `GET /info answered ${reply.status}` : reply.text}`, 'warn')
    throw new ScreenWifiError('unreachable')
  }
  let info: Partial<ScreenInfo> = {}
  try {
    info = JSON.parse(reply.text) as Partial<ScreenInfo>
  } catch {
    throw new ScreenWifiError('unreachable')
  }
  if (typeof info.own !== 'string' || !info.version || olderVersion(info.version, SCREEN_WIFI_VERSION)) {
    throw new ScreenWifiError('old-firmware')
  }
  addAppLog('wifi', `connected to ${info.own} at ${address}: ${info.firmware ?? '?'} ${info.version}`)
  return new ScreenWifi(info as ScreenInfo, address)
}

// ---- The one screen this page is connected to, shared by every page of the site ----

let current: ScreenWifi | null = null
let connecting = false
let lastError: string | null = null
const listeners = new Set<() => void>()

function changed() {
  listeners.forEach((listener) => listener())
}

export function currentScreenWifi(): ScreenWifi | null {
  if (current?.closed) {
    current = null
    lastError = WIFI_MESSAGES.closed
  }
  return current
}

/** Connects to the screen at `address` (its own Wi-Fi by default). */
export async function connectScreenWifi(address = OWN_WIFI_ADDRESS): Promise<ScreenWifi | null> {
  if (connecting) return null
  connecting = true
  lastError = null
  current?.close()
  current = null
  changed()
  try {
    current = await openScreenWifi(address)
    rememberAddress(current)
    return current
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
    return null
  } finally {
    connecting = false
    changed()
  }
}

export function disconnectScreenWifi() {
  current?.close()
  current = null
  lastError = null
  changed()
}

/** For tests: puts a connection in place (or none). */
export function setScreenWifi(next: ScreenWifi | null) {
  current = next
  changed()
}

export type ScreenWifiState = { screen: ScreenWifi | null; connecting: boolean; error: string | null }

/** The shared connection, kept up to date. */
export function useScreenWifi(): ScreenWifiState {
  const read = (): ScreenWifiState => ({ screen: currentScreenWifi(), connecting, error: lastError })
  const [state, setState] = useState(read)
  useEffect(() => {
    const update = () => setState(read())
    listeners.add(update)
    update()
    return () => {
      listeners.delete(update)
    }
  }, [])
  return state
}

// ---- Screens' addresses on a shared network (Boards) ----

const ADDRESSES_KEY = 'kybernetics:screen-addresses'

/** Where each screen was last seen on a shared network, by its own Wi-Fi's name. */
export function readAddresses(): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(ADDRESSES_KEY) ?? '{}') as unknown
    return value && typeof value === 'object' ? (value as Record<string, string>) : {}
  } catch {
    return {}
  }
}

function rememberAddress(screen: ScreenWifi) {
  if (screen.info.network !== 'joined' || !screen.info.address) return
  try {
    localStorage.setItem(ADDRESSES_KEY, JSON.stringify({ ...readAddresses(), [screen.info.own]: screen.info.address }))
  } catch {
    // Private mode: typed again next time.
  }
}

/** A network's name and password as Wi-Fi allows them (as wu_network_ok in wifi_update_core.c). */
export function networkProblem(name: string, password: string): string | null {
  const bytes = new TextEncoder().encode(name).length
  if (!name.trim() || bytes > 32) return 'Type the Wi-Fi network’s name exactly as your phone shows it (up to 32 letters).'
  if (password.length > 0 && (password.length < 8 || password.length > 63)) {
    return 'A Wi-Fi password is 8 to 63 characters. Check it on your phone.'
  }
  return null
}

// ---- A screen's own Wi-Fi, as it says over USB (for the card in the box) ----

export type OwnWifi = { name: string; password: string }

/** Reads "wifi: @own ESPER-A1B2C3 482177305512", which a screen only says over USB. */
export function parseOwnWifi(line: string): OwnWifi | null {
  const match = line.match(/\bwifi: @own (ESPER-[0-9A-F]{6}) (\d{8,63})\s*$/)
  return match ? { name: match[1]!, password: match[2]! } : null
}
