import { useCallback, useEffect, useRef, useState } from 'react'
import { askInfo, type ScreenInfo } from '../flash/wifi.ts'
import { addAppLog } from './appLog.ts'
import { IN_APP, invoke, listen } from './tauri.ts'

/**
 * Finding screens with Bonjour/mDNS (src-tauri/src/discovery.rs). The player advertises
 * `_http._tcp` on host esper-xxxxxx.local, so every `_http._tcp` service is looked at, the ones
 * whose host starts with "esper-" are kept, and each is checked with GET /info.
 */
type NativeEvent =
  | { kind: 'started'; detail: string }
  | { kind: 'query'; detail: string }
  | { kind: 'found'; name: string }
  | {
      kind: 'resolved'
      name: string
      fullname: string
      host: string
      port: number
      addresses: string[]
      txt: Array<[string, string]>
      esper: boolean
    }
  | { kind: 'removed'; name: string }
  | { kind: 'stopped'; detail: string }
  | { kind: 'problem'; detail: string }
  | { kind: 'network'; detail: string }

export type ScreenCheck = { status: 'checking' } | { status: 'ok'; info: ScreenInfo } | { status: 'failed'; reason: string }

export type FoundScreen = {
  /** The advertised name, "ESPER screen" (or "ESPER screen (2)" when two share a network). */
  name: string
  host: string
  port: number
  addresses: string[]
  url: string
  localUrl: string
  check: ScreenCheck
}

export type DiscoveryStatus = 'unavailable' | 'off' | 'starting' | 'on' | 'failed'

/** Browsing stops by itself after this long; "Search again" restarts it. */
export const SEARCH_MS = 120000

const withPort = (host: string, port: number) => (port === 80 ? host : `${host}:${port}`)

function addressUrl(address: string, port: number): string {
  const host = address.includes(':') ? `[${address}]` : address
  return `http://${withPort(host, port)}/`
}

export function useDiscovery(autoStart: boolean) {
  const [status, setStatus] = useState<DiscoveryStatus>(IN_APP ? 'off' : 'unavailable')
  const [problem, setProblem] = useState<string | null>(null)
  const [screens, setScreens] = useState<FoundScreen[]>([])
  const [ignored, setIgnored] = useState<string[]>([])
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const checked = useRef(new Map<string, string>()) // host → addresses it was checked at
  // mDNS answers arrive once per network interface; the log says each thing once.
  const said = useRef(new Set<string>())
  const sayOnce = (key: string, text: string) => {
    if (said.current.has(key)) return
    said.current.add(key)
    addAppLog('discovery', text, 'info', false)
  }

  const confirm = useCallback(async (found: FoundScreen) => {
    const update = (check: ScreenCheck) =>
      setScreens((all) => all.map((screen) => (screen.host === found.host ? { ...screen, check } : screen)))
    try {
      const info = await askInfo(found.url, 6000)
      update({ status: 'ok', info })
      addAppLog('discovery', `confirmed ${found.host}: ${info.firmware ?? '?'} ${info.version ?? '?'}, ${info.screen?.width ?? '?'}×${info.screen?.height ?? '?'}`, 'info')
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      update({ status: 'failed', reason })
      addAppLog('discovery', `${found.host} didn't answer GET /info: ${reason}`, 'warn')
    }
  }, [])

  const handle = useCallback(
    (event: NativeEvent) => {
      switch (event.kind) {
        case 'started':
          setStatus('on')
          addAppLog('discovery', event.detail, 'info', false)
          return
        case 'query':
          sayOnce('query', event.detail)
          return
        case 'found':
          sayOnce(`found:${event.name}`, `found “${event.name}”, asking where it is…`)
          return
        case 'resolved': {
          if (!event.esper) {
            sayOnce(`ignored:${event.name}`, `ignored “${event.name}” at ${event.host}: not an ESPER screen`)
            setIgnored((all) => (all.includes(event.name) ? all : [...all, event.name]))
            return
          }
          const ipv4 = event.addresses.filter((address) => !address.includes(':'))
          const best = ipv4[0] ?? event.addresses[0]
          sayOnce(
            `resolved:${event.host}:${event.port}:${event.addresses.join(',')}`,
            `“${event.name}” is ${event.host}:${event.port} at ${event.addresses.join(', ') || 'no address yet'}`,
          )
          if (!best) return
          const found: FoundScreen = {
            name: event.name,
            host: event.host,
            port: event.port,
            addresses: event.addresses,
            url: addressUrl(best, event.port),
            localUrl: `http://${withPort(event.host, event.port)}/`,
            check: { status: 'checking' },
          }
          const key = `${found.url}`
          const again = checked.current.get(found.host) !== key
          setScreens((all) => {
            const old = all.find((screen) => screen.host === found.host)
            const next = old && !again ? { ...found, check: old.check } : found
            return old ? all.map((screen) => (screen.host === found.host ? next : screen)) : [...all, next]
          })
          if (again) {
            checked.current.set(found.host, key)
            void confirm(found)
          }
          return
        }
        case 'removed':
          said.current.delete(`found:${event.name}`)
          addAppLog('discovery', `“${event.name}” left the network`, 'info', false)
          return
        case 'stopped':
          setStatus('off')
          addAppLog('discovery', event.detail, 'info', false)
          return
        case 'problem':
          setProblem(event.detail)
          addAppLog('discovery', event.detail, 'warn', false)
          return
        case 'network':
          addAppLog('discovery', event.detail, 'info', false)
      }
    },
    [confirm],
  )

  useEffect(() => {
    if (!IN_APP) return
    let unlisten: (() => void) | null = null
    let gone = false
    void listen<NativeEvent>('discovery', ({ payload }) => handle(payload)).then((stop) => {
      if (gone) stop()
      else unlisten = stop
    })
    return () => {
      gone = true
      unlisten?.()
    }
  }, [handle])

  const stop = useCallback(async () => {
    if (stopTimer.current) clearTimeout(stopTimer.current)
    stopTimer.current = null
    if (!IN_APP) return
    await invoke('discovery_stop').catch(() => {})
    setStatus('off')
  }, [])

  const start = useCallback(async () => {
    if (!IN_APP) return
    await invoke('discovery_stop').catch(() => {})
    checked.current.clear()
    said.current.clear()
    setScreens([])
    setIgnored([])
    setProblem(null)
    setStatus('starting')
    try {
      await invoke('discovery_start')
      setStatus('on')
      setStartedAt(Date.now())
      if (stopTimer.current) clearTimeout(stopTimer.current)
      stopTimer.current = setTimeout(() => {
        addAppLog('discovery', `stopped looking after ${SEARCH_MS / 1000} s; press “Search again” to look again`)
        void stop()
      }, SEARCH_MS)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      setStatus('failed')
      setProblem(detail)
      addAppLog('discovery', `couldn't start looking: ${detail}`, 'error')
    }
  }, [stop])

  useEffect(() => {
    if (autoStart) void start()
    return () => {
      if (stopTimer.current) clearTimeout(stopTimer.current)
    }
    // Only when the app opens.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return { status, problem, screens, ignored, startedAt, start, stop, recheck: confirm }
}
