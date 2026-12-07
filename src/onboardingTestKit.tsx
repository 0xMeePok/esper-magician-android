import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App.tsx'
import { ScreenRequestError, type ScreenRequest, type ScreenResponse } from './native/http.ts'

/** What onboarding.test.tsx and onboardingAndroid.test.tsx share: mounting, clicking, typing, fakes. */

let root: Root | null = null
export const calls: Record<string, unknown[][]> = {}

export function record(name: string, ...args: unknown[]) {
  calls[name] = [...(calls[name] ?? []), args]
}

export function resetCalls() {
  for (const key of Object.keys(calls)) delete calls[key]
}

export async function settle(ms = 40) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

/** Lets timers run until `ready()` holds; fails with what the page says if it never does. */
export async function waitFor(ready: () => boolean, ms = 6000) {
  const until = Date.now() + ms
  while (!ready()) {
    if (Date.now() > until) throw new Error(`still waiting; the page says: ${document.body.textContent?.slice(0, 600)}`)
    await settle(100)
  }
}

export async function mount(path = '/pictures') {
  window.history.replaceState(null, '', path)
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root?.render(<App />))
  await settle()
  return container
}

export function unmount() {
  if (root) {
    act(() => root?.unmount())
    root = null
  }
}

export function button(label: string | RegExp) {
  return [...document.querySelectorAll('button')].find((element) =>
    typeof label === 'string' ? element.textContent === label : label.test(element.textContent ?? ''),
  )
}

export async function click(element: Element | null | undefined) {
  if (!element) throw new Error('missing element')
  await act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
}

export async function type(input: Element | null, value: string) {
  if (!(input instanceof HTMLInputElement)) throw new Error('missing input')
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

export async function submit(form: Element | null) {
  if (!form) throw new Error('missing form')
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  await settle()
}

/** What a screen with player 1.24.0 says about itself (GET /info), on its own Wi-Fi. */
export const OWN_INFO = {
  firmware: 'ESPER player',
  version: '1.24.0',
  board: 'devkit-30',
  hostname: 'esper-118ac0',
  own: 'ESPER-118AC0',
  network: 'none',
  networkName: '',
  address: '',
  screen: { width: 170, height: 320 },
  capacity: 2293760,
}

/**
 * The screen at the far end of the app's requests (src/native/http.ts screenRequest), for tests:
 * GET /info answers with `info`, or `status` when that isn't 200; `info` null: nothing answers.
 */
export const screenAt: { info: Record<string, unknown> | null; status: number } = { info: OWN_INFO, status: 200 }

export function resetScreen() {
  screenAt.info = OWN_INFO
  screenAt.status = 200
}

export async function answerScreen(request: ScreenRequest): Promise<ScreenResponse> {
  const url = new URL(request.url)
  record('screen', request.method ?? 'GET', url.origin + url.pathname)
  if (!screenAt.info) throw new ScreenRequestError('timeout', 'timed out', 8000)
  const found = url.pathname === '/info'
  return {
    status: found ? screenAt.status : 404,
    statusText: '',
    headers: [],
    body: found ? JSON.stringify(screenAt.info) : '',
    elapsedMs: 5,
    bytesSent: 0,
    bytesReceived: 0,
    resolved: null,
  }
}
