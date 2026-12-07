import { useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import Footer from '../Footer.tsx'
import { Brand } from '../Header.tsx'
import ThemeToggle from '../ThemeToggle.tsx'
import { FLASH_COPY } from '../../flash/copy.ts'
import { connectScreenWifi, useScreenWifi, type ScreenWifi } from '../../flash/screenWifi.ts'
import { setupQrModules } from '../../flash/setupQr.ts'
import { useFlash } from '../../flash/useFlash.ts'
import { mediaBudget } from '../../flashLayout.ts'
import { addAppLog } from '../../native/appLog.ts'
import { openWifiSettings } from '../../native/files.ts'
import {
  CAN_FIND_HOTSPOTS,
  canJoinHotspotInApp,
  findHotspots,
  joinHotspot,
  onScanPermission,
  signalWords,
  type HotspotScan,
} from '../../native/hotspot.ts'
import { ON_ANDROID, ON_IOS } from '../../native/platform.ts'
import { closeOnboarding, markOnboarded, onboardingAgain, ONBOARDING_PROGRESS_KEY } from '../../onboarding.ts'
import { navigate } from '../../route.ts'
import { SCREEN, SCREEN_ID } from '../../screens.ts'
import './onboarding.css'

/**
 * Set-up, before anything else in the app, and again from the plug at the top of every page. It
 * does one thing: gets this phone onto a screen's own Wi-Fi and connected to it. A screen (player
 * 1.24.0 and newer) always runs its own Wi-Fi, ESPER-XXXXXX, with a 12-digit password, and a new
 * one shows both on its join card with a QR code that joins it. The phone joins it (the Android
 * app finds it in the phone's Wi-Fi scan and joins it itself, with the password), then the app asks
 * the screen GET /info at 192.168.4.1 (src/flash/screenWifi.ts). A screen never joins another
 * network here: putting screens on one network together is on the Boards page.
 */

type Step = 'welcome' | 'power' | 'join' | 'done' | 'usb'
type Progress = { step: Step }

const NUMBERED: readonly { step: Step; label: string }[] = [
  { step: 'power', label: 'power' },
  { step: 'join', label: 'its wi-fi' },
]

const NOTHING = async (): Promise<never> => {
  throw new Error('Nothing to send during set-up.')
}

const WIFI_SETTINGS = ON_IOS ? 'Settings → Wi-Fi' : 'your phone’s Wi-Fi settings'

/** What a new screen shows, as a stand-in until the phone knows its real name and password. */
const EXAMPLE = { name: 'ESPER-A1B2C3', password: '482177305512' }

function readProgress(): Progress {
  try {
    const raw = localStorage.getItem(ONBOARDING_PROGRESS_KEY)
    const value = raw ? (JSON.parse(raw) as { step?: string }) : null
    // Coming back mid-way: joining starts again. (Older versions had steps for the home Wi-Fi,
    // which set-up no longer does: those go back to joining the screen's own.)
    if (value?.step === 'join' || value?.step === 'hotspot' || value?.step === 'network') return { step: 'join' }
    if (value?.step === 'power' || value?.step === 'usb') return { step: value.step }
  } catch {
    // Nothing kept: start at the beginning.
  }
  return { step: 'welcome' }
}

function saveProgress(progress: Progress) {
  try {
    if (progress.step === 'welcome' || progress.step === 'done') localStorage.removeItem(ONBOARDING_PROGRESS_KEY)
    else localStorage.setItem(ONBOARDING_PROGRESS_KEY, JSON.stringify(progress))
  } catch {
    // Storage off: a restart begins again.
  }
}

export default function OnboardingPage() {
  const [progress, setProgressState] = useState<Progress>(readProgress)
  const [found, setFound] = useState<ScreenWifi | null>(null)
  // Opened again from the top bar's plug, after set-up was done: it can be left unfinished.
  const [again] = useState(onboardingAgain)
  const flash = useFlash({ screen: SCREEN, budget: mediaBudget(SCREEN_ID), source: NOTHING, identity: () => null })
  const setProgress = useCallback((next: Progress) => {
    saveProgress(next)
    setProgressState(next)
    window.scrollTo?.(0, 0)
  }, [])

  const step = progress.step
  return (
    <div className="page onboarding">
      <header className="site-header">
        <div className="site-bar">
          <Brand />
          <div className="onboarding__bar-end">
            <span className="onboarding__meta">set-up</span>
            {again ? (
              <button type="button" className="onboarding__leave" onClick={closeOnboarding}>
                back to the app
              </button>
            ) : null}
          </div>
        </div>
      </header>
      <ThemeToggle />
      <main className="onboarding__main">
        {step === 'welcome' ? (
          <Welcome usb={flash.usbAvailable} onNew={() => setProgress({ step: 'power' })} onUsb={() => setProgress({ step: 'usb' })} />
        ) : (
          <>
            <Steps step={step} />
            {step === 'power' ? (
              <Card title="Plug your screen in" onBack={() => setProgress({ step: 'welcome' })}>
                <Power onNext={() => setProgress({ step: 'join' })} />
              </Card>
            ) : null}
            {step === 'join' ? (
              <Card title="Join your screen’s Wi-Fi" onBack={() => setProgress({ step: 'power' })}>
                <JoinStep
                  onConnected={(screen) => {
                    setFound(screen)
                    setProgress({ step: 'done' })
                  }}
                />
              </Card>
            ) : null}
            {step === 'usb' ? (
              <Card title="Send to it over USB" onBack={() => setProgress({ step: 'welcome' })}>
                <UsbStep
                  onStart={() => {
                    markOnboarded(null)
                    addAppLog('wifi', 'set-up: going on with USB')
                    navigate('pictures')
                  }}
                />
              </Card>
            ) : null}
            {step === 'done' ? (
              <Card title="Your screen is ready">
                <Done
                  found={found}
                  onStart={() => {
                    markOnboarded(found?.address ?? null)
                    addAppLog('wifi', `set-up done: ${found ? `${found.info.own} at ${found.address}` : 'no screen'}`)
                    navigate('home')
                  }}
                />
              </Card>
            ) : null}
          </>
        )}
      </main>
      <Footer />
    </div>
  )
}

function Welcome({
  usb,
  onNew,
  onUsb,
}: {
  /** This phone can send over USB (Android with a USB host). */
  usb: boolean
  onNew: () => void
  onUsb: () => void
}) {
  return (
    <section className="onboarding__hero" aria-labelledby="onboarding-heading">
      <div className="onboarding__lead">
        <span className="onboarding__hello">hello!</span>
        <h1 id="onboarding-heading">let’s get your screen talking to your phone</h1>
        <p className="onboarding__serif">one minute, one QR code :3</p>
      </div>
      <JoinCard label="a new screen" />
      <div className="onboarding__tail">
        <p>
          Your screen has its own little Wi-Fi. Your phone joins it, by scanning the QR code on the screen, and sends to it there.
          Then you can pick what goes on it.
        </p>
        <div className="onboarding__actions">
          <button type="button" className="button" onClick={onNew}>
            Set up my screen
          </button>
          {usb ? (
            <button type="button" className="button button-file" onClick={onUsb}>
              It’s plugged into this phone
            </button>
          ) : null}
        </div>
      </div>
    </section>
  )
}

/**
 * A new screen's join card, laid out as the player draws it on its 170 by 320 screen
 * (wifi_update_draw_join and wu_join_lines in the website's firmware/main): its own Wi-Fi's name
 * and password, the QR code that joins it, and "SCAN TO JOIN", over the colour test card.
 */
function JoinCard({ label, name = EXAMPLE.name, password = EXAMPLE.password }: { label: string; name?: string; password?: string }) {
  const modules = useMemo(() => setupQrModules(name, password), [name, password])
  const top = 16
  const module = 4
  const side = module * (modules.length + 8)
  const qrTop = top + 90
  const x0 = Math.floor((170 - side) / 2)
  const runs: { x: number; y: number; length: number }[] = []
  modules.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      let length = 0
      while (x + length < row.length && row[x + length]) length++
      if (length) runs.push({ x, y, length })
      x += length || 1
    }
  })
  const line = (y: number, colour: string, text: string) => (
    <text x="85" y={y + 13} textAnchor="middle" className="onboarding__setup-text" fill={colour}>
      {text}
    </text>
  )
  return (
    <figure className="onboarding__screen">
      <div className="onboarding__bezel" aria-hidden="true">
        <div className="onboarding__bars" />
        <svg className="onboarding__setup-card onboarding__setup-card--over" viewBox="0 0 170 320" shapeRendering="crispEdges">
          <rect x="0" y="8" width="170" height={top - 8 + 90 + side + 30} fill="#000000" />
          {line(top, '#a0a0a0', 'JOIN WI-FI')}
          {line(top + 20, '#ffffff', name)}
          {line(top + 46, '#a0a0a0', 'PASSWORD')}
          {line(top + 66, '#ffa500', password)}
          <rect x={x0} y={qrTop} width={side} height={side} fill="#ffffff" />
          {runs.map((run) => (
            <rect
              key={`${run.x},${run.y}`}
              x={x0 + (run.x + 4) * module}
              y={qrTop + (run.y + 4) * module}
              width={run.length * module}
              height={module}
              fill="#000000"
            />
          ))}
          {line(qrTop + side + 8, '#a0a0a0', 'SCAN TO JOIN')}
        </svg>
      </div>
      <figcaption>
        <span>{label}</span>
        <span>{name}</span>
      </figcaption>
    </figure>
  )
}

/** A screen plugged in: the colour test card (firmware test_card.c). */
function TestCard({ label, name }: { label: string; name?: string }) {
  return (
    <figure className="onboarding__screen">
      <div className="onboarding__bezel" aria-hidden="true">
        <div className="onboarding__bars" />
      </div>
      <figcaption>
        <span>{label}</span>
        <span>{name ?? 'ESPER-XXXXXX'}</span>
      </figcaption>
    </figure>
  )
}

function Steps({ step }: { step: Step }) {
  const at = NUMBERED.findIndex((item) => item.step === step)
  const done = step === 'done'
  if (step === 'usb') return <p className="onboarding__steps-alt">set-up · a screen plugged into this phone</p>
  return (
    <ol className="onboarding__steps" aria-label="Set-up steps">
      {NUMBERED.map((item, i) => (
        <li key={item.step} data-state={done || i < at ? 'done' : i === at ? 'now' : 'later'} aria-current={i === at ? 'step' : undefined}>
          <span className="onboarding__step-number">{i + 1}</span>
          <span className="onboarding__step-label">{item.label}</span>
        </li>
      ))}
    </ol>
  )
}

function Card({ title, onBack, children }: { title: string; onBack?: () => void; children: ReactNode }) {
  return (
    <section className="panel onboarding__card" aria-label={title}>
      <div className="onboarding__card-head">
        <h2>{title}</h2>
        {onBack ? (
          <button type="button" className="link-button onboarding__back" onClick={onBack}>
            back
          </button>
        ) : null}
      </div>
      {children}
    </section>
  )
}

function Power({ onNext }: { onNext: () => void }) {
  return (
    <div className="onboarding__power">
      <JoinCard label="what it shows" />
      <div className="onboarding__copy">
        <p>Plug it into USB power: a phone charger or a computer.</p>
        <p>
          It opens its own Wi-Fi, called <strong>ESPER-</strong> and six letters and numbers, and shows its name, its{' '}
          <strong>password</strong> and a <strong>QR code</strong> that joins it.
        </p>
        <p className="helper">
          The QR code goes once something is sent to it; the name and password are on the card in the box too. A screen with a
          player from before 1.24.0 has no Wi-Fi of its own: plug it into this phone and send over USB once.
        </p>
        <div className="onboarding__actions">
          <button type="button" className="button" onClick={onNext}>
            It’s showing a QR code
          </button>
        </div>
      </div>
    </div>
  )
}

const SCAN_EVERY_MS = 3000
/** After this long with no screen found, say what to try. */
const TIPS_AFTER_MS = 15000

/**
 * Gets this phone onto the screen's own Wi-Fi, then connects to the screen there (GET /info at
 * 192.168.4.1). On Android 10 and newer the app joins it itself, with the password typed here;
 * anywhere, the phone's camera can join it from the QR code.
 */
function JoinStep({ onConnected }: { onConnected: (screen: ScreenWifi) => void }) {
  const [scan, setScan] = useState<HotspotScan | null>(null)
  const [paused, setPaused] = useState(false)
  const [since] = useState(() => Date.now())
  const [now, setNow] = useState(() => Date.now())
  const [picked, setPicked] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)
  const [joinProblem, setJoinProblem] = useState<string | null>(null)
  const inApp = CAN_FIND_HOTSPOTS && canJoinHotspotInApp()
  const [manual, setManual] = useState(!inApp)
  const { connecting, error } = useScreenWifi()

  // Look every few seconds while on this step, except while waiting on a permission answer.
  useEffect(() => {
    if (!CAN_FIND_HOTSPOTS || paused || joining) return
    const look = () => {
      const result = findHotspots()
      setScan(result)
      setNow(Date.now())
      if (!result.ok && result.problem === 'permission') setPaused(true)
    }
    look()
    const timer = setInterval(look, SCAN_EVERY_MS)
    return () => clearInterval(timer)
  }, [paused, joining])

  useEffect(() => onScanPermission(() => setPaused(false)), [])

  async function connect() {
    const screen = await connectScreenWifi()
    if (screen) onConnected(screen)
  }

  async function join(ssid: string, password: string) {
    setJoinProblem(null)
    setJoining(true)
    const outcome = await joinHotspot(ssid, password)
    setJoining(false)
    if (!outcome.joined) {
      setJoinProblem(outcome.why)
      return
    }
    await connect()
  }

  const hotspots = scan?.ok ? scan.hotspots : []
  const waited = now - since
  return (
    <div className="onboarding__hotspot">
      {inApp ? (
        <>
          <p>Pick your screen below and type the password it shows. Android asks if the app can join it: say yes.</p>
          {scan && !scan.ok ? <ScanProblem scan={scan} onAllow={() => setPaused(false)} /> : null}
          {scan?.ok || !scan ? (
            <div className="onboarding__looking" aria-live="polite">
              {hotspots.length ? null : (
                <p className="onboarding__radar">
                  <span className="onboarding__pulse" aria-hidden="true" /> Looking for ESPER-… Wi-Fi
                  {scan?.ok ? ` (${scan.networks} Wi-Fi network${scan.networks === 1 ? '' : 's'} around)` : ''}
                </p>
              )}
              {hotspots.length ? (
                <ul className="onboarding__list">
                  {hotspots.map((spot) => (
                    <li key={spot.ssid} className="onboarding__item">
                      <div>
                        <strong>{spot.ssid}</strong>
                        <span className="onboarding__signal">
                          <SignalBars rssi={spot.rssi} /> {signalWords(spot.rssi)} ({spot.rssi} dBm)
                        </span>
                      </div>
                      <button
                        type="button"
                        className="button button-small"
                        disabled={joining || connecting}
                        onClick={() => setPicked(picked === spot.ssid ? null : spot.ssid)}
                      >
                        {picked === spot.ssid ? 'Picked' : 'Pick'}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {picked ? <PasswordForm ssid={picked} working={joining || connecting} onJoin={(password) => void join(picked, password)} /> : null}
          {joinProblem ? (
            <p className="board-error" role="alert">
              Couldn’t join it: {joinProblem} Check the password, or join it with the QR code below.
            </p>
          ) : null}
          {!hotspots.length && waited > TIPS_AFTER_MS ? <NotShowing /> : null}
        </>
      ) : null}

      {manual ? (
        <ol className="onboarding__manual">
          <li>
            Point your phone’s camera at the QR code on the screen and tap to join <strong>ESPER-…</strong>. Or open {WIFI_SETTINGS},
            pick it and type the password the screen shows.{' '}
            <button type="button" className="link-button" onClick={() => void openWifiSettings()}>
              {ON_IOS ? 'Open Settings' : 'Open Wi-Fi settings'}
            </button>
          </li>
          <li>
            It has no internet; that’s expected.
            {ON_ANDROID ? ' If Android asks whether to stay connected, choose to stay.' : ''}
          </li>
          <li>Come back here and tap the button below.</li>
        </ol>
      ) : (
        <p className="helper">
          Or join it with your camera and the QR code:{' '}
          <button type="button" className="link-button" onClick={() => setManual(true)}>
            show how
          </button>
        </p>
      )}

      <div className="onboarding__actions">
        <button type="button" className={manual ? 'button' : 'button button-file'} onClick={() => void connect()} disabled={connecting || joining}>
          {connecting ? 'Finding your screen…' : 'I’m on its Wi-Fi'}
        </button>
      </div>
      {error && !connecting ? (
        <p className="board-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** The screen's password, as it shows it under its name: 12 digits. */
function PasswordForm({ ssid, working, onJoin }: { ssid: string; working: boolean; onJoin: (password: string) => void }) {
  const [password, setPassword] = useState('')
  const id = useId()
  const ok = password.length >= 8 && password.length <= 63

  function submit(event: FormEvent) {
    event.preventDefault()
    if (ok && !working) onJoin(password)
  }

  return (
    <form className="onboarding__network setup" onSubmit={submit}>
      <label htmlFor={id}>Password for {ssid}</label>
      <input
        id={id}
        value={password}
        onChange={(event) => setPassword(event.target.value.trim())}
        inputMode="numeric"
        maxLength={63}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <p className="helper">It’s on the screen under its name, and on the card in the box. The app doesn’t keep it.</p>
      <div className="onboarding__actions">
        <button type="submit" className="button" disabled={!ok || working}>
          {working ? `Joining ${ssid}…` : `Join ${ssid}`}
        </button>
      </div>
    </form>
  )
}

function ScanProblem({ scan, onAllow }: { scan: Extract<HotspotScan, { ok: false }>; onAllow: () => void }) {
  if (scan.problem === 'permission') {
    return (
      <div className="onboarding__note">
        <p>
          To look for your screen’s Wi-Fi, the app needs {ON_ANDROID ? 'the “Nearby devices” permission (or location, on Android 12 and older)' : 'permission'}. It
          isn’t used for anything else.
        </p>
        <button type="button" className="button button-small" onClick={onAllow}>
          Allow
        </button>
        <p className="helper">Said no twice? Android stops asking: allow it in Settings → Apps → Kybernetics → Permissions.</p>
      </div>
    )
  }
  if (scan.problem === 'wifi-off') {
    return (
      <div className="onboarding__note">
        <p>Wi-Fi is off on this phone. Turn it on to find your screen.</p>
        <button type="button" className="button button-small" onClick={() => void openWifiSettings()}>
          Open Wi-Fi settings
        </button>
      </div>
    )
  }
  if (scan.problem === 'location-off') {
    return (
      <p className="onboarding__note">
        This version of Android only lists Wi-Fi networks while Location is on. Turn it on in quick settings for a moment, or join the
        screen’s Wi-Fi with the QR code.
      </p>
    )
  }
  return <p className="onboarding__note">Couldn’t look for Wi-Fi networks: {scan.detail}</p>
}

function NotShowing() {
  return (
    <div className="onboarding__note">
      <p>
        <strong>Not showing up?</strong>
      </p>
      <ul>
        <li>Check the screen is on and shows its Wi-Fi’s name and password.</li>
        <li>Bring the phone right next to it. The screen’s antenna is tiny.</li>
        <li>Unplug the screen and plug it back in, then wait ten seconds.</li>
      </ul>
    </div>
  )
}

/** Four pixel bars, filled by signal: like the dock's icons. */
function SignalBars({ rssi }: { rssi: number }) {
  const bars = rssi >= -60 ? 4 : rssi >= -72 ? 3 : rssi >= -82 ? 2 : 1
  return (
    <svg className="onboarding__bars-icon" width="16" height="12" viewBox="0 0 16 12" shapeRendering="crispEdges" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={i * 4} y={9 - i * 3} width="3" height={3 + i * 3} fill={i < bars ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1" />
      ))}
    </svg>
  )
}

/**
 * A screen plugged into this phone: everything goes over USB from the pages, as on the website.
 * The first USB send installs the player, which runs its own Wi-Fi; after that the app shows its
 * name and password, and next time the phone can join it and send over Wi-Fi.
 */
function UsbStep({ onStart }: { onStart: () => void }) {
  return (
    <div className="onboarding__usb">
      <TestCard label="plugged in" name="USB" />
      <p>
        Plug your screen into this phone with a USB cable. Most phones need a USB-C cable to the board, or an OTG adapter for
        a USB-A one.
      </p>
      <p>
        Then pick something to show and choose <strong>{FLASH_COPY.sendUsb}</strong>. The first time, Android asks whether the
        app may use the screen. A new screen gets its player that way; then the app shows its own Wi-Fi’s name and password, so
        next time you can send over its Wi-Fi.
      </p>
      <div className="onboarding__actions">
        <button type="button" className="button" onClick={onStart}>
          Start using Kybernetics
        </button>
      </div>
    </div>
  )
}

function Done({ found, onStart }: { found: ScreenWifi | null; onStart: () => void }) {
  const name = found?.info.own ?? 'your screen'
  return (
    <div className="onboarding__done">
      <p className="onboarding__serif">all set :3</p>
      {found ? (
        <dl className="info-table">
          <dt>name</dt>
          <dd>{found.info.own}</dd>
          <dt>address</dt>
          <dd>{found.address}</dd>
          <dt>player</dt>
          <dd>
            {found.info.firmware ?? '?'} {found.info.version ?? ''}
          </dd>
          <dt>board</dt>
          <dd>{found.info.board || '?'}</dd>
        </dl>
      ) : null}
      <p>
        Everything you send now goes to {name} over its own Wi-Fi. Keep this phone on it while you use the screen; to run several
        screens together, see the Boards page.
      </p>
      <div className="onboarding__actions">
        <button type="button" className="button" onClick={onStart}>
          Start using Kybernetics
        </button>
      </div>
    </div>
  )
}
