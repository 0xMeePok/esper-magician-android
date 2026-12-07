import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import App from './App.tsx'
import type { SetupDriver, SetupStatus } from './flash/setup.ts'
import { browserDriver, type FlashDriver } from './flash/useFlash.ts'

/** What onboarding.test.tsx and onboardingAndroid.test.tsx share: mounting, clicking, typing, fakes. */

export const INFO = { firmware: 'ESPER player', version: '1.23.0', hostname: 'esper-118ac0', screen: { width: 170, height: 320 }, capacity: 2293760 }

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

const STATUS: SetupStatus = {
  setup: true,
  hotspot: 'ESPER-118AC0',
  state: 'idle',
  ssid: '',
  problem: '',
  url: '',
  local: 'http://esper-118ac0.local/',
}

/** The screen on its hotspot: answers /status, lists two networks, then reports the join going as `states` say. */
export function fakeSetup(states: Array<Partial<SetupStatus>>): SetupDriver {
  let at = 0
  return {
    setupStatus: async (base) => {
      record('status', base)
      const next = calls.join ? states[Math.min(at++, states.length - 1)]! : {}
      return { ...STATUS, ...next }
    },
    scanNetworks: async (base) => {
      record('scan', base)
      return [
        { ssid: 'HomeWiFi', rssi: -48, locked: true },
        { ssid: 'CoffeeShop', rssi: -79, locked: false },
      ]
    },
    sendWifiDetails: async (base, ssid, password) => {
      record('join', base, ssid, password)
    },
  }
}

/** The screen on the home Wi-Fi: GET /info answers after `missesFirst` misses. */
export function fakeFlash(missesFirst = 0): FlashDriver {
  let misses = missesFirst
  return {
    ...browserDriver,
    findScreen: vi.fn(async (url: string) => {
      record('findScreen', url)
      if (misses-- > 0) throw new Error('no answer yet')
      return { url, localUrl: 'http://esper-118ac0.local/', info: INFO }
    }),
  }
}
