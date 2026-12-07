import { useEffect, useState } from 'react'

/**
 * Whether this app has been through set-up: a screen found on the Wi-Fi, from its hotspot or
 * already there. Until then the app shows only the onboarding (OnboardingPage.tsx); link → setup
 * can send it back there ("Set up a screen from the start").
 */

export const ONBOARDED_KEY = 'kybernetics:onboarded'
/** Where set-up had got to, so leaving the app for Wi-Fi settings doesn't lose it. */
export const ONBOARDING_PROGRESS_KEY = 'kybernetics:onboarding'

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
  } catch {
    // Nothing kept anyway.
  }
  changed()
}

export function needsOnboarding(): boolean {
  return required && readOnboarded() === null
}

/** True until set-up is done; follows markOnboarded and resetOnboarding. */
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
