import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { FLASH_COPY } from '../flash/copy.ts'
import type { WifiLogState } from '../flash/useFlash.ts'
import {
  checkBoardLog,
  isWifiLine,
  screenWifi,
  signalWords,
  type Check,
  type Expected,
  type LogLine,
  type ScreenWifi,
} from '../flash/serialLog.ts'
import LogTools from './LogTools.tsx'
import './serial-panel.css'

const VIEW_STORAGE_KEY = 'esper-magician:serial-view'
type View = 'wifi' | 'all'

function readView(): View {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'wifi' ? 'wifi' : 'all'
  } catch {
    return 'all'
  }
}

function lineText(line: LogLine) {
  return `${line.source === 'note' ? '[note] ' : ''}${line.text}`
}

type LogProps = {
  log: LogLine[]
  /** The address the log is read from, if this app knows one. */
  knownUrl: string | null
  wifiLog: WifiLogState
  lastHeard: number | null
  onStart: () => void
  onStop: () => void
  onClear: () => void
}

/** The screen's own log, read over Wi-Fi, as received. */
export default function SerialPanel({ log, knownUrl, wifiLog, lastHeard, onStart, onStop, onClear }: LogProps) {
  const headingId = useId()
  const pre = useRef<HTMLPreElement>(null)
  const [view, setView] = useState<View>(readView)
  const shown = useMemo(() => (view === 'wifi' ? log.filter(isWifiLine) : log), [log, view])
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    const element = pre.current
    if (element) element.scrollTop = element.scrollHeight
  }, [shown])

  function chooseView(next: View) {
    setView(next)
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next)
    } catch {
      // Storage off: the choice lasts until the app restarts.
    }
  }

  return (
    <section className="serial" aria-labelledby={headingId}>
      <div className="serial__top">
        <h3 id={headingId}>{FLASH_COPY.serialHeading}</h3>
        <div className="serial__views" role="radiogroup" aria-label={FLASH_COPY.serialViewLabel}>
          {(['all', 'wifi'] as const).map((option) => (
            <label key={option} className="serial__view">
              <input type="radio" name="serial-view" value={option} checked={view === option} onChange={() => chooseView(option)} />
              {option === 'wifi' ? FLASH_COPY.serialViewWifi : FLASH_COPY.serialViewAll}
            </label>
          ))}
        </div>
      </div>
      <p className="helper serial__status">
        {!knownUrl
          ? FLASH_COPY.serialNoScreen
          : wifiLog === 'off'
            ? `Not reading. ${FLASH_COPY.serialHelper}`
            : (
                <>
                  {FLASH_COPY.serialReadingWifi} <code>{knownUrl}</code>
                  {lastHeard ? ` · last answer ${Math.max(0, Math.round((now - lastHeard) / 1000))} s ago` : ''}
                </>
              )}
      </p>
      {wifiLog === 'failed' ? (
        <p className="board-error" role="alert">
          {FLASH_COPY.serialWifiFailed}
        </p>
      ) : null}

      <pre ref={pre} className="serial__log" aria-live="off" tabIndex={0}>
        {shown.length
          ? shown.map((line, index) => (
              <span key={index} className={`serial__line serial__line--${line.source}`}>
                {lineText(line)}
                {'\n'}
              </span>
            ))
          : log.length
            ? FLASH_COPY.serialNoWifiLines
            : wifiLog === 'on'
              ? FLASH_COPY.serialListening
              : FLASH_COPY.serialEmpty}
      </pre>

      <div className="serial__actions">
        {wifiLog === 'off' ? (
          <button type="button" className="button button-small" onClick={onStart} disabled={!knownUrl}>
            {FLASH_COPY.serialWatchWifi}
          </button>
        ) : (
          <button type="button" className="button button-small" onClick={onStop}>
            {FLASH_COPY.serialStop}
          </button>
        )}
        <LogTools what="screen-log" text={() => shown.map(lineText).join('\n') + '\n'} onClear={onClear} />
      </div>
    </section>
  )
}

const MARK: Record<Check['status'], string> = { ok: '✓', bad: '✗', waiting: '…' }

type ChecksProps = {
  log: LogLine[]
  expected: Expected | null
  knownUrl: string | null
  /** Makes Wi-Fi sends go to the screen at these addresses. */
  onUseScreen: (url: string, localUrl: string | null) => void
}

/** What the screen's log says: "What your screen would show", and the checks. */
export function ChecksPanel({ log, expected, knownUrl, onUseScreen }: ChecksProps) {
  const checks = useMemo(() => checkBoardLog(log, expected), [log, expected])
  const wifi = useMemo(() => screenWifi(log), [log])
  const heardBoard = log.some((line) => line.source === 'board')
  return (
    <section className="serial serial--checks" aria-label={FLASH_COPY.serialChecksHeading}>
      <WifiCard wifi={wifi} heard={heardBoard} knownUrl={knownUrl} onUseScreen={onUseScreen} />
      <div className="serial__checks">
        <h4>{FLASH_COPY.serialChecksHeading}</h4>
        {!heardBoard ? <p className="helper">{FLASH_COPY.serialEmpty}</p> : null}
        <ul>
          {checks.map((check) => (
            <li key={check.id} className={`serial__check serial__check--${check.status}`}>
              <span aria-hidden="true">{MARK[check.status]}</span>
              <span>
                {check.label}
                {check.detail ? <span className="helper"> {check.detail}</span> : null}
              </span>
            </li>
          ))}
        </ul>
        <p className="helper">{FLASH_COPY.serialChecksNote}</p>
      </div>
    </section>
  )
}

/** What the screen would show about its Wi-Fi, for when the screen itself is dark. */
function WifiCard({
  wifi,
  heard,
  knownUrl,
  onUseScreen,
}: {
  wifi: ScreenWifi | null
  heard: boolean
  knownUrl: string | null
  onUseScreen: (url: string, localUrl: string | null) => void
}) {
  return (
    <div className="serial__screen" aria-live="polite">
      <h4>{FLASH_COPY.screenWouldShow}</h4>
      {!wifi ? <p className="helper">{heard ? FLASH_COPY.wifiWaiting : FLASH_COPY.serialEmpty}</p> : null}
      {wifi?.hotspot ? (
        <div className="serial__hotspot">
          <p>
            <strong>{FLASH_COPY.setupMode}</strong>
          </p>
          <p>
            Join the Wi-Fi network <strong className="serial__ssid">{wifi.hotspot.name}</strong> (no password), then use the
            Wi-Fi setup tab (address {wifi.hotspot.url}).
          </p>
          <p className="helper">{FLASH_COPY.setupNoInternet}</p>
        </div>
      ) : null}
      {wifi?.network ? (
        <p>
          {wifi.connected ? 'On Wi-Fi ' : 'Joining '}
          <strong className="serial__ssid">{wifi.network}</strong>
          {wifi.rssi !== null && wifi.connected ? ` · signal ${signalWords(wifi.rssi)} (${wifi.rssi} dBm)` : ''}
          {wifi.connected ? '' : '…'}
        </p>
      ) : null}
      {wifi?.problem && !wifi.connected ? <p className="board-error">{wifi.problem}</p> : null}
      {wifi?.connected && wifi.url ? (
        <>
          <p>
            Address <code>{wifi.url}</code>
            {wifi.localUrl ? (
              <>
                {' '}
                (also <code>{wifi.localUrl}</code>)
              </>
            ) : null}
          </p>
          {knownUrl === wifi.url ? (
            <p className="helper">{FLASH_COPY.screenInUse}</p>
          ) : (
            <button type="button" className="button button-file" onClick={() => onUseScreen(wifi.url!, wifi.localUrl)}>
              {FLASH_COPY.useThisScreen}
            </button>
          )}
        </>
      ) : null}
    </div>
  )
}
