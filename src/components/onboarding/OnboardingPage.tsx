import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import DiscoveryPanel from '../DiscoveryPanel.tsx'
import Footer from '../Footer.tsx'
import { Brand } from '../Header.tsx'
import ThemeToggle from '../ThemeToggle.tsx'
import { problemWords, useSetup } from '../../flash/setup.ts'
import { FLASH_COPY } from '../../flash/copy.ts'
import { setupQrModules } from '../../flash/setupQr.ts'
import { busy as flashBusy, flashDriver, useFlash } from '../../flash/useFlash.ts'
import { screenAddress, WifiError, type ScreenInfo } from '../../flash/wifi.ts'
import { mediaBudget } from '../../flashLayout.ts'
import { addAppLog } from '../../native/appLog.ts'
import { useDiscovery } from '../../native/discovery.ts'
import { openWifiSettings } from '../../native/files.ts'
import {
  CAN_FIND_HOTSPOTS,
  canJoinHotspotInApp,
  findHotspots,
  joinHotspot,
  leaveHotspot,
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
 * Set-up, before anything else in the app: from a screen fresh out of the box to it answering on
 * the home Wi-Fi. Each step is the real thing: the phone's own Wi-Fi scan for the screen's
 * ESPER-XXXXXX hotspot, the screen's GET /status and GET /scan, POST /wifi with the home Wi-Fi's
 * details, then GET /info at the address the screen reports. A screen that is already on the
 * Wi-Fi can be found instead (Bonjour, or its name or address), and one plugged into the phone
 * can skip to sending over USB, which installs the player and asks for the Wi-Fi after.
 */

type Step = 'welcome' | 'power' | 'hotspot' | 'network' | 'back' | 'done' | 'existing' | 'usb'
type Progress = { step: Step; hotspot?: string; ssid?: string; url?: string; localUrl?: string | null }

const NUMBERED: readonly { step: Step; label: string }[] = [
  { step: 'power', label: 'power' },
  { step: 'hotspot', label: 'its wi-fi' },
  { step: 'network', label: 'your wi-fi' },
  { step: 'back', label: 'find it' },
]

const NOTHING = async (): Promise<never> => {
  throw new Error('Nothing to send during set-up.')
}

const WIFI_SETTINGS = ON_IOS ? 'Settings → Wi-Fi' : 'your phone’s Wi-Fi settings'

function readProgress(): Progress {
  try {
    const raw = localStorage.getItem(ONBOARDING_PROGRESS_KEY)
    const value = raw ? (JSON.parse(raw) as Progress) : null
    // Coming back mid-way: the steps that wait on the screen start again from where it can be asked.
    if (value?.step === 'back' && value.url) return value
    if (value?.step === 'network' || value?.step === 'hotspot') return { step: 'hotspot' }
    if (value?.step === 'power' || value?.step === 'existing' || value?.step === 'usb') return { step: value.step }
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
  const [found, setFound] = useState<{ url: string; info: ScreenInfo } | null>(null)
  // Opened again from the top bar's plug, after set-up was done: it can be left unfinished.
  const [again] = useState(onboardingAgain)
  const flash = useFlash({ screen: SCREEN, budget: mediaBudget(SCREEN_ID), source: NOTHING, identity: () => null })
  const setup = useSetup(() => {
    // Handled below, once /status says it joined.
  })
  const setProgress = useCallback((next: Progress) => {
    saveProgress(next)
    setProgressState(next)
    window.scrollTo?.(0, 0)
  }, [])

  // The screen answered on its hotspot: on to picking the home Wi-Fi, with its list of networks.
  const { status, findNetworks } = setup
  useEffect(() => {
    if (progress.step === 'hotspot' && status?.setup) {
      addAppLog('wifi', `${status.hotspot} answered on its hotspot`)
      setProgress({ step: 'network', hotspot: status.hotspot })
      void findNetworks()
    }
  }, [progress.step, status, findNetworks, setProgress])

  // The screen joined: on to finding it on the home Wi-Fi.
  const { join } = setup
  useEffect(() => {
    if (progress.step === 'network' && join.phase === 'joined') {
      setProgress({ step: 'back', hotspot: progress.hotspot, ssid: join.ssid, url: join.url, localUrl: join.localUrl })
    }
  }, [progress.step, progress.hotspot, join, setProgress])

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
          <Welcome
            usb={flash.usbAvailable}
            onNew={() => setProgress({ step: 'power' })}
            onExisting={() => setProgress({ step: 'existing' })}
            onUsb={() => setProgress({ step: 'usb' })}
          />
        ) : (
          <>
            <Steps step={step} />
            {step === 'power' ? (
              <Card title="Plug your screen in" onBack={() => setProgress({ step: 'welcome' })}>
                <Power onNext={() => setProgress({ step: 'hotspot' })} />
              </Card>
            ) : null}
            {step === 'hotspot' ? (
              <Card title="Join your screen’s Wi-Fi" onBack={() => setProgress({ step: 'power' })}>
                <HotspotStep setup={setup} />
              </Card>
            ) : null}
            {step === 'network' ? (
              <Card title="Put it on your Wi-Fi" onBack={() => setProgress({ step: 'hotspot' })}>
                <NetworkStep setup={setup} hotspot={progress.hotspot ?? status?.hotspot ?? 'your screen'} />
              </Card>
            ) : null}
            {step === 'back' && progress.url ? (
              <Card title="Find it on your Wi-Fi">
                <BackStep
                  ssid={progress.ssid ?? 'your Wi-Fi'}
                  url={progress.url}
                  localUrl={progress.localUrl ?? null}
                  onFound={(url, localUrl, info) => {
                    flash.useScreen(url, localUrl)
                    setFound({ url, info })
                    setProgress({ step: 'done' })
                  }}
                  onTypeIt={() => setProgress({ step: 'existing' })}
                />
              </Card>
            ) : null}
            {step === 'existing' ? (
              <Card title="Find your screen on your Wi-Fi" onBack={() => setProgress({ step: 'welcome' })}>
                <ExistingStep
                  flash={flash}
                  onUse={(url, info) => {
                    setFound({ url, info })
                    setProgress({ step: 'done' })
                  }}
                />
              </Card>
            ) : null}
            {step === 'usb' ? (
              <Card title="Send to it over USB" onBack={() => setProgress({ step: 'welcome' })}>
                <UsbStep
                  onStart={() => {
                    markOnboarded(flash.device?.url ?? null)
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
                    markOnboarded(found?.url ?? flash.device?.url ?? null)
                    addAppLog('wifi', `set-up done: ${found?.url ?? 'no screen'}`)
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
  onExisting,
  onUsb,
}: {
  /** This phone can send over USB (Android with a USB host). */
  usb: boolean
  onNew: () => void
  onExisting: () => void
  onUsb: () => void
}) {
  return (
    <section className="onboarding__hero" aria-labelledby="onboarding-heading">
      <div className="onboarding__lead">
        <span className="onboarding__hello">hello!</span>
        <h1 id="onboarding-heading">let’s get your screen talking to your phone</h1>
        <p className="onboarding__serif">two minutes, one Wi-Fi password :3</p>
      </div>
      <SetupScreen label="a new screen" />
      <div className="onboarding__tail">
        <p>
          Your screen gets everything over Wi-Fi. First it joins your home Wi-Fi: the app hands it the details over its own
          little hotspot. Then you can pick what goes on it.
        </p>
        <div className="onboarding__actions">
          <button type="button" className="button" onClick={onNew}>
            Set up my screen
          </button>
          <button type="button" className="button button-file" onClick={onExisting}>
            It’s already on my Wi-Fi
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
 * A screen with no Wi-Fi saved: a QR code that joins its hotspot, laid out as the player draws it
 * on its 170 by 320 screen (setup_card.c in firmware/patches/setup-qr-code.patch).
 */
function SetupScreen({ label, name }: { label: string; name?: string }) {
  const ssid = name ?? 'ESPER-XXXXXX'
  const modules = useMemo(() => setupQrModules(ssid), [ssid])
  // As on the screen: four pixels a module, four light modules round the code, centred.
  const size = modules.length
  const module = 4
  const side = module * (size + 8)
  const top = Math.floor((320 - (14 + 12 + side + 12 + 14 + 6 + 7)) / 2)
  const x0 = Math.floor((170 - side) / 2)
  const codeTop = top + 14 + 12
  const runs: { x: number; y: number; length: number }[] = []
  modules.forEach((row, y) => {
    for (let x = 0; x < size; ) {
      let length = 0
      while (x + length < size && row[x + length]) length++
      if (length) runs.push({ x, y, length })
      x += length || 1
    }
  })
  return (
    <figure className="onboarding__screen">
      <div className="onboarding__bezel" aria-hidden="true">
        <svg className="onboarding__setup-card" viewBox="0 0 170 320" shapeRendering="crispEdges">
          <rect width="170" height="320" fill="#000000" />
          <text x="85" y={16 + 12} textAnchor="middle" className="onboarding__setup-text">
            For SetUp
          </text>
          <rect x="12" y={16 + 14 + 8} width="146" height="1" fill="#a0a0a0" />
          <text x="85" y={top + 12} textAnchor="middle" className="onboarding__setup-text">
            SCAN TO JOIN
          </text>
          <rect x={x0} y={codeTop} width={side} height={side} fill="#ffffff" />
          {runs.map((run) => (
            <rect
              key={`${run.x},${run.y}`}
              x={x0 + (run.x + 4) * module}
              y={codeTop + (run.y + 4) * module}
              width={run.length * module}
              height={module}
              fill="#000000"
            />
          ))}
          <text x="85" y={codeTop + side + 12 + 12} textAnchor="middle" className="onboarding__setup-text">
            {ssid}
          </text>
          <text x="85" y={codeTop + side + 12 + 14 + 6 + 7} textAnchor="middle" className="onboarding__setup-note">
            NO PASSWORD
          </text>
        </svg>
      </div>
      <figcaption>
        <span>{label}</span>
        <span>{ssid}</span>
      </figcaption>
    </figure>
  )
}

/** A screen with nothing sent to it and no hotspot on shows colour bars: its test card (firmware test_card.c). */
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
  if (step === 'existing') return <p className="onboarding__steps-alt">set-up · a screen already on your Wi-Fi</p>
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
      <SetupScreen label="what it shows" />
      <div className="onboarding__copy">
        <p>Plug it into USB power: a phone charger or a computer.</p>
        <p>
          A screen with no Wi-Fi saved opens its own Wi-Fi, called <strong>ESPER-</strong> and six letters and numbers, with no
          password, and shows a <strong>QR code</strong> that joins it.
        </p>
        <p className="helper">
          Set up before? It joins that Wi-Fi instead, and opens its own again only once it can’t reach it, after about half a minute.
          A screen with an older player shows colour bars in place of the QR code.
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

type Setup = ReturnType<typeof useSetup>

const SCAN_EVERY_MS = 3000
/** After this long with no hotspot found, say what to try. */
const TIPS_AFTER_MS = 15000

/** Finds the screen's hotspot and gets this phone onto it, then asks the screen GET /status. */
function HotspotStep({ setup }: { setup: Setup }) {
  const [scan, setScan] = useState<HotspotScan | null>(null)
  const [paused, setPaused] = useState(false)
  const [since] = useState(() => Date.now())
  const [now, setNow] = useState(() => Date.now())
  const [joining, setJoining] = useState<string | null>(null)
  const [joinProblem, setJoinProblem] = useState<string | null>(null)
  const [manual, setManual] = useState(!CAN_FIND_HOTSPOTS)
  const inApp = CAN_FIND_HOTSPOTS && canJoinHotspotInApp()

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

  async function join(ssid: string) {
    setJoinProblem(null)
    if (!inApp) {
      setManual(true)
      void openWifiSettings()
      return
    }
    setJoining(ssid)
    const outcome = await joinHotspot(ssid)
    setJoining(null)
    if (!outcome.joined) {
      setJoinProblem(outcome.why)
      return
    }
    await setup.check()
  }

  const hotspots = scan?.ok ? scan.hotspots : []
  const waited = now - since
  return (
    <div className="onboarding__hotspot">
      {CAN_FIND_HOTSPOTS ? (
        <>
          <p>
            {inApp
              ? 'Pick your screen below. Android asks if the app can join it: say yes.'
              : 'Your phone is looking for the screen’s Wi-Fi. Join it in Wi-Fi settings, then come back.'}
          </p>
          {scan && !scan.ok ? <ScanProblem scan={scan} onAllow={() => setPaused(false)} /> : null}
          {scan?.ok || !scan ? (
            <div className="onboarding__looking" aria-live="polite">
              {hotspots.length ? null : (
                <p className="onboarding__radar">
                  <span className="onboarding__pulse" aria-hidden="true" /> Looking for ESPER-… hotspots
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
                      <button type="button" className="button button-small" disabled={joining !== null} onClick={() => void join(spot.ssid)}>
                        {joining === spot.ssid ? 'Joining…' : inApp ? 'Join' : 'Open Wi-Fi settings'}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {joinProblem ? (
            <p className="board-error" role="alert">
              Couldn’t join it: {joinProblem} Try again, or join it yourself below.
            </p>
          ) : null}
          {!hotspots.length && waited > TIPS_AFTER_MS ? <NotShowing /> : null}
        </>
      ) : null}

      {manual || !CAN_FIND_HOTSPOTS ? (
        <ol className="onboarding__manual">
          <li>
            Point your phone’s camera at the QR code on the screen and tap to join <strong>ESPER-…</strong>. Or open {WIFI_SETTINGS} and
            join it there (no password).{' '}
            <button type="button" className="link-button" onClick={() => void openWifiSettings()}>
              {ON_IOS ? 'Open Settings' : 'Open Wi-Fi settings'}
            </button>
          </li>
          <li>
            It has no internet; that’s expected.
            {ON_ANDROID ? ' If Android asks whether to stay connected, choose to stay.' : ''}
          </li>
          <li>Come back here.</li>
        </ol>
      ) : (
        <p className="helper">
          Or join it yourself:{' '}
          <button type="button" className="link-button" onClick={() => setManual(true)}>
            show how
          </button>
        </p>
      )}

      <div className="onboarding__actions">
        <button type="button" className={manual ? 'button' : 'button button-file'} onClick={() => void setup.check()} disabled={setup.checking}>
          {setup.checking ? 'Asking the screen…' : 'I’m on its Wi-Fi'}
        </button>
      </div>
      {setup.statusError ? (
        <p className="board-error" role="alert">
          The screen didn’t answer at 192.168.4.1 ({setup.statusError}). Is this phone on its ESPER Wi-Fi?
        </p>
      ) : null}
      {setup.status && !setup.status.setup ? (
        <p className="board-error" role="alert">
          {setup.status.hotspot} isn’t in set-up mode{setup.status.url ? `: it’s already on Wi-Fi at ${setup.status.url}` : ''}.
        </p>
      ) : null}
    </div>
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
        screen’s Wi-Fi yourself.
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
        <li>Check the screen shows a QR code. If it shows something else, it has Wi-Fi saved: wait half a minute, or set it up fresh.</li>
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

const OTHER = '\u0000other'

/** The screen's own list of networks (GET /scan), and the details sent with POST /wifi. */
function NetworkStep({ setup, hotspot }: { setup: Setup; hotspot: string }) {
  const [network, setNetwork] = useState('')
  const [other, setOther] = useState('')
  const [password, setPassword] = useState('')
  const [reveal, setReveal] = useState(false)
  const passwordId = useId()
  const { scan, join } = setup
  const networks = scan.phase === 'done' ? scan.networks : []
  const ssid = network === OTHER || (scan.phase === 'done' && !networks.length) ? other.trim() : network
  const working = join.phase === 'sending' || join.phase === 'joining'

  function submit(event: FormEvent) {
    event.preventDefault()
    if (ssid && !working) void setup.joinNetwork(ssid, password)
  }

  return (
    <form className="onboarding__network setup" onSubmit={submit}>
      <p>
        <strong>{hotspot}</strong> is listening. Pick your home Wi-Fi: the screen needs a <strong>2.4 GHz</strong> network.
      </p>
      {scan.phase === 'scanning' || scan.phase === 'idle' ? (
        <p className="onboarding__radar" aria-live="polite">
          <span className="onboarding__pulse" aria-hidden="true" /> Your screen is looking for Wi-Fi networks…
        </p>
      ) : null}
      {scan.phase === 'error' ? (
        <p className="board-error" role="alert">
          Couldn’t get its list of networks: {scan.message}
        </p>
      ) : null}
      {scan.phase === 'done' ? (
        networks.length ? (
          <fieldset className="setup__networks onboarding__networks" disabled={working}>
            <legend>Wi-Fi your screen can see</legend>
            {networks.map((net) => (
              <label key={net.ssid} className="setup__network">
                <input type="radio" name="onboarding-network" value={net.ssid} checked={network === net.ssid} onChange={() => setNetwork(net.ssid)} />
                <span className="onboarding__network-name">
                  {net.ssid} {net.locked ? '' : '(open)'}
                </span>
                <span className="onboarding__signal">
                  <SignalBars rssi={net.rssi} />
                </span>
              </label>
            ))}
            <label className="setup__network">
              <input type="radio" name="onboarding-network" value={OTHER} checked={network === OTHER} onChange={() => setNetwork(OTHER)} />
              <span>Another network…</span>
            </label>
          </fieldset>
        ) : (
          <p className="helper">Your screen didn’t find any networks. Type the name instead.</p>
        )
      ) : null}
      <div className="onboarding__actions">
        <button type="button" className="link-button" onClick={() => void setup.findNetworks()} disabled={scan.phase === 'scanning' || working}>
          look again
        </button>
      </div>
      {network === OTHER || (scan.phase === 'done' && !networks.length) ? (
        <label>
          Network name
          <input value={other} onChange={(event) => setOther(event.target.value)} maxLength={32} autoCapitalize="none" autoCorrect="off" />
        </label>
      ) : null}
      {ssid ? (
        <>
          <label htmlFor={passwordId}>Password for {ssid}</label>
          <input
            id={passwordId}
            type={reveal ? 'text' : 'password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            maxLength={64}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
          />
          <label className="setup__reveal">
            <input type="checkbox" checked={reveal} onChange={(event) => setReveal(event.target.checked)} /> Show password
          </label>
          <p className="helper">It goes straight to your screen, which keeps it. The app doesn’t save it.</p>
          <div className="onboarding__actions">
            <button type="submit" className="button" disabled={working}>
              {working ? `Joining ${ssid}…` : `Join ${ssid}`}
            </button>
          </div>
        </>
      ) : null}
      {join.phase === 'joining' ? (
        <p aria-live="polite" className="helper">
          {join.waiting
            ? 'Waiting for the screen: it moves to your Wi-Fi’s channel while it joins. If this doesn’t change, rejoin its ESPER Wi-Fi.'
            : `Your screen is joining ${join.ssid}…`}
        </p>
      ) : null}
      {join.phase === 'failed' ? (
        <div aria-live="assertive">
          <p className="board-error" role="alert">
            {problemWords(join.problem, join.ssid)}
          </p>
          <p className="helper">Its hotspot is still on: fix it and join again.</p>
        </div>
      ) : null}
      {join.phase === 'error' ? (
        <p className="board-error" role="alert">
          {join.message}
        </p>
      ) : null}
    </form>
  )
}

const FIND_EVERY_MS = 2500
const FIND_FOR_MS = 90000

/** Back on the home Wi-Fi: lets go of the hotspot and asks the screen GET /info at its new address. */
function BackStep({
  ssid,
  url,
  localUrl,
  onFound,
  onTypeIt,
}: {
  ssid: string
  url: string
  localUrl: string | null
  onFound: (url: string, localUrl: string | null, info: ScreenInfo) => void
  onTypeIt: () => void
}) {
  const [tries, setTries] = useState(0)
  const [lastProblem, setLastProblem] = useState<string | null>(null)
  const [gaveUp, setGaveUp] = useState(false)
  const [round, setRound] = useState(0)
  const inApp = CAN_FIND_HOTSPOTS && canJoinHotspotInApp()
  const found = useRef(onFound)
  useEffect(() => {
    found.current = onFound
  })

  useEffect(() => {
    // The app joined the hotspot itself: letting go of it puts the phone back on its own Wi-Fi.
    if (inApp) leaveHotspot()
  }, [inApp])

  useEffect(() => {
    let stopped = false
    const started = Date.now()
    const attempt = async () => {
      for (const address of [url, localUrl].filter((value): value is string => Boolean(value))) {
        try {
          const screen = await flashDriver().findScreen(address, SCREEN, 4000)
          if (stopped) return
          addAppLog('wifi', `found the screen on ${ssid} at ${address}: ${screen.info?.firmware ?? '?'} ${screen.info?.version ?? '?'}`)
          found.current(url, screen.localUrl ?? localUrl, screen.info ?? {})
          return
        } catch (error) {
          if (stopped) return
          setLastProblem(error instanceof Error ? error.message : String(error))
        }
      }
      setTries((n) => n + 1)
      if (Date.now() - started > FIND_FOR_MS) setGaveUp(true)
      else setTimeout(() => void (stopped ? null : attempt()), FIND_EVERY_MS)
    }
    void attempt()
    return () => {
      stopped = true
    }
  }, [url, localUrl, ssid, round])

  return (
    <div className="onboarding__back-step">
      <p>
        Your screen is on <strong>{ssid}</strong> at <code>{url}</code>. Its own Wi-Fi switches off by itself in a minute and a half.
      </p>
      {inApp ? (
        <p>This phone is going back to its usual Wi-Fi by itself.</p>
      ) : (
        <p>
          Now put this phone back on <strong>{ssid}</strong>.{' '}
          <button type="button" className="link-button" onClick={() => void openWifiSettings()}>
            {ON_IOS ? 'Open Settings' : 'Open Wi-Fi settings'}
          </button>
        </p>
      )}
      {gaveUp ? (
        <div className="onboarding__note" role="alert">
          <p>
            <strong>Can’t reach it yet.</strong> {lastProblem ? `(${lastProblem})` : ''}
          </p>
          <ul>
            <li>Is this phone on {ssid}, and not its guest network?</li>
            <li>Some routers keep Wi-Fi devices apart (“AP isolation”): it needs to be off.</li>
          </ul>
          <div className="onboarding__actions">
            <button
              type="button"
              className="button button-small"
              onClick={() => {
                setGaveUp(false)
                setRound((n) => n + 1)
              }}
            >
              Try again
            </button>
            <button type="button" className="button button-file button-small" onClick={onTypeIt}>
              Find it another way
            </button>
          </div>
        </div>
      ) : (
        <p className="onboarding__radar" aria-live="polite">
          <span className="onboarding__pulse" aria-hidden="true" /> Looking for it on {ssid}
          {tries ? ` (try ${tries + 1})` : ''}…
        </p>
      )}
    </div>
  )
}

/** A screen already on the Wi-Fi: Bonjour, or its name or address, checked with GET /info. */
function ExistingStep({ flash, onUse }: { flash: ReturnType<typeof useFlash>; onUse: (url: string, info: ScreenInfo) => void }) {
  const discovery = useDiscovery(true)
  const [found, setFound] = useState<{ url: string; info: ScreenInfo } | null>(null)
  const [input, setInput] = useState('')
  const [checking, setChecking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const inputId = useId()
  const helperId = useId()
  const working = flashBusy(flash.state) || checking

  function choose(url: string, localUrl: string | null, info: ScreenInfo = {}) {
    flash.useScreen(url, localUrl)
    setFound({ url, info })
    setProblem(null)
  }

  async function check(event: FormEvent) {
    event.preventDefault()
    const url = screenAddress(input)
    if (!url) {
      setProblem(FLASH_COPY.connectBad)
      return
    }
    setChecking(true)
    setProblem(null)
    try {
      const screen = await flashDriver().findScreen(url, SCREEN)
      choose(screen.url, screen.localUrl, screen.info ?? {})
    } catch (error) {
      setProblem(error instanceof WifiError && error.problem === 'other-screen' ? FLASH_COPY.connectOther : FLASH_COPY.connectUnreachable)
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="onboarding__existing">
      <p>Your phone needs to be on the same Wi-Fi as the screen.</p>
      <DiscoveryPanel
        status={discovery.status}
        problem={discovery.problem}
        screens={discovery.screens}
        ignored={discovery.ignored}
        knownUrl={found?.url ?? null}
        onSearch={() => void discovery.start()}
        onStop={() => void discovery.stop()}
        onUse={choose}
      />
      <form className="flash__connect" onSubmit={(event) => void check(event)}>
        <label htmlFor={inputId}>{FLASH_COPY.connectHeading}</label>
        <p id={helperId} className="helper">
          Or enter its name or address, like ESPER-49F5C0 or 192.168.0.16.
        </p>
        <div className="flash__connect-row">
          <input
            id={inputId}
            aria-describedby={helperId}
            aria-label={FLASH_COPY.connectLabel}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={FLASH_COPY.connectPlaceholder}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={working}
          />
          <button type="submit" className="button button-file" disabled={working || !input.trim()}>
            {FLASH_COPY.connect}
          </button>
        </div>
        {checking ? <p aria-live="polite">{FLASH_COPY.connecting}</p> : null}
        {problem ? (
          <p className="board-error" role="alert">
            {problem}
          </p>
        ) : null}
      </form>
      {found ? (
        <>
          <p className="flash__screen">
            {FLASH_COPY.sendingTo} <code>{found.url}</code>
          </p>
          <div className="onboarding__actions">
            <button type="button" className="button" onClick={() => onUse(found.url, found.info)}>
              Use this screen
            </button>
          </div>
        </>
      ) : null}
    </div>
  )
}

/**
 * A screen plugged into this phone: everything goes over USB from the pages, as on the website.
 * The first USB send installs the player (the kind the screen runs; one with Wi-Fi on for a new
 * board) and then asks for the Wi-Fi, so later sends can go over Wi-Fi.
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
        app may use the screen. A new screen gets its player that way, and after that it asks for your Wi-Fi, so next time you
        can send over Wi-Fi.
      </p>
      <div className="onboarding__actions">
        <button type="button" className="button" onClick={onStart}>
          Start using Kybernetics
        </button>
      </div>
    </div>
  )
}

function Done({ found, onStart }: { found: { url: string; info: ScreenInfo } | null; onStart: () => void }) {
  const name = found?.info.hostname ?? 'your screen'
  return (
    <div className="onboarding__done">
      <p className="onboarding__serif">all set :3</p>
      {found ? (
        <dl className="info-table">
          <dt>name</dt>
          <dd>{name}</dd>
          <dt>address</dt>
          <dd>{found.url}</dd>
          <dt>player</dt>
          <dd>
            {found.info.firmware ?? '?'} {found.info.version ?? ''}
          </dd>
          <dt>screen</dt>
          <dd>
            {found.info.screen?.width ?? '?'} × {found.info.screen?.height ?? '?'}
          </dd>
        </dl>
      ) : null}
      <p>Everything you send now goes to {name} over your Wi-Fi.</p>
      <div className="onboarding__actions">
        <button type="button" className="button" onClick={onStart}>
          Start using Kybernetics
        </button>
      </div>
    </div>
  )
}
