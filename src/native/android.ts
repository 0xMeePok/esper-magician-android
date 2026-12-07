/**
 * The Android-only bridge that MainActivity.kt adds to the page as `window.EsperAndroid`.
 * Every method returns a JSON string. It is null everywhere else.
 */
type Bridge = {
  /** Wi-Fi and network state: { wifi, validated, bound, network, ssid, ip, multicast, nearbyWifi, sdk } */
  status(): string
  /** Holds a Wi-Fi MulticastLock while on (mDNS answers are dropped without one). */
  multicastLock(on: boolean): string
  /** Sends this app's traffic over Wi-Fi even when that Wi-Fi has no internet (the screen's hotspot). */
  bindToWifi(on: boolean): string
  openWifiSettings(): string
  /** Asks for the "Nearby Wi-Fi devices" permission (Android 13 and newer). */
  requestNearbyWifi(): string
  /** The screens' ESPER-… hotspots in the phone's Wi-Fi scan: { hotspots: [{ ssid, rssi, mhz }] } or a problem. */
  findHotspots(): string
  /** Joins a screen's own Wi-Fi from the app, with its password (Android 10+); the outcome comes as a "hotspot" event. */
  joinHotspot(ssid: string, password: string): string
  /** Lets go of the hotspot; the phone goes back to its usual Wi-Fi. */
  leaveHotspot(): string
  saveToDownloads(name: string, text: string): string
  copyText(text: string): string
  shareText(title: string, text: string): string
}

declare global {
  interface Window {
    EsperAndroid?: Bridge
  }
}

export type AndroidResult = { ok: boolean; detail?: string; path?: string; [key: string]: unknown }

export function androidBridge(): Bridge | null {
  return typeof window !== 'undefined' ? (window.EsperAndroid ?? null) : null
}

export const ON_ANDROID = androidBridge() !== null

/** Calls the bridge and reads its JSON answer. Null when there is no bridge. */
export function callAndroid(call: (bridge: Bridge) => string): AndroidResult | null {
  const bridge = androidBridge()
  if (!bridge) return null
  try {
    return JSON.parse(call(bridge)) as AndroidResult
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Network events from Android (Wi-Fi up/down, binding, the screen's hotspot), as `esper-android`
 * window events. `state` is set on hotspot events: asking, joined, failed, lost, left,
 * scan-allowed, scan-refused.
 */
export type AndroidEvent = { type: string; text: string; level?: 'info' | 'warn' | 'error'; state?: string }

export function onAndroidEvent(handler: (event: AndroidEvent) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<AndroidEvent>).detail)
  window.addEventListener('esper-android', listener)
  return () => window.removeEventListener('esper-android', listener)
}
