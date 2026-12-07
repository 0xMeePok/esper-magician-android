import { useEffect, useState } from 'react'

/**
 * Whether this app has been through set-up: a screen found on the Wi-Fi, from its hotspot or
 * already there, or one plugged into the phone. Until then the app shows only the onboarding
 * (OnboardingPage.tsx). After that, the plug at the top of every page opens it again
 * (openOnboarding), and it can be left from there without finishing (closeOnboarding).
 */

export const ONBOARDED_KEY = 'kybernetics:onboarded'
/** Where set-up had got to, so leaving the app for Wi-Fi settings doesn't lose it. */
export const ONBOARDING_PROGRESS_KEY = 'kybernetics:onboarding'
/** Set-up opened again after it was done; kept, so leaving the app for Wi-Fi settings doesn't end it. */
export const ONBOARDING_AGAIN_KEY = 'kybernetics:onboarding-again'

export type Onboarded = { at: number; screen: string | null }

let required = true
const listeners = new Set<() => void>()

function changed() {
  listeners.forEach((listener) => listener())
}

/** Tests of other pages render the app as if set-up were done; the onboarding's own tests turn it back on. */
export function setOnboardingRequired(on: boolean) {
  required = on
  changed()
}

export function readOnboarded(): Onboarded | null {
  try {
    const raw = localStorage.getItem(ONBOARDED_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<Onboarded>
    return { at: typeof value.at === 'number' ? value.at : 0, screen: typeof value.screen === 'string' ? value.screen : null }
  } catch {
    return null
  }
}

export function markOnboarded(screen: string | null, now = Date.now()) {
  try {
    localStorage.setItem(ONBOARDED_KEY, JSON.stringify({ at: now, screen }))
    localStorage.removeItem(ONBOARDING_PROGRESS_KEY)
    localStorage.removeItem(ONBOARDING_AGAIN_KEY)
  } catch {
    // Storage off: set-up shows again next time the app starts.
  }
  changed()
}

/** Back to the start of set-up, to set up a screen as if new. */
export function resetOnboarding() {
  try {
    localStorage.removeItem(ONBOARDED_KEY)
    localStorage.removeItem(ONBOARDING_PROGRESS_KEY)
    localStorage.removeItem(ONBOARDING_AGAIN_KEY)
  } catch {
    // Nothing kept anyway.
  }
  changed()
}

/** Set-up again, from its start, keeping what the app already knows until it's finished. */
export function openOnboarding() {
  try {
    localStorage.setItem(ONBOARDING_AGAIN_KEY, '1')
    localStorage.removeItem(ONBOARDING_PROGRESS_KEY)
  } catch {
    // Storage off: nothing to open it with.
  }
  changed()
}

/** Back to the app from set-up opened again, without finishing it. */
export function closeOnboarding() {
  try {
    localStorage.removeItem(ONBOARDING_AGAIN_KEY)
    localStorage.removeItem(ONBOARDING_PROGRESS_KEY)
  } catch {
    // Nothing kept anyway.
  }
  changed()
}

/** True while set-up was opened again after being done, so it can be left unfinished. */
export function onboardingAgain(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_AGAIN_KEY) === '1' && readOnboarded() !== null
  } catch {
    return false
  }
}

export function needsOnboarding(): boolean {
  return required && (readOnboarded() === null || onboardingAgain())
}

/** True until set-up is done, and while it's open again; follows the functions above. */
export function useNeedsOnboarding(): boolean {
  const [needs, setNeeds] = useState(needsOnboarding)
  useEffect(() => {
    const update = () => setNeeds(needsOnboarding())
    listeners.add(update)
    update()
    return () => {
      listeners.delete(update)
    }
  }, [])
  return needs
}
