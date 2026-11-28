import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import AppLogPanel from './components/AppLogPanel.tsx'
import BoardScreen from './components/BoardScreen.tsx'
import CompressionPanel from './components/CompressionPanel.tsx'
import CropControl from './components/CropControl.tsx'
import CropEditor from './components/CropEditor.tsx'
import DiscoveryPanel from './components/DiscoveryPanel.tsx'
import ExamplesSection from './components/ExamplesSection.tsx'
import FlashPanel, { ScreenConnect } from './components/FlashPanel.tsx'
import MyUploadsSection from './components/MyUploadsSection.tsx'
import SerialPanel, { ChecksPanel } from './components/SerialPanel.tsx'
import SetupPanel from './components/SetupPanel.tsx'
import TryYourOwnSection from './components/TryYourOwnSection.tsx'
import { SCREEN, SCREEN_ID } from './screens.ts'
import { useCompression } from './compress/useCompression.ts'
import { exampleById } from './examples.ts'
import { FLASH_COPY } from './flash/copy.ts'
import type { FlashSource } from './flash/deviceAsset.ts'
import { readKnownDevice } from './flash/deviceStore.ts'
import { infoCardPicture } from './flash/infoCard.ts'
import { assetIdentity, itemStatus } from './flash/onScreen.ts'
import { useSetup } from './flash/setup.ts'
import { busy as flashBusy, useFlash } from './flash/useFlash.ts'
import { mediaBudget } from './flashLayout.ts'
import { callAndroid, ON_ANDROID, onAndroidEvent } from './native/android.ts'
import { addAppLog } from './native/appLog.ts'
import { runAutotest, type Live } from './native/autotest.ts'
import { useDiscovery } from './native/discovery.ts'
import { platformInfo, type PlatformInfo } from './native/tauri.ts'
import { useScreenContent } from './useScreenContent.ts'

type Tab = 'screen' | 'setup' | 'picture'
type Dock = 'screen-log' | 'checks' | 'app-log'

const TABS: Array<[Tab, string]> = [
  ['screen', 'Screen'],
  ['setup', 'Wi-Fi setup'],
  ['picture', 'Picture'],
]

const DOCKS: Array<[Dock, string]> = [
  ['screen-log', 'Screen log'],
  ['checks', 'Checks'],
  ['app-log', 'App log'],
]

const OS_NAME: Record<string, string> = { macos: 'macOS', android: 'Android', browser: 'browser (dev)' }

export default function App() {
  const screenId = SCREEN_ID
  const screen = SCREEN
  const content = useScreenContent()
  const [editing, setEditing] = useState(false)
  const [tab, setTab] = useState<Tab>(() => (readKnownDevice() ? 'picture' : 'screen'))
  const [dock, setDock] = useState<Dock>('screen-log')
  const [platform, setPlatform] = useState<PlatformInfo | null>(null)
  const cropButtonRef = useRef<HTMLButtonElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const returnFocus = useRef(false)
  const current = content.current
  const compression = useCompression(current, screenId, content.chooseCompression)
  const showOriginal = compression.state.visible && compression.state.showingOriginal
  const editorOpen = editing && current !== null
  const asset = content.assetFor(screenId)
  const selectedExample = asset?.kind === 'example' ? exampleById(asset.id) : undefined
  const flashBlocked = !asset ? FLASH_COPY.nothing : selectedExample?.kind === 'clock' ? FLASH_COPY.clock : null
  const selected = assetIdentity(asset, content.selectedId)
  const flash = useFlash({
    screen,
    budget: mediaBudget(screenId),
    source: flashSource,
    identity: () => assetIdentity(content.assetFor(screenId), content.selectedId),
  })
  const setup = useSetup((url, localUrl) => flash.useScreen(url, localUrl))
  const discovery = useDiscovery(true)
  // The opt-in smoke test (src/native/autotest.ts) reads the latest of these as it goes.
  const live = useRef<Live>(null)
  live.current = { flash, content, setup, discovery }
  useEffect(() => {
    void runAutotest(live)
  }, [])

  // A new pick clears the last send's "Done" or error: it was about something else.
  const selectionKey = selected ? `${selected.item}|${selected.version}` : (current?.url ?? asset?.kind ?? 'none')
  const { dismiss: dismissFlash } = flash
  useEffect(() => {
    dismissFlash()
  }, [selectionKey, dismissFlash])

  // Say what this is, and on Android hold a multicast lock (mDNS) and log Wi-Fi changes.
  useEffect(() => {
    void platformInfo().then((info) => {
      setPlatform(info)
      addAppLog('app', `ESPER Magician ${info.appVersion} on ${OS_NAME[info.os] ?? info.os} ${info.arch}${info.logDir ? `; native log file in ${info.logDir}` : ''}`)
    })
    if (!ON_ANDROID) return
    const stop = onAndroidEvent((event) => addAppLog('wifi', event.text, event.level ?? 'info'))
    const lock = callAndroid((bridge) => bridge.multicastLock(true))
    if (lock) addAppLog('wifi', lock.ok ? `multicast lock held (for mDNS): ${lock.detail ?? ''}` : `no multicast lock: ${lock.detail}`, lock.ok ? 'info' : 'warn')
    const state = callAndroid((bridge) => bridge.status())
    if (state) {
      // What happened before the page was ready (Wi-Fi up, binding) comes with the status.
      const recent = Array.isArray(state.recent) ? (state.recent as string[]) : []
      for (const line of recent) addAppLog('wifi', line, 'info', false)
      const { recent: _recent, ...rest } = state
      addAppLog('wifi', `network now: ${JSON.stringify(rest)}`)
    }
    return stop
  }, [])

  /** What a send puts on the screen, worked out at the moment it is clicked. */
  async function flashSource(): Promise<FlashSource> {
    const now = content.assetFor(screenId)
    if (!now) throw new Error(FLASH_COPY.nothing)
    if (now.kind === 'upload') {
      return now.compressed
        ? { kind: 'ready', blob: now.blob, type: now.type }
        : { kind: 'convert', blob: now.blob, animated: now.animated, crop: now.crop }
    }
    const example = exampleById(now.id)
    if (!example || example.kind === 'clock') throw new Error(FLASH_COPY.clock)
    if (example.kind === 'card') {
      return { kind: 'convert', blob: await infoCardPicture(screen), animated: false, crop: null }
    }
    if (!('src' in example)) throw new Error(FLASH_COPY.clock)
    // The example ships inside the app; this reads the app's own file, not the network.
    const response = await fetch(example.src)
    if (!response.ok) throw new Error("The example couldn't be loaded.")
    return { kind: 'convert', blob: await response.blob(), animated: example.kind === 'animation', crop: null }
  }

  useEffect(() => {
    if (editorOpen || !returnFocus.current) return
    returnFocus.current = false
    cropButtonRef.current?.focus()
  }, [editorOpen])

  function closeEditor() {
    returnFocus.current = true
    setEditing(false)
  }

  function openPicker() {
    fileInputRef.current?.click()
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target
    if (!(input instanceof HTMLInputElement)) return
    const file = input.files?.[0]
    input.value = ''
    if (file) void content.openFile(file)
  }

  const knownUrl = flash.device?.url ?? null
  const reading = flash.wifiLog === 'on' ? 'reading its log' : flash.wifiLog === 'failed' ? 'not answering' : 'log off'

  return (
    <>
      <div className="app" inert={editorOpen}>
        <header className="app-bar">
          <h1>ESPER Magician</h1>
          <span className="app-bar__meta">
            {platform ? `${platform.appVersion} · ${OS_NAME[platform.os] ?? platform.os}` : ''} · Wi-Fi only
          </span>
          <span className={`app-bar__screen app-bar__screen--${knownUrl ? flash.wifiLog : 'none'}`}>
            {knownUrl ? (
              <>
                Screen <code>{knownUrl}</code> · {reading}
              </>
            ) : (
              'No screen yet'
            )}
          </span>
        </header>

        <nav className="tabs" role="tablist" aria-label="Sections">
          {TABS.map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={tab === value} className="tabs__tab" onClick={() => setTab(value)}>
              {label}
            </button>
          ))}
        </nav>

        <main className="app-main">
          <div role="tabpanel" hidden={tab !== 'screen'} className="tab-panel">
            <DiscoveryPanel
              status={discovery.status}
              problem={discovery.problem}
              screens={discovery.screens}
              ignored={discovery.ignored}
              knownUrl={knownUrl}
              onSearch={() => void discovery.start()}
              onStop={() => void discovery.stop()}
              onUse={(url, localUrl, info) => flash.useScreen(url, localUrl, info)}
            />
            <ScreenConnect
              device={flash.device}
              info={flash.info}
              connect={flash.connect}
              disabled={flashBusy(flash.state)}
              onConnect={flash.connectScreen}
              onCheck={flash.checkScreen}
              onForget={flash.forgetScreen}
            />
          </div>

          <div role="tabpanel" hidden={tab !== 'setup'} className="tab-panel">
            <SetupPanel
              setup={setup}
              onCheckScreen={() => {
                flash.checkScreen()
                setTab('screen')
              }}
            />
          </div>

          <div role="tabpanel" hidden={tab !== 'picture'} className="tab-panel picture">
            <FlashPanel
              state={flash.state}
              blocked={flashBlocked}
              screenUrl={knownUrl}
              onStartWifi={flash.startWifi}
              onDismiss={flash.dismiss}
            />
            <div className="picture__columns">
              <div className="preview-column">
                <BoardScreen
                  screen={screen}
                  state={content.viewportFor(screenId, showOriginal)}
                  libraryHasItems={content.libraryHasItems}
                  cropControl={
                    <CropControl
                      enabled={content.canCrop}
                      cropped={Boolean(current?.crops[screenId])}
                      announcement={content.cropMessage.text}
                      announcementNonce={content.cropMessage.nonce}
                      buttonRef={cropButtonRef}
                      onOpen={() => setEditing(true)}
                    />
                  }
                />
                <CompressionPanel state={compression.state} onSelect={compression.select} onToggleOriginal={compression.toggleOriginal} />
              </div>
              <div className="controls">
                <ExamplesSection
                  selectedId={content.selectedExampleId}
                  statusFor={(id) => itemStatus(`example:${id}`, selected, flash.onScreen)}
                  onSelect={content.selectExample}
                />
                <TryYourOwnSection onBrowse={openPicker} />
                <MyUploadsSection
                  phase={content.phase}
                  tiles={content.tiles}
                  selectedId={content.selectedId}
                  statusFor={(id) => itemStatus(`upload:${id}`, selected, flash.onScreen)}
                  saveError={content.saveError}
                  announcement={content.announcement}
                  announcementNonce={content.announcementNonce}
                  onOpenPicker={openPicker}
                  onSelect={content.selectUpload}
                  onDelete={content.removeUpload}
                />
                <input
                  ref={fileInputRef}
                  className="visually-hidden"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={onFileChange}
                />
              </div>
            </div>
          </div>
        </main>

        <aside className="dock" aria-label="Logs">
          <nav className="tabs tabs--dock" role="tablist" aria-label="Logs">
            {DOCKS.map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={dock === value} className="tabs__tab" onClick={() => setDock(value)}>
                {label}
              </button>
            ))}
          </nav>
          <div role="tabpanel" hidden={dock !== 'screen-log'} className="dock__panel">
            <SerialPanel
              log={flash.log}
              knownUrl={knownUrl}
              wifiLog={flash.wifiLog}
              lastHeard={flash.lastHeard}
              onStart={flash.startWifiLog}
              onStop={flash.stopWifiLog}
              onClear={flash.clearLog}
            />
          </div>
          <div role="tabpanel" hidden={dock !== 'checks'} className="dock__panel">
            <ChecksPanel log={flash.log} expected={flash.expected} knownUrl={knownUrl} onUseScreen={(url, localUrl) => flash.useScreen(url, localUrl)} />
          </div>
          <div role="tabpanel" hidden={dock !== 'app-log'} className="dock__panel">
            <AppLogPanel />
          </div>
        </aside>
      </div>
      {editorOpen && current ? (
        <CropEditor
          key={`${current.url}:${screenId}`}
          screen={screen}
          media={{
            url: current.url,
            name: current.name,
            animated: current.animated,
            source: current.source,
          }}
          saved={current.crops[screenId] ?? null}
          onCancel={closeEditor}
          onApply={(crop) => {
            content.applyCrop(screenId, crop)
            closeEditor()
          }}
        />
      ) : null}
    </>
  )
}
