import { callAndroid, onAndroidEvent, ON_ANDROID } from './android.ts'
import { addAppLog } from './appLog.ts'

/**
 * The screen's setup hotspot, ESPER-XXXXXX, as this phone sees it. On Android the app can look for
 * it in the phone's own Wi-Fi scan and join it itself (MainActivity.kt); elsewhere the person
 * joins it in Wi-Fi settings and these say so.
 */

export type Hotspot = { ssid: string; rssi: number; mhz: number }

export type HotspotScan =
  | { ok: true; hotspots: Hotspot[]; networks: number }
  /** permission: asked for it just now; wifi-off, location-off: the phone's settings; other: see detail. */
  | { ok: false; problem: 'unsupported' | 'permission' | 'wifi-off' | 'location-off' | 'other'; detail: string }

/** Whether this app can look for the hotspot itself (only on Android). */
export const CAN_FIND_HOTSPOTS = ON_ANDROID

/** Android 10 (API 29) and newer can join it from the app. */
export function canJoinHotspotInApp(): boolean {
  const status = callAndroid((bridge) => bridge.status())
  return Boolean(status?.ok) && typeof status?.sdk === 'number' && status.sdk >= 29
}

export function findHotspots(): HotspotScan {
  const answer = callAndroid((bridge) => bridge.findHotspots())
  if (!answer) return { ok: false, problem: 'unsupported', detail: 'only the Android app can look for it' }
  if (!answer.ok) {
    const problem = answer.problem
    return {
      ok: false,
      problem: problem === 'permission' || problem === 'wifi-off' || problem === 'location-off' ? problem : 'other',
      detail: answer.detail ?? '',
    }
  }
  const hotspots = Array.isArray(answer.hotspots)
    ? (answer.hotspots as Hotspot[]).filter((spot) => typeof spot?.ssid === 'string' && typeof spot.rssi === 'number')
    : []
  return { ok: true, hotspots, networks: typeof answer.networks === 'number' ? answer.networks : 0 }
}

/** How a hotspot's signal reads to a person. The screen's little antenna is weak up close. */
export function signalWords(rssi: number): string {
  if (rssi >= -60) return 'strong'
  if (rssi >= -72) return 'good'
  if (rssi >= -82) return 'weak: bring the phone closer'
  return 'very weak: bring the phone right next to it'
}

export type JoinOutcome = { joined: true } | { joined: false; why: string }

/**
 * Asks Android to join the hotspot. It shows its own "connect to ESPER-…?" sheet; this waits for
 * the answer (up to 75 s: Android gives up on its own after 60).
 */
export function joinHotspot(ssid: string): Promise<JoinOutcome> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (outcome: JoinOutcome) => {
      if (settled) return
      settled = true
      stop()
      clearTimeout(timer)
      resolve(outcome)
    }
    const stop = onAndroidEvent((event) => {
      if (event.type !== 'hotspot') return
      if (event.state === 'joined') finish({ joined: true })
      if (event.state === 'failed') finish({ joined: false, why: event.text })
    })
    const timer = setTimeout(() => finish({ joined: false, why: 'Android didn’t answer in time.' }), 75000)
    const asked = callAndroid((bridge) => bridge.joinHotspot(ssid))
    if (!asked) finish({ joined: false, why: 'Only the Android app can join it itself.' })
    else if (!asked.ok) finish({ joined: false, why: asked.detail ?? 'Android said no.' })
    else addAppLog('wifi', `asked Android to join ${ssid}`)
  })
}

/** Lets go of the hotspot, so the phone goes back to its usual Wi-Fi. */
export function leaveHotspot() {
  const left = callAndroid((bridge) => bridge.leaveHotspot())
  if (left) addAppLog('wifi', `hotspot: ${left.detail ?? (left.ok ? 'left' : 'couldn’t leave')}`)
}

/** Waits for the "Nearby devices" (or location) answer after findHotspots asked for it. */
export function onScanPermission(handler: (granted: boolean) => void): () => void {
  return onAndroidEvent((event) => {
    if (event.type === 'hotspot' && (event.state === 'scan-allowed' || event.state === 'scan-refused')) handler(event.state === 'scan-allowed')
  })
}
