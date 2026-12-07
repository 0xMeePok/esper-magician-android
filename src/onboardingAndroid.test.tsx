// @vitest-environment happy-dom
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disconnectScreenWifi } from './flash/screenWifi.ts'
import { clearAppLog, formatAppLog } from './native/appLog.ts'
import type { ScreenRequest } from './native/http.ts'
import { readOnboarded, setOnboardingRequired } from './onboarding.ts'
import { button, calls, click, mount, resetCalls, resetScreen, settle, submit, type, unmount, waitFor } from './onboardingTestKit.tsx'

/**
 * Set-up in the Android app: it looks for the screen's own ESPER-… Wi-Fi in the phone's Wi-Fi scan
 * and joins it itself with the password the screen shows (MainActivity.kt findHotspots / joinHotspot). The bridge here
 * is a stand-in that answers as MainActivity does; it has to be on the page before the app loads,
 * because the app decides it is on Android when it starts. The screen at the far end of the app's
 * requests is a stand-in too (onboardingTestKit.tsx answerScreen).
 */
vi.mock('./native/http.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./native/http.ts')>()),
  screenRequest: async (request: ScreenRequest) => (await import('./onboardingTestKit.tsx')).answerScreen(request),
}))
const android = vi.hoisted(() => {
  const state = {
    scans: 0,
    joinOutcome: { state: 'joined', text: 'on ESPER-118AC0' },
    asked: [] as string[],
  }
  const answer = (value: unknown) => JSON.stringify(value)
  const send = (detail: Record<string, unknown>) =>
    setTimeout(() => window.dispatchEvent(new CustomEvent('esper-android', { detail: { type: 'hotspot', ...detail } })), 30)
  const bridge: Record<string, (...args: never[]) => string> = {
    status: () => answer({ ok: true, wifi: true, validated: true, ssid: 'HomeWiFi', sdk: 34, nearbyWifi: state.scans > 0 }),
    findHotspots: () => {
      state.asked.push('findHotspots')
      // The first look asks for "Nearby devices", as on a fresh install.
      if (state.scans++ === 0) return answer({ ok: false, problem: 'permission', detail: 'asked for Nearby devices' })
      return answer({ ok: true, hotspots: [{ ssid: 'ESPER-118AC0', rssi: -67, mhz: 2412 }], networks: 6, scanAsked: true })
    },
    joinHotspot: (ssid: string, password: string) => {
      state.asked.push(`joinHotspot ${ssid} ${password}`)
      send({ text: `asking to join ${ssid}`, state: 'asking' })
      setTimeout(() => send(state.joinOutcome), 20)
      return answer({ ok: true, detail: 'asking Android' })
    },
    leaveHotspot: () => {
      state.asked.push('leaveHotspot')
      return answer({ ok: true, detail: 'left the hotspot' })
    },
  }
  window.EsperAndroid = new Proxy(bridge, {
    get: (target, key: string) => target[key] ?? (() => answer({ ok: true })),
  }) as never
  return state
})

beforeEach(() => {
  document.body.innerHTML = ''
  globalThis.indexedDB = new IDBFactory()
  localStorage.clear()
  clearAppLog()
  resetCalls()
  resetScreen()
  android.scans = 0
  android.asked = []
  android.joinOutcome = { state: 'joined', text: 'on ESPER-118AC0' }
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setOnboardingRequired(true)
})

afterEach(() => {
  unmount()
  disconnectScreenWifi()
  window.history.replaceState(null, '', '/pictures')
  setOnboardingRequired(false)
})

const text = () => document.body.textContent ?? ''

async function toJoinStep() {
  await mount('/')
  await click(button('Set up my screen'))
  await click(button('It’s showing a QR code'))
}

describe('set-up on Android', () => {
  it('asks for Nearby devices, finds the screen’s Wi-Fi, joins it with its password, and stays on it', async () => {
    await toJoinStep()

    expect(text()).toContain('the “Nearby devices” permission')
    await click(button('Allow'))
    expect(text()).toContain('ESPER-118AC0')
    expect(text()).toContain('good (-67 dBm)')
    expect(text()).toContain('Pick your screen below and type the password it shows')

    await click(button('Pick'))
    const join = () => button('Join ESPER-118AC0') as HTMLButtonElement | undefined
    // The screen's password is 12 digits: too short isn't sent.
    await type(document.querySelector('.onboarding__network input'), '4821')
    expect(join()?.disabled).toBe(true)
    await type(document.querySelector('.onboarding__network input'), '482177305512')
    expect(join()?.disabled).toBe(false)
    await submit(document.querySelector('.onboarding__network'))

    await waitFor(() => text().includes('Your screen is ready'))
    expect(android.asked).toContain('joinHotspot ESPER-118AC0 482177305512')
    expect(calls.screen?.[0]).toEqual(['GET', 'http://192.168.4.1/info'])
    // It stays on the screen's Wi-Fi to send to it there; it never asks the screen to join another network.
    expect(android.asked).not.toContain('leaveHotspot')
    expect(calls.screen?.every(([method, url]) => method === 'GET' && String(url).startsWith('http://192.168.4.1/'))).toBe(true)

    await click(button('Start using Kybernetics'))
    expect(readOnboarded()?.screen).toBe('http://192.168.4.1/')
    expect(document.querySelector('nav.dock')).toBeTruthy()
    // The password went to Android only.
    expect(formatAppLog()).not.toContain('482177305512')
    expect(JSON.stringify({ ...localStorage })).not.toContain('482177305512')
  }, 15000)

  it('says why Android couldn’t join the screen’s Wi-Fi, and offers the QR code', async () => {
    android.joinOutcome = { state: 'failed', text: 'You said no.' }
    await toJoinStep()
    await click(button('Allow'))
    await click(button('Pick'))
    await type(document.querySelector('.onboarding__network input'), '482177305512')
    await submit(document.querySelector('.onboarding__network'))
    await settle(200)
    expect(document.querySelector('.onboarding__hotspot [role="alert"]')?.textContent).toBe(
      'Couldn’t join it: You said no. Check the password, or join it with the QR code below.',
    )
    expect(calls.screen).toBeUndefined()
    await click(button('show how'))
    expect(text()).toContain('Point your phone’s camera at the QR code on the screen and tap to join ESPER-…')
    expect(text()).toContain('If Android asks whether to stay connected, choose to stay.')
  })
})
