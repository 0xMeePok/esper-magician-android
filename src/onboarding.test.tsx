// @vitest-environment happy-dom
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { currentScreenWifi, disconnectScreenWifi, WIFI_MESSAGES } from './flash/screenWifi.ts'
import { browserDriver, setFlashDriver } from './flash/useFlash.ts'
import { clearAppLog } from './native/appLog.ts'
import type { ScreenRequest } from './native/http.ts'
import { markOnboarded, ONBOARDING_AGAIN_KEY, ONBOARDING_PROGRESS_KEY, readOnboarded, setOnboardingRequired } from './onboarding.ts'
import { button, calls, click, mount, resetCalls, resetScreen, screenAt, settle, unmount, waitFor } from './onboardingTestKit.tsx'

/**
 * Set-up comes before the rest of the app, and only gets this phone onto the screen's own Wi-Fi.
 * Here without the Android bridge (as on iOS): the person joins the screen's Wi-Fi with the camera
 * or in Wi-Fi settings, then the app asks the screen GET /info at 192.168.4.1. The screen at the
 * far end of the app's requests is a stand-in (onboardingTestKit.tsx answerScreen).
 */
vi.mock('./native/http.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./native/http.ts')>()),
  screenRequest: async (request: ScreenRequest) => (await import('./onboardingTestKit.tsx')).answerScreen(request),
}))

beforeEach(() => {
  document.body.innerHTML = ''
  globalThis.indexedDB = new IDBFactory()
  localStorage.clear()
  clearAppLog()
  resetCalls()
  resetScreen()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setOnboardingRequired(true)
})

afterEach(() => {
  unmount()
  disconnectScreenWifi()
  window.history.replaceState(null, '', '/pictures')
  setFlashDriver()
  setOnboardingRequired(false)
})

const text = () => document.body.textContent ?? ''
const current = () => document.querySelector('.onboarding__steps [aria-current="step"]')?.textContent

async function toJoinStep() {
  await mount('/')
  await click(button('Set up my screen'))
  await click(button('It’s showing a QR code'))
}

describe('set-up before anything else', () => {
  it('shows only set-up until it is done, whatever page was asked for', async () => {
    await mount('/shots')
    expect(text()).toContain('let’s get your screen talking to your phone')
    expect(document.querySelector('nav.dock')).toBeNull()
    expect(document.querySelector('[aria-label="Shot counter"]')).toBeNull()
    expect(button('Set up my screen')).toBeTruthy()
    // Set-up only joins the screen's own Wi-Fi: putting it on another network is for Boards.
    expect(button('It’s already on my Wi-Fi')).toBeUndefined()
  })

  it('shows the join card a new screen shows: its Wi-Fi’s name, its password and the QR code', async () => {
    await mount('/')
    const card = document.querySelector('.onboarding__setup-card')
    expect(card?.textContent).toContain('JOIN WI-FI')
    expect(card?.textContent).toContain('PASSWORD')
    expect(card?.textContent).toContain('SCAN TO JOIN')
    // A version 3 QR code drawn as dark runs inside its white square.
    expect(card?.querySelectorAll('rect').length).toBeGreaterThan(50)
  })

  it('goes from a fresh screen to the phone on its own Wi-Fi, then opens the app', async () => {
    setFlashDriver({ ...browserDriver, hasWebSerial: () => false })
    await mount('/')

    await click(button('Set up my screen'))
    expect(current()).toContain('power')
    expect(text()).toContain('a QR code that joins it')
    await click(button('It’s showing a QR code'))

    // No Android bridge: join it with the camera or in Wi-Fi settings, then say so.
    expect(current()).toContain('its wi-fi')
    expect(text()).toContain('join ESPER-…')
    await click(button('I’m on its Wi-Fi'))
    await waitFor(() => text().includes('Your screen is ready'))
    // It asked the screen at its own address (then reads its log there), and sent it nothing.
    expect(calls.screen?.[0]).toEqual(['GET', 'http://192.168.4.1/info'])
    expect(calls.screen?.every(([method, url]) => method === 'GET' && String(url).startsWith('http://192.168.4.1/'))).toBe(true)
    expect(text()).toContain('ESPER-118AC0')
    expect(text()).toContain('http://192.168.4.1/')
    expect(currentScreenWifi()?.info.own).toBe('ESPER-118AC0')

    await click(button('Start using Kybernetics'))
    expect(readOnboarded()).toMatchObject({ screen: 'http://192.168.4.1/' })
    expect(localStorage.getItem(ONBOARDING_PROGRESS_KEY)).toBeNull()
    expect(window.location.pathname).toBe('/')
    expect(document.querySelector('nav.dock')).toBeTruthy()
  })

  it('says when the phone isn’t on the screen’s Wi-Fi', async () => {
    screenAt.status = 404
    await toJoinStep()
    await click(button('I’m on its Wi-Fi'))
    await waitFor(() => Boolean(document.querySelector('.onboarding__hotspot [role="alert"]')))
    expect(document.querySelector('.onboarding__hotspot [role="alert"]')?.textContent).toBe(WIFI_MESSAGES.unreachable)
    expect(current()).toContain('its wi-fi')
    expect(button('I’m on its Wi-Fi')).toBeTruthy()
  })

  it('says when the screen’s player is from before it had its own Wi-Fi', async () => {
    screenAt.info = { firmware: 'ESPER player', version: '1.23.0', hostname: 'esper-118ac0' }
    await toJoinStep()
    await click(button('I’m on its Wi-Fi'))
    await waitFor(() => Boolean(document.querySelector('.onboarding__hotspot [role="alert"]')))
    expect(document.querySelector('.onboarding__hotspot [role="alert"]')?.textContent).toBe(WIFI_MESSAGES['old-firmware'])
  })

  it('picks up where it was after leaving the app, older home Wi-Fi steps included', async () => {
    localStorage.setItem(ONBOARDING_PROGRESS_KEY, JSON.stringify({ step: 'network', hotspot: 'ESPER-118AC0' }))
    await mount('/')
    // Back on joining the screen's own Wi-Fi: set-up has no home Wi-Fi step any more.
    expect(current()).toContain('its wi-fi')
    expect(document.querySelector('input[type="password"]')).toBeNull()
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
    markOnboarded('http://192.168.4.1/', 1000)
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
    expect(current()).toContain('power')
    await click(button('back to the app'))
    expect(document.querySelector('nav.dock')).toBeTruthy()
    expect(text()).toContain('A shot counter')
    expect(readOnboarded()).toEqual({ at: 1000, screen: 'http://192.168.4.1/' })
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
    await settle()
  })
})
