// @vitest-environment happy-dom
import { IDBFactory } from 'fake-indexeddb'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { FLASH_COPY } from './flash/copy.ts'
import { DEVICE_STORAGE_KEY, readKnownDevice } from './flash/deviceStore.ts'
import { readMediaHeader } from './flash/mediaImage.ts'
import { setSetupDriver, type SetupDriver, type SetupStatus } from './flash/setup.ts'
import { nativeDriver, setFlashDriver, type FlashDriver } from './flash/useFlash.ts'
import { WifiError } from './flash/wifi.ts'
import { clearAppLog, formatAppLog } from './native/appLog.ts'

class FakeImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  naturalWidth = 400
  naturalHeight = 600
  #src = ''
  set src(value: string) {
    this.#src = value
    queueMicrotask(() => this.onload?.())
  }
  get src() {
    return this.#src
  }
}

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])
const URLS = ['http://192.168.1.23/', 'http://esper-a1b2c3.local/']
const INFO = { firmware: 'ESPER player', version: '1.4.0', hostname: 'esper-a1b2c3', screen: { width: 170, height: 320 }, capacity: 2293760 }

let root: Root | null = null
let calls: Record<string, unknown[][]>

type Fakes = {
  sendToScreen?: FlashDriver['sendToScreen']
  findScreen?: FlashDriver['findScreen']
  readLog?: FlashDriver['readLog']
}

function record(name: string, ...args: unknown[]) {
  calls[name] = [...(calls[name] ?? []), args]
}

function fakeDriver(fakes: Fakes = {}): FlashDriver {
  return {
    ...nativeDriver,
    prepareDeviceAsset: async (source, screen, budget) => {
      record('prepare', source, screen, budget)
      return { kind: 'jpeg', bytes: JPEG, strength: 'light' }
    },
    readLog:
      fakes.readLog ??
      (async (_device, since) => {
        record('readLog', since)
        return { text: '', start: since, next: since }
      }),
    findScreen:
      fakes.findScreen ??
      (async (url) => {
        record('findScreen', url)
        return { url, localUrl: 'http://esper-49f5c0.local/', info: { ...INFO, hostname: 'esper-49f5c0' } }
      }),
    sendToScreen:
      fakes.sendToScreen ??
      (async (device, image, screen, onProgress) => {
        record('sendToScreen', device, image, screen)
        onProgress?.(0.5)
        return { base: device.url, info: INFO }
      }),
  }
}

beforeEach(() => {
  document.body.innerHTML = ''
  globalThis.indexedDB = new IDBFactory()
  localStorage.clear()
  clearAppLog()
  calls = {}
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('Image', FakeImage)
})

afterEach(() => {
  if (root) {
    act(() => root?.unmount())
    root = null
  }
  setFlashDriver()
  setSetupDriver()
  vi.unstubAllGlobals()
})

async function settle(ms = 40) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

async function mount() {
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root?.render(<App />))
  await settle()
  return container
}

async function upload(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [new File([new Uint8Array(500)], 'cat.png', { type: 'image/png' })],
  })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
  await settle(60)
}

async function click(element: Element | null | undefined) {
  if (!element) throw new Error('missing element')
  await act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
}

async function type(input: Element | null, value: string) {
  if (!(input instanceof HTMLInputElement)) throw new Error('missing input')
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function submit(form: Element | null) {
  if (!form) throw new Error('missing form')
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  await settle()
}

function button(label: string | RegExp) {
  return [...document.querySelectorAll('button')].find((element) =>
    typeof label === 'string' ? element.textContent === label : label.test(element.textContent ?? ''),
  )
}

const wifiButton = () => button(FLASH_COPY.sendWifi)
const flashText = () => document.querySelector('section.flash[aria-label="Put it on your screen"]')?.textContent ?? ''
const knowScreen = (localUrl: string | null = null) =>
  localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify({ url: URLS[0], localUrl, savedAt: 1 }))
const crcLine = (sent: { crc32: number; length: number }) =>
  `I (12021) media: JPEG, ${sent.length} bytes, CRC 0x${sent.crc32.toString(16).padStart(8, '0')} OK`

describe('put it on my screen, over Wi-Fi only', () => {
  it('has no USB anywhere: no USB button, board picker or serial output', async () => {
    setFlashDriver(fakeDriver())
    const container = await mount()
    await upload(container)
    expect([...document.querySelectorAll('button')].some((element) => /USB/.test(element.textContent ?? ''))).toBe(false)
    expect(container.querySelector('input[name="esper-board"]')).toBeNull()
    expect(container.textContent).not.toMatch(/esptool|Improv|serial port/i)
    expect('serial' in navigator ? (navigator as { serial?: unknown }).serial : undefined).toBeUndefined()
  })

  it('waits for something to send and a screen to send to, and never offers the clock', async () => {
    setFlashDriver(fakeDriver())
    const container = await mount()
    expect(wifiButton()?.getAttribute('aria-disabled')).toBe('true')
    expect(flashText()).toContain(FLASH_COPY.nothing)

    const clock = [...container.querySelectorAll('[role="radio"]')].find((row) => row.textContent?.includes('Digital clock'))
    await click(clock)
    await settle()
    expect(flashText()).toContain(FLASH_COPY.clock)
    await click(wifiButton())
    expect(calls.sendToScreen).toBeUndefined()

    await upload(container)
    expect(wifiButton()?.getAttribute('aria-disabled')).toBe('true')
    expect(flashText()).toContain(FLASH_COPY.connectFirst)
  })

  it('sends over Wi-Fi, then marks the upload "On the screen" once the screen takes it', async () => {
    knowScreen(URLS[1])
    setFlashDriver(fakeDriver())
    const container = await mount()
    await upload(container)
    const tile = () => container.querySelector('.upload-tile')?.getAttribute('aria-label')
    expect(tile()).toBe('cat.png, picture, Selected')
    expect(flashText()).toContain(`${FLASH_COPY.sendingTo} ${URLS[0]}`)

    await click(wifiButton())
    await settle()
    const [device, image, screen] = calls.sendToScreen![0]! as [unknown, Uint8Array, unknown]
    expect(device).toMatchObject({ url: URLS[0], localUrl: URLS[1] })
    expect(readMediaHeader(image)).toMatchObject({ kind: 'jpeg', screen: { width: 170, height: 320 }, length: JPEG.length })
    expect(screen).toMatchObject({ width: 170, height: 320 })
    expect(flashText()).toContain(FLASH_COPY.done)
    expect(flashText()).toContain(FLASH_COPY.doneSentWifi)
    expect(tile()).toBe('cat.png, picture, On the screen')
    expect(formatAppLog()).toMatch(/made a JPEG for the screen: 9 bytes .*CRC 0x/)

    // The ✕ clears it.
    await click(document.querySelector(`.flash__status button[aria-label="${FLASH_COPY.dismiss}"]`))
    expect(flashText()).not.toContain(FLASH_COPY.done)
  })

  it('leaves the badge alone and says why when the screen turns the picture down', async () => {
    knowScreen()
    setFlashDriver(
      fakeDriver({
        sendToScreen: async () => {
          throw new WifiError('failed', 'The picture arrived damaged. Try again.')
        },
      }),
    )
    const container = await mount()
    await upload(container)
    await click(wifiButton())
    await settle()
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('The picture arrived damaged. Try again.')
    expect(container.querySelector('.upload-tile')?.getAttribute('aria-label')).toBe('cat.png, picture, Selected')
    expect(formatAppLog()).toMatch(/sending failed: The picture arrived damaged/)
  })

  it('clears "Done" when another item is picked', async () => {
    knowScreen()
    setFlashDriver(fakeDriver())
    const container = await mount()
    await upload(container)
    await click(wifiButton())
    await settle()
    expect(flashText()).toContain(FLASH_COPY.done)
    const photo = [...container.querySelectorAll('[role="radio"]')].find((row) => row.textContent?.includes('Photo frame'))
    await click(photo)
    await settle()
    expect(flashText()).not.toContain(FLASH_COPY.done)
  })

  it('connects to a screen by its Wi-Fi name, checking GET /info first, then sends to it', async () => {
    setFlashDriver(fakeDriver())
    const container = await mount()
    await upload(container)
    await type(container.querySelector('.flash__connect input'), ' ESPER-49F5C0 ')
    await submit(container.querySelector('.flash__connect'))
    expect(calls.findScreen).toEqual([['http://esper-49f5c0.local/']])
    expect(readKnownDevice()).toMatchObject({ url: 'http://esper-49f5c0.local/' })
    expect(container.querySelector('.info-table')?.textContent).toContain('ESPER player 1.4.0')
    // Its log is read from then on.
    expect(calls.readLog?.length).toBeGreaterThan(0)

    await click(wifiButton())
    await settle()
    expect(calls.sendToScreen).toHaveLength(1)

    await click(button(FLASH_COPY.change))
    expect(readKnownDevice()).toBeNull()
    expect(container.querySelector('.flash__connect')).toBeTruthy()
  })

  it("explains when it can't find the screen", async () => {
    setFlashDriver(
      fakeDriver({
        findScreen: async () => {
          throw new WifiError('unreachable', 'connection refused: nothing is listening at that address and port')
        },
      }),
    )
    const container = await mount()
    const connect = async (value: string) => {
      await type(container.querySelector('.flash__connect input'), value)
      await submit(container.querySelector('.flash__connect'))
    }
    await connect('https://example.com/')
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(FLASH_COPY.connectBad)
    await connect('192.168.0.16')
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(FLASH_COPY.connectUnreachable)
    expect(container.querySelector('.flash__connect')?.textContent).toContain('connection refused')
    expect(readKnownDevice()).toBeNull()
  })
})

describe("the screen's log, read over Wi-Fi", () => {
  it('reads it from the start, and checks the picture against what was sent', async () => {
    knowScreen()
    let sent: { crc32: number; length: number } | null = null
    let reported = false
    setFlashDriver(
      fakeDriver({
        sendToScreen: async (device, image) => {
          const header = readMediaHeader(image)!
          sent = { crc32: header.crc32, length: header.length }
          return { base: device.url, info: INFO }
        },
        readLog: async (_device, since) => {
          if (since === 0) {
            const text = 'I (688) esper: ESPER player 1.4.0 on a 170x320 screen\r\n'
            return { text, start: 0, next: text.length }
          }
          if (sent && !reported) {
            reported = true
            const text = [crcLine(sent), 'I (12131) media: drew JPEG 170x320 at (0,0)', ''].join('\r\n')
            return { text, start: since, next: since + text.length }
          }
          return { text: '', start: since, next: since }
        },
      }),
    )
    const container = await mount()
    await settle(1100)
    expect(document.querySelector('.serial__log')?.textContent).toContain('ESPER player 1.4.0')
    expect(document.querySelector('.app-bar')?.textContent).toContain('reading its log')

    await upload(container)
    await click(wifiButton())
    await settle(2200)
    expect(document.querySelector('.serial__log')?.textContent).toContain('media: JPEG')
    const checks = [...document.querySelectorAll('.serial__check')].map((item) => item.textContent).join(' ')
    expect(checks).toContain('Picture matches what this app sent')
    expect(checks).toContain('Picture sent to the screen over SPI')

    await click(button(FLASH_COPY.serialStop))
    expect(button(FLASH_COPY.serialWatchWifi)).toBeTruthy()
  }, 10000)

  it('says when lines were missed or the screen restarted, and keeps trying after misses in a row', async () => {
    knowScreen()
    let reads = 0
    setFlashDriver(
      fakeDriver({
        readLog: async (_device, since) => {
          reads++
          if (reads === 1) return { text: 'I (1) network: on Wi-Fi at http://192.168.0.16/ (also http://esper-49f5c0.local/)\r\n', start: 0, next: 100 }
          if (reads === 2) return { text: 'I (9) setup: hotspot off\r\n', start: since + 500, next: since + 530 }
          if (reads === 3) return { text: 'I (688) esper: ESPER player 1.4.0 on a 170x320 screen\r\n', start: 0, next: 60 }
          throw new WifiError('unreachable', 'no answer within 6 s')
        },
      }),
    )
    await mount()
    await settle(2300)
    const log = () => document.querySelector('.serial__log')?.textContent ?? ''
    expect(log()).toContain('[note] Some lines were missed')
    expect(log()).toContain('[note] The screen started its log again from the beginning')
    await settle(3500)
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(FLASH_COPY.serialWifiFailed)
    expect(log()).toContain('trying every 5 s')
  }, 12000)

  it('shows what the screen would show about its Wi-Fi, and can switch to the address it reports', async () => {
    knowScreen()
    setFlashDriver(
      fakeDriver({
        readLog: async (_device, since) => {
          const text =
            since === 0
              ? [
                  'I (631) esper: ESPER player 1.4.0 on a 170x320 screen',
                  'I (640) setup: no Wi-Fi saved yet',
                  'I (650) setup: hotspot on: join "ESPER-49F5C0" (no password), then open http://192.168.4.1/',
                  'I (9121) wifi:connected with penstamp, aid = 1, channel 11, BW20, bssid = 20:e1:5d:6e:81:08',
                  'I (9121) wifi:security: WPA2-PSK, phy: bgn, rssi: -51, cipher(pairwise:0x3, group:0x3), pmf:0',
                  'I (9671) network: on Wi-Fi at http://192.168.0.16/ (also http://esper-49f5c0.local/)',
                  '',
                ].join('\r\n')
              : ''
          return { text, start: since, next: since + text.length }
        },
      }),
    )
    await mount()
    await settle(100)
    const card = () => document.querySelector('.serial__screen')?.textContent ?? ''
    expect(card()).toContain('ESPER-49F5C0')
    expect(card()).toContain('On Wi-Fi penstamp · signal strong (-51 dBm)')
    expect(card()).toContain('http://192.168.0.16/')

    await click(document.querySelector('input[name="serial-view"][value="wifi"]'))
    const log = document.querySelector('.serial__log')?.textContent ?? ''
    expect(log).toContain('setup: hotspot on')
    expect(log).not.toContain('ESPER player')

    await click(button(FLASH_COPY.useThisScreen))
    expect(readKnownDevice()).toMatchObject({ url: 'http://192.168.0.16/', localUrl: 'http://esper-49f5c0.local/' })
    expect(card()).toContain(FLASH_COPY.screenInUse)
  })
})

describe('Wi-Fi setup from the screen’s hotspot', () => {
  const STATUS: SetupStatus = {
    setup: true,
    hotspot: 'ESPER-49F5C0',
    state: 'idle',
    ssid: '',
    problem: '',
    url: '',
    local: 'http://esper-49f5c0.local/',
  }

  function fakeSetup(states: Array<Partial<SetupStatus>>): SetupDriver {
    let at = 0
    return {
      setupStatus: async (base) => {
        record('status', base)
        const next = calls.join ? states[Math.min(at++, states.length - 1)]! : {}
        return { ...STATUS, ...next }
      },
      scanNetworks: async (base) => {
        record('scan', base)
        return [
          { ssid: 'HomeWiFi', rssi: -48, locked: true },
          { ssid: 'CoffeeShop', rssi: -63, locked: false },
        ]
      },
      sendWifiDetails: async (base, ssid, password) => {
        record('join', base, ssid, password)
      },
    }
  }

  async function chooseAndJoin(container: HTMLElement, password: string) {
    await click(button('Find networks'))
    await settle()
    expect(calls.scan).toEqual([['http://192.168.4.1/']])
    await click(container.querySelector('input[name="setup-network"][value="HomeWiFi"]'))
    await type(container.querySelector('.setup__form input[type="password"]'), password)
    await submit(container.querySelector('.setup__form'))
  }

  it('finds networks, joins one, and sends to the screen at its new address', async () => {
    setFlashDriver(fakeDriver())
    setSetupDriver(
      fakeSetup([{ state: 'joining', ssid: 'HomeWiFi' }, { state: 'joined', ssid: 'HomeWiFi', url: 'http://192.168.0.16/' }]),
    )
    const container = await mount()
    await chooseAndJoin(container, 'esper1234')
    expect(calls.join).toEqual([['http://192.168.4.1/', 'HomeWiFi', 'esper1234']])
    await settle(2300)
    expect(container.querySelector('.setup')?.textContent).toContain('Your screen is on HomeWiFi at http://192.168.0.16/')
    expect(readKnownDevice()).toMatchObject({ url: 'http://192.168.0.16/', localUrl: 'http://esper-49f5c0.local/' })
    expect(formatAppLog()).not.toContain('esper1234')
  }, 8000)

  it('says why joining failed, in plain words', async () => {
    setFlashDriver(fakeDriver())
    setSetupDriver(fakeSetup([{ state: 'failed', ssid: 'HomeWiFi', problem: 'wrong password' }]))
    const container = await mount()
    await chooseAndJoin(container, 'nope')
    await settle(1200)
    expect(container.querySelector('.setup [role="alert"]')?.textContent).toMatch(/The password for HomeWiFi was wrong/)
    expect(readKnownDevice()).toBeNull()
  }, 8000)

  it('can be pointed at the mock screen instead of 192.168.4.1', async () => {
    setFlashDriver(fakeDriver())
    setSetupDriver(fakeSetup([]))
    const container = await mount()
    const address = container.querySelector('.setup input') as HTMLInputElement
    expect(address.value).toBe('192.168.4.1')
    await type(address, '10.0.2.2:8080')
    await click(button('Check set-up mode'))
    expect(calls.status).toEqual([['http://10.0.2.2:8080/']])
    expect(container.querySelector('.setup')?.textContent).toContain('ESPER-49F5C0 is in set-up mode.')
  })
})
