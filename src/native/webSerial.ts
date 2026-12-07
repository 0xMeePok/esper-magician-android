/**
 * `navigator.serial` on Android, from the phone's USB host (UsbSerial.kt, `window.EsperUsb`), so
 * the website's USB code (src/flash/usb.ts and esptool-js) runs in the app unchanged. It has what
 * that code uses: getPorts and requestPort, and a port's open, close, readable, writable,
 * setSignals and getInfo, plus setBaudRate, which esptool-js uses to change speed in place.
 *
 * Errors are the DOMExceptions Chrome throws, since the website's code tells problems apart by
 * them: NotFoundError when no port is picked, InvalidStateError for "already open", NetworkError
 * when the device goes.
 */

type UsbBridge = {
  supported(): string
  list(): string
  request(request: number, vendorIds: string): string
  open(id: string, baudRate: number): string
  write(id: string, call: number, data: string): string
  signals(id: string, call: number, signals: string): string
  baud(id: string, call: number, baudRate: number): string
  close(id: string): string
}

declare global {
  interface Window {
    EsperUsb?: UsbBridge
  }
}

export type UsbDeviceInfo = { id: string; vendorId: number; productId: number; name: string; granted?: boolean }

export type UsbEvent =
  | { type: 'data'; id: string; data: string }
  | { type: 'done'; id: string; call: number; error?: string }
  | { type: 'lost'; id: string; reason: string }
  | { type: 'chosen'; request: number; port: UsbDeviceInfo }
  | { type: 'cancelled'; request: number; reason?: string }

type Answer = { ok: boolean; detail?: string; [key: string]: unknown }

function answer(text: string): Answer {
  try {
    return JSON.parse(text) as Answer
  } catch (error) {
    return { ok: false, detail: String(error) }
  }
}

export function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

export function fromBase64(text: string): Uint8Array {
  const raw = atob(text)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

const lost = (reason = 'The device has been lost.') => new DOMException(reason, 'NetworkError')

class AndroidSerialPort extends EventTarget {
  onconnect: ((this: this, ev: Event) => void) | null = null
  ondisconnect: ((this: this, ev: Event) => void) | null = null
  readonly #usb: UsbBridge
  readonly #device: UsbDeviceInfo
  #open = false
  #gone = false
  #readable: ReadableStream<Uint8Array> | null = null
  #reading: ReadableStreamDefaultController<Uint8Array> | null = null
  #writable: WritableStream<Uint8Array> | null = null
  #calls = 0
  readonly #waiting = new Map<number, { resolve: () => void; reject: (error: Error) => void }>()

  constructor(usb: UsbBridge, device: UsbDeviceInfo) {
    super()
    this.#usb = usb
    this.#device = device
  }

  get id(): string {
    return this.#device.id
  }

  get connected(): boolean {
    return !this.#gone
  }

  /** As in Chrome: a new stream once the last one was cancelled, and null while closed. */
  get readable(): ReadableStream<Uint8Array> | null {
    if (!this.#open) return null
    if (!this.#readable) {
      const stream: ReadableStream<Uint8Array> = new ReadableStream<Uint8Array>({
        start: (controller) => {
          this.#reading = controller
        },
        cancel: () => {
          if (this.#readable === stream) {
            this.#readable = null
            this.#reading = null
          }
        },
      })
      this.#readable = stream
    }
    return this.#readable
  }

  get writable(): WritableStream<Uint8Array> | null {
    return this.#open ? this.#writable : null
  }

  getInfo(): SerialPortInfo {
    return { usbVendorId: this.#device.vendorId, usbProductId: this.#device.productId }
  }

  async open(options: SerialOptions): Promise<void> {
    if (this.#open) throw new DOMException('The port is already open.', 'InvalidStateError')
    const result = answer(this.#usb.open(this.#device.id, options.baudRate))
    if (!result.ok) {
      const detail = result.detail ?? "Couldn't open the USB device."
      throw new DOMException(detail, /already open/i.test(detail) ? 'InvalidStateError' : 'NetworkError')
    }
    this.#open = true
    this.#gone = false
    this.#writable = new WritableStream<Uint8Array>({
      write: (chunk) => this.#call((call) => this.#usb.write(this.#device.id, call, toBase64(chunk))),
    })
  }

  async setSignals(signals: SerialOutputSignals): Promise<void> {
    if (!this.#open) throw new DOMException('The port is closed.', 'InvalidStateError')
    const wanted = { dtr: signals.dataTerminalReady, rts: signals.requestToSend, brk: signals.break }
    await this.#call((call) => this.#usb.signals(this.#device.id, call, JSON.stringify(wanted)))
  }

  async setBaudRate(baudRate: number): Promise<void> {
    if (!this.#open) throw new DOMException('The port is closed.', 'InvalidStateError')
    await this.#call((call) => this.#usb.baud(this.#device.id, call, baudRate))
  }

  async getSignals(): Promise<SerialInputSignals> {
    throw new DOMException("This app doesn't read the input lines.", 'NotSupportedError')
  }

  async close(): Promise<void> {
    if (!this.#open) throw new DOMException('The port is already closed.', 'InvalidStateError')
    this.#usb.close(this.#device.id)
    this.#end(null)
  }

  async forget(): Promise<void> {
    if (this.#open) await this.close()
  }

  /** Something from UsbSerial.kt about this port. */
  handle(event: UsbEvent) {
    if (event.type === 'data') {
      if (!this.#open) return
      // Read on access, as in Chrome, so what comes before anyone reads isn't lost.
      void this.readable
      this.#reading?.enqueue(fromBase64(event.data))
    } else if (event.type === 'done') {
      const waiter = this.#waiting.get(event.call)
      this.#waiting.delete(event.call)
      if (event.error) waiter?.reject(/timed? ?out|timeout/i.test(event.error) ? new DOMException(event.error, 'TimeoutError') : lost(event.error))
      else waiter?.resolve()
    } else if (event.type === 'lost') {
      this.#gone = true
      this.#end(lost(event.reason))
      this.dispatchEvent(new Event('disconnect'))
    }
  }

  /** Starts a native call and waits for its "done" event. */
  #call(start: (call: number) => string): Promise<void> {
    const call = ++this.#calls
    return new Promise<void>((resolve, reject) => {
      this.#waiting.set(call, { resolve, reject })
      const result = answer(start(call))
      if (!result.ok) {
        this.#waiting.delete(call)
        reject(lost(result.detail))
      }
    })
  }

  /** Closed here or gone: ends the streams (with `error` when it went) and anything waiting. */
  #end(error: Error | null) {
    if (!this.#open) return
    this.#open = false
    try {
      if (error) this.#reading?.error(error)
      else this.#reading?.close()
    } catch {
      // Already cancelled.
    }
    this.#readable = null
    this.#reading = null
    this.#writable = null
    for (const waiter of this.#waiting.values()) waiter.reject(error ?? new DOMException('The port is closed.', 'InvalidStateError'))
    this.#waiting.clear()
  }
}

class AndroidSerial extends EventTarget {
  onconnect: ((this: this, ev: Event) => void) | null = null
  ondisconnect: ((this: this, ev: Event) => void) | null = null
  readonly #usb: UsbBridge
  /** One object per device, as in Chrome, so code can tell ports apart by identity. */
  readonly #ports = new Map<string, AndroidSerialPort>()
  #requests = 0
  readonly #asked = new Map<number, { resolve: (port: SerialPort) => void; reject: (error: Error) => void }>()

  constructor(usb: UsbBridge) {
    super()
    this.#usb = usb
  }

  #port(device: UsbDeviceInfo): SerialPort {
    let port = this.#ports.get(device.id)
    if (!port) {
      port = new AndroidSerialPort(this.#usb, device)
      this.#ports.set(device.id, port)
    }
    return port as unknown as SerialPort
  }

  /** The devices plugged in that this app may already use. */
  async getPorts(): Promise<SerialPort[]> {
    const result = answer(this.#usb.list())
    if (!result.ok) return []
    return (result.devices as UsbDeviceInfo[]).filter((device) => device.granted).map((device) => this.#port(device))
  }

  /** Android's own questions in place of Chrome's port list; NotFoundError when none is picked. */
  requestPort(options?: SerialPortRequestOptions): Promise<SerialPort> {
    const vendorIds = (options?.filters ?? [])
      .map((filter) => filter.usbVendorId)
      .filter((id): id is number => typeof id === 'number')
    const request = ++this.#requests
    return new Promise<SerialPort>((resolve, reject) => {
      this.#asked.set(request, { resolve, reject })
      const result = answer(this.#usb.request(request, JSON.stringify(vendorIds)))
      if (!result.ok || result.found === 0) {
        this.#asked.delete(request)
        reject(new DOMException(result.ok ? 'No port selected by the user.' : (result.detail ?? 'No USB device.'), 'NotFoundError'))
      }
    })
  }

  handle(event: UsbEvent) {
    if (event.type === 'chosen' || event.type === 'cancelled') {
      const asked = this.#asked.get(event.request)
      this.#asked.delete(event.request)
      if (event.type === 'chosen') asked?.resolve(this.#port(event.port))
      else asked?.reject(new DOMException('No port selected by the user.', 'NotFoundError'))
      return
    }
    const port = this.#ports.get(event.id)
    port?.handle(event)
    // Unplugged: the next time it's plugged in, Android names it anew.
    if (event.type === 'lost') this.#ports.delete(event.id)
  }
}

/**
 * Gives the page `navigator.serial` from the phone's USB, where there is a bridge, the phone can
 * be a USB host, and nothing provides it already. True when it did.
 */
export function installWebSerial(usb: UsbBridge | undefined = typeof window !== 'undefined' ? window.EsperUsb : undefined): boolean {
  if (!usb || typeof navigator === 'undefined' || 'serial' in navigator) return false
  const supported = answer(usb.supported())
  if (!supported.ok || !supported.usb) return false
  const serial = new AndroidSerial(usb)
  window.addEventListener('esper-usb', (event) => serial.handle((event as CustomEvent<UsbEvent>).detail))
  Object.defineProperty(navigator, 'serial', { value: serial, configurable: true })
  return true
}
