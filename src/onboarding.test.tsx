// @vitest-environment happy-dom
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readKnownDevice } from './flash/deviceStore.ts'
import { setSetupDriver } from './flash/setup.ts'
import { browserDriver, setFlashDriver } from './flash/useFlash.ts'
import { clearAppLog, formatAppLog } from './native/appLog.ts'
import { markOnboarded, ONBOARDING_AGAIN_KEY, ONBOARDING_PROGRESS_KEY, readOnboarded, setOnboardingRequired } from './onboarding.ts'
import { button, calls, click, fakeFlash, fakeSetup, mount, resetCalls, settle, submit, type, unmount, waitFor } from './onboardingTestKit.tsx'

/**
 * Set-up comes before the rest of the app. Here without the Android bridge (as in a browser or on
 * iOS): the person joins the screen's hotspot in Wi-Fi settings themselves.
 */

beforeEach(() => {
  document.body.innerHTML = ''
  globalThis.indexedDB = new IDBFactory()
  localStorage.clear()
  // The app runs with the website's Wi-Fi switch on (.env.production).
  vi.stubEnv('VITE_WIFI', 'true')
  clearAppLog()
  resetCalls()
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

describe('set-up before anything else', () => {
  it('shows only set-up until it is done, whatever page was asked for', async () => {
    await mount('/shots')
    expect(text()).toContain('let’s get your screen talking to your phone')
    expect(document.querySelector('nav.dock')).toBeNull()
    expect(document.querySelector('[aria-label="Shot counter"]')).toBeNull()
    expect(button('Set up my screen')).toBeTruthy()
    expect(button('It’s already on my Wi-Fi')).toBeTruthy()
  })

  it('goes from a fresh screen to it answering on the home Wi-Fi, then opens the app', async () => {
    setSetupDriver(fakeSetup([{ state: 'joining', ssid: 'HomeWiFi' }, { state: 'joined', ssid: 'HomeWiFi', url: 'http://192.168.0.31/' }]))
    // The first round of GET /info (its address, then its .local name) misses, as while the phone switches back.
    setFlashDriver(fakeFlash(2))
    await mount('/')

    await click(button('Set up my screen'))
    expect(document.querySelector('.onboarding__steps [aria-current="step"]')?.textContent).toContain('power')
    expect(text()).toContain('shows a QR code that joins it')
    await click(button('It’s showing a QR code'))

    // No Android bridge: join it in Wi-Fi settings, then say so.
    expect(document.querySelector('.onboarding__steps [aria-current="step"]')?.textContent).toContain('its wi-fi')
    expect(text()).toContain('join ESPER-…')
    await click(button('I’m on its Wi-Fi'))
    await settle()
    expect(calls.status?.[0]).toEqual(['http://192.168.4.1/'])
    expect(calls.scan).toEqual([['http://192.168.4.1/']])

    // The screen's own list of networks.
    expect(document.querySelector('.onboarding__steps [aria-current="step"]')?.textContent).toContain('your wi-fi')
    expect(text()).toContain('ESPER-118AC0 is listening')
    expect(text()).toContain('HomeWiFi')
    await click(document.querySelector('input[name="onboarding-network"][value="HomeWiFi"]'))
    await type(document.querySelector('.onboarding__network input[type="password"]'), 'hunter22')
    await submit(document.querySelector('.onboarding__network'))
    expect(calls.join).toEqual([['http://192.168.4.1/', 'HomeWiFi', 'hunter22']])

    // Joined: find it on the home Wi-Fi.
    await waitFor(() => text().includes('Your screen is on HomeWiFi at http://192.168.0.31/'))
    expect(document.querySelector('.onboarding__steps [aria-current="step"]')?.textContent).toContain('find it')
    await waitFor(() => text().includes('Your screen is ready'))
    expect(calls.findScreen).toEqual([['http://192.168.0.31/'], ['http://esper-118ac0.local/'], ['http://192.168.0.31/']])
    expect(text()).toContain('Your screen is ready')
    expect(text()).toContain('esper-118ac0')
    expect(readKnownDevice()).toMatchObject({ url: 'http://192.168.0.31/', localUrl: 'http://esper-118ac0.local/' })

    await click(button('Start using Kybernetics'))
    expect(readOnboarded()).toMatchObject({ screen: 'http://192.168.0.31/' })
    expect(localStorage.getItem(ONBOARDING_PROGRESS_KEY)).toBeNull()
    expect(window.location.pathname).toBe('/')
    expect(document.querySelector('nav.dock')).toBeTruthy()
    // The password went to the screen only.
    expect(formatAppLog()).not.toContain('hunter22')
    expect(JSON.stringify({ ...localStorage })).not.toContain('hunter22')
  }, 15000)

  it('says why the screen couldn’t join, and lets you try again', async () => {
    setSetupDriver(fakeSetup([{ state: 'failed', ssid: 'HomeWiFi', problem: 'wrong password' }]))
    await mount('/')
    await click(button('Set up my screen'))
    await click(button('It’s showing a QR code'))
    await click(button('I’m on its Wi-Fi'))
    await settle()
    await click(document.querySelector('input[name="onboarding-network"][value="HomeWiFi"]'))
    await type(document.querySelector('.onboarding__network input[type="password"]'), 'wrong')
    await submit(document.querySelector('.onboarding__network'))
    await settle(1300)
    expect(document.querySelector('.onboarding__network [role="alert"]')?.textContent).toMatch(/The password for HomeWiFi was wrong/)
    expect(text()).toContain('Its hotspot is still on')
    expect(button('Join HomeWiFi')).toBeTruthy()
  }, 8000)

  it('says when the phone isn’t on the screen’s hotspot', async () => {
    setSetupDriver({
      ...fakeSetup([]),
      setupStatus: async () => {
        throw new Error('timed out')
      },
    })
    await mount('/')
    await click(button('Set up my screen'))
    await click(button('It’s showing a QR code'))
    await click(button('I’m on its Wi-Fi'))
    await settle()
    expect(text()).toContain('The screen didn’t answer at 192.168.4.1 (timed out). Is this phone on its ESPER Wi-Fi?')
  })

  it('takes a screen that is already on the Wi-Fi, by its address', async () => {
    setFlashDriver(fakeFlash())
    await mount('/')
    await click(button('It’s already on my Wi-Fi'))
    const input = document.querySelector('.onboarding__existing input') as HTMLInputElement
    await type(input, '192.168.0.31')
    await submit(input.closest('form'))
    await settle()
    await click(button('Use this screen'))
    expect(text()).toContain('Your screen is ready')
    await click(button('Start using Kybernetics'))
    expect(readOnboarded()?.screen).toBe('http://192.168.0.31/')
  })

  it('picks up where it was after leaving the app', async () => {
    localStorage.setItem(ONBOARDING_PROGRESS_KEY, JSON.stringify({ step: 'network', hotspot: 'ESPER-118AC0' }))
    await mount('/')
    // Back on the step that asks the screen again.
    expect(document.querySelector('.onboarding__steps [aria-current="step"]')?.textContent).toContain('its wi-fi')
  })

  it('goes on to sending over USB, where the phone can', async () => {
    setFlashDriver({ ...browserDriver, hasWebSerial: () => false })
    await mount('/')
    expect(text()).not.toContain('It’s plugged into this phone')
    unmount()

    setFlashDriver({ ...browserDriver, hasWebSerial: () => true })
    await mount('/')
    await click(button('It’s plugged into this phone'))
    expect(text()).toContain('set-up · a screen plugged into this phone')
    expect(text()).toContain('Send over USB')
    await click(button('Start using Kybernetics'))
    expect(readOnboarded()).toMatchObject({ screen: null })
    expect(window.location.pathname).toBe('/pictures')
    expect(document.querySelector('nav.dock')).toBeTruthy()
  })

  it('opens again from the plug at the top of every page, and can be left unfinished', async () => {
    markOnboarded('http://192.168.0.31/', 1000)
    setFlashDriver({ ...browserDriver, hasWebSerial: () => true })
    await mount('/shots')
    expect(document.querySelector('nav.dock')).toBeTruthy()
    expect(text()).toContain('A shot counter')
    // Set-up was done, so there's no way back to the app from the first run of it, only from this one.
    const plug = document.querySelector<HTMLButtonElement>('.site-bar__setup')
    expect(plug?.getAttribute('aria-label')).toBe('Set up a screen')

    await click(plug)
    expect(text()).toContain('let’s get your screen talking to your phone')
    expect(document.querySelector('nav.dock')).toBeNull()
    // Gone part way, then back to the app: as it was, the screen it knew included.
    await click(button('Set up my screen'))
    expect(document.querySelector('.onboarding__steps [aria-current="step"]')?.textContent).toContain('power')
    await click(button('back to the app'))
    expect(document.querySelector('nav.dock')).toBeTruthy()
    expect(text()).toContain('A shot counter')
    expect(readOnboarded()).toEqual({ at: 1000, screen: 'http://192.168.0.31/' })
    expect(localStorage.getItem(ONBOARDING_AGAIN_KEY)).toBeNull()
    expect(localStorage.getItem(ONBOARDING_PROGRESS_KEY)).toBeNull()

    // Opened again, it starts from the beginning and stays open across a restart of the app.
    await click(document.querySelector('.site-bar__setup'))
    unmount()
    await mount('/shots')
    expect(text()).toContain('let’s get your screen talking to your phone')
    // Finished this time: the app knows the new answer, and set-up is closed again.
    await click(button('It’s plugged into this phone'))
    await click(button('Start using Kybernetics'))
    expect(readOnboarded()).toMatchObject({ screen: null })
    expect(localStorage.getItem(ONBOARDING_AGAIN_KEY)).toBeNull()
    expect(document.querySelector('nav.dock')).toBeTruthy()
  })

  it('has no way back to the app the first time through', async () => {
    await mount('/')
    expect(button('back to the app')).toBeUndefined()
    // Nor does a stray "again" mark open it once set-up is done for real elsewhere.
    localStorage.setItem(ONBOARDING_AGAIN_KEY, '1')
    unmount()
    await mount('/')
    expect(button('back to the app')).toBeUndefined()
  })
})
