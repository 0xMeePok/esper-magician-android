// @vitest-environment happy-dom
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSetupDriver } from './flash/setup.ts'
import { setFlashDriver } from './flash/useFlash.ts'
import { clearAppLog } from './native/appLog.ts'
import { readOnboarded, setOnboardingRequired } from './onboarding.ts'
import { button, calls, click, fakeFlash, fakeSetup, mount, resetCalls, settle, submit, type, unmount, waitFor } from './onboardingTestKit.tsx'

/**
 * Set-up in the Android app: it looks for the screen's ESPER-… hotspot in the phone's own Wi-Fi scan
 * and joins it itself (MainActivity.kt findHotspots / joinHotspot / leaveHotspot). The bridge here
 * is a stand-in that answers as MainActivity does; it has to be on the page before the app loads,
 * because the app decides it is on Android when it starts.
 */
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
    joinHotspot: (ssid: string) => {
      state.asked.push(`joinHotspot ${ssid}`)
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
  // The app runs with the website's Wi-Fi switch on (.env.production).
  vi.stubEnv('VITE_WIFI', 'true')
  clearAppLog()
  resetCalls()
  android.scans = 0
  android.asked = []
  android.joinOutcome = { state: 'joined', text: 'on ESPER-118AC0' }
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setOnboardingRequired(true)
})

afterEach(() => {
  vi.unstubAllEnvs()
  unmount()
  window.history.replaceState(null, '', '/pictures')
  setFlashDriver()
  setSetupDriver()
  setOnboardingRequired(false)
})

const text = () => document.body.textContent ?? ''

async function toHotspotStep() {
  await mount('/')
  await click(button('Set up my screen'))
  await click(button('It’s showing a QR code'))
}

describe('set-up on Android', () => {
  it('asks for Nearby devices, finds the screen’s hotspot, joins it, and lets go of it once the screen is on the Wi-Fi', async () => {
    setSetupDriver(fakeSetup([{ state: 'joined', ssid: 'HomeWiFi', url: 'http://192.168.0.31/' }]))
    setFlashDriver(fakeFlash())
    await toHotspotStep()

    expect(text()).toContain('the “Nearby devices” permission')
    await click(button('Allow'))
    expect(text()).toContain('ESPER-118AC0')
    expect(text()).toContain('good (-67 dBm)')
    expect(text()).toContain('Pick your screen below. Android asks if the app can join it')

    await click(button('Join'))
    await waitFor(() => text().includes('ESPER-118AC0 is listening'))
    expect(android.asked).toContain('joinHotspot ESPER-118AC0')
    expect(calls.status?.[0]).toEqual(['http://192.168.4.1/'])

    await click(document.querySelector('input[name="onboarding-network"][value="HomeWiFi"]'))
    await type(document.querySelector('.onboarding__network input[type="password"]'), 'hunter22')
    await submit(document.querySelector('.onboarding__network'))
    await waitFor(() => text().includes('Your screen is ready'))
    expect(android.asked).toContain('leaveHotspot')
    expect(calls.findScreen?.[0]).toEqual(['http://192.168.0.31/'])

    await click(button('Start using Kybernetics'))
    expect(readOnboarded()?.screen).toBe('http://192.168.0.31/')
    expect(document.querySelector('nav.dock')).toBeTruthy()
  }, 15000)

  it('says why Android couldn’t join the hotspot, and offers the manual way', async () => {
    setSetupDriver(fakeSetup([]))
    android.joinOutcome = { state: 'failed', text: 'You said no.' }
    await toHotspotStep()
    await click(button('Allow'))
    await click(button('Join'))
    await settle(200)
    expect(document.querySelector('.onboarding__hotspot [role="alert"]')?.textContent).toBe(
      'Couldn’t join it: You said no. Try again, or join it yourself below.',
    )
    expect(calls.status).toBeUndefined()
    await click(button('show how'))
    expect(text()).toContain('Point your phone’s camera at the QR code on the screen and tap to join ESPER-…')
    expect(text()).toContain('If Android asks whether to stay connected, choose to stay.')
  })
})
