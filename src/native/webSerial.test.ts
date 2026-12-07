// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readPlayerKind } from '../flash/playerKind.ts'
import { ImprovLink, USB_FILTERS, choosePort } from '../flash/usb.ts'
import { fromBase64, installWebSerial, toBase64, type UsbDeviceInfo, type UsbEvent } from './webSerial.ts'

/**
 * The page's side of USB on Android, with UsbSerial.kt played by a stand-in that answers as it
 * does and sends its events the same way. The website's own USB code (usb.ts) runs on top.
 */

const C3: UsbDeviceInfo = { id: '/dev/bus/usb/001/002', vendorId: 0x303a, productId: 0x1001, name: 'USB JTAG/serial debug unit (303a:1001)', granted: false }
const ok = JSON.stringify({ ok: true })
const send = (detail: UsbEvent) => window.dispatchEvent(new CustomEvent('esper-usb', { detail }))
const later = (detail: UsbEvent) => setTimeout(() => send(detail), 1)
const settle = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))

function fakeUsb(devices: UsbDeviceInfo[] = [{ ...C3 }], usb = true) {
  const calls: unknown[][] = []
  const bridge = {
    supported: () => JSON.stringify({ ok: true, usb }),
    list: () => JSON.stringify({ ok: true, devices }),
    request: (request: number, vendorIds: string) => {
      calls.push(['request', request, JSON.parse(vendorIds)])
      return JSON.stringify({ ok: true, found: devices.length })
    },
    open: (id: string, baudRate: number) => {
      calls.push(['open', id, baudRate])
      return ok
    },
    write: (id: string, call: number, data: string) => {
      calls.push(['write', new TextDecoder().decode(fromBase64(data))])
      later({ type: 'done', id, call })
      return ok
    },
    signals: (id: string, call: number, signals: string) => {
      calls.push(['signals', JSON.parse(signals)])
      later({ type: 'done', id, call })
      return ok
    },
    baud: (id: string, call: number, baudRate: number) => {
      calls.push(['baud', baudRate])
      later({ type: 'done', id, call })
      return ok
    },
    close: (id: string) => {
      calls.push(['close', id])
      return ok
    },
  }
  return { bridge, calls, devices }
}

/** The screen's chosen port, as the website's choosePort gets it. */
async function chosen(usb: ReturnType<typeof fakeUsb>): Promise<SerialPort> {
  const asked = choosePort()
  await settle(1)
  const [, request] = usb.calls.find((call) => call[0] === 'request')!
  send({ type: 'chosen', request: request as number, port: { ...usb.devices[0]!, granted: true } })
  const port = await asked
  expect(port).not.toBeNull()
  return port!
}

afterEach(() => {
  delete (navigator as { serial?: unknown }).serial
})

describe('navigator.serial from the phone’s USB', () => {
  it('is only there with the bridge, on a phone that can be a USB host', () => {
    expect(installWebSerial(undefined)).toBe(false)
    expect(installWebSerial(fakeUsb([], false).bridge)).toBe(false)
    expect('serial' in navigator).toBe(false)
    expect(installWebSerial(fakeUsb().bridge)).toBe(true)
    expect('serial' in navigator).toBe(true)
  })

  it("asks Android for the screen with the website's filters, and keeps one port per device", async () => {
    const usb = fakeUsb()
    installWebSerial(usb.bridge)
    // Nothing allowed yet: the website asks for a port.
    expect(await navigator.serial.getPorts()).toEqual([])
    const port = await chosen(usb)
    expect(usb.calls[0]).toEqual(['request', 1, USB_FILTERS.map((filter) => filter.usbVendorId)])
    expect(port.getInfo()).toEqual({ usbVendorId: 0x303a, usbProductId: 0x1001 })
    // Allowed now: the same port comes back without asking.
    usb.devices[0]!.granted = true
    expect(await navigator.serial.getPorts()).toEqual([port])
    expect(await choosePort()).toBe(port)
    expect(usb.calls.filter((call) => call[0] === 'request')).toHaveLength(1)
  })

  it('says no port was picked when nothing is plugged in, or the person says no', async () => {
    installWebSerial(fakeUsb([]).bridge)
    await expect(navigator.serial.requestPort()).rejects.toMatchObject({ name: 'NotFoundError' })
    // The website reads that as "closed without choosing".
    expect(await choosePort()).toBeNull()

    delete (navigator as { serial?: unknown }).serial
    installWebSerial(fakeUsb().bridge)
    const asked = navigator.serial.requestPort()
    send({ type: 'cancelled', request: 1, reason: 'not allowed' })
    await expect(asked).rejects.toMatchObject({ name: 'NotFoundError' })
  })

  it("runs the website's USB link: opens, restarts the screen, reads its log, sends commands, closes", async () => {
    const usb = fakeUsb()
    installWebSerial(usb.bridge)
    const port = await chosen(usb)
    const heard: string[] = []
    let closed = false
    const link = await ImprovLink.open(port, {
      restart: true,
      onText: (bytes) => heard.push(new TextDecoder().decode(bytes)),
      onClose: () => (closed = true),
    })
    expect(usb.calls.slice(1)).toEqual([
      ['open', C3.id, 115200],
      // EN and BOOT left alone, then EN pulsed with BOOT high: a normal start.
      ['signals', { dtr: false, rts: false }],
      ['signals', { dtr: false, rts: true }],
      ['signals', { dtr: false, rts: false }],
    ])
    send({ type: 'data', id: C3.id, data: toBase64(new TextEncoder().encode('I (412) esper: ESPER player 1.23.0 on a 170x320 screen\r\n')) })
    await settle()
    expect(heard.join('')).toContain('ESPER player 1.23.0')

    await link.sendLine('shots 3')
    expect(usb.calls.at(-1)).toEqual(['write', 'shots 3\n'])

    await link.close()
    await settle()
    expect(usb.calls.at(-1)).toEqual(['close', C3.id])
    expect(closed).toBe(true)
    expect(port.readable).toBeNull()
    // It can be opened again, as when the flasher takes over.
    await port.open({ baudRate: 115200 })
    await expect(port.open({ baudRate: 115200 })).rejects.toMatchObject({ name: 'InvalidStateError' })
    await (port as unknown as { setBaudRate: (baud: number) => Promise<void> }).setBaudRate(460800)
    expect(usb.calls.at(-1)).toEqual(['baud', 460800])
    await port.close()
  })

  it('ends the link when the screen is unplugged', async () => {
    const usb = fakeUsb()
    installWebSerial(usb.bridge)
    const port = await chosen(usb)
    const onClose = vi.fn()
    await ImprovLink.open(port, { onClose })
    send({ type: 'lost', id: C3.id, reason: 'The device has been lost.' })
    await settle()
    expect(onClose).toHaveBeenCalledOnce()
    expect(port.readable).toBeNull()
    expect(port.connected).toBe(false)
  })

  it('carries any bytes through base64 both ways', () => {
    const bytes = new Uint8Array(70000).map((_, i) => (i * 37) & 0xff)
    expect(fromBase64(toBase64(bytes))).toEqual(bytes)
  })
})

describe("which player the screen runs, from its start-up log over the phone's USB", () => {
  async function kindFrom(lines: string[] | null) {
    delete (navigator as { serial?: unknown }).serial
    const usb = fakeUsb()
    installWebSerial(usb.bridge)
    const port = await chosen(usb)
    const heard: string[] = []
    const kind = readPlayerKind(port, (bytes) => heard.push(new TextDecoder().decode(bytes)), 200)
    await settle()
    if (lines) send({ type: 'data', id: C3.id, data: toBase64(new TextEncoder().encode(lines.join('\r\n') + '\r\n')) })
    const result = await kind
    // It restarted the screen to read it from the start, then let go of the port.
    expect(usb.calls).toContainEqual(['signals', { dtr: false, rts: true }])
    expect(usb.calls.at(-1)).toEqual(['close', C3.id])
    return { kind: result, heard: heard.join('') }
  }

  it("knows the website's player by its Wi-Fi being off", async () => {
    const { kind, heard } = await kindFrom([
      'I (380) esper: board c3-mini: ESP32-C3 Super Mini, BLK GPIO 5',
      'I (560) esper: backlight on: showing the test card',
      'I (561) esper: Wi-Fi off in this build: send pictures over USB',
    ])
    expect(kind).toBe('link')
    expect(heard).toContain('Wi-Fi off in this build')
  })

  it('knows the player with Wi-Fi on by its Wi-Fi lines', async () => {
    expect((await kindFrom(['I (561) esper: backlight on: showing the test card', 'I (600) setup: no Wi-Fi saved yet'])).kind).toBe('wifi')
    expect((await kindFrom(['I (600) network: joining saved Wi-Fi "home"'])).kind).toBe('wifi')
  })

  it("says nothing for a screen that doesn't say", async () => {
    expect((await kindFrom(null)).kind).toBeNull()
    expect((await kindFrom(['rst:0x1 (POWERON),boot:0xc (SPI_FAST_FLASH_BOOT)', 'invalid header: 0xffffffff'])).kind).toBeNull()
  })
})
