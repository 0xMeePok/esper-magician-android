import { describe, expect, it } from 'vitest'
import { setupQrHex, setupQrModules, setupQrText } from './setupQr.ts'

/**
 * The QR code a screen shows to join its set-up hotspot. The screen makes it itself
 * (setup_card.c in firmware/patches/setup-qr-code.patch); the set-up page draws the same one.
 */

describe('the QR code that joins a screen’s hotspot', () => {
  it('says the hotspot is an open network, as phones’ cameras read it', () => {
    expect(setupQrText('ESPER-118AC0')).toBe('WIFI:T:nopass;S:ESPER-118AC0;;')
    // The characters a Wi-Fi QR code gives meaning to are escaped, as the screen escapes them.
    expect(setupQrText('a;b,c"d:e\\f')).toBe('WIFI:T:nopass;S:a\\;b\\,c\\"d\\:e\\\\f;;')
  })

  it('is version 3 (29 by 29) with its finders in three corners', () => {
    const modules = setupQrModules('ESPER-118AC0')
    expect(modules).toHaveLength(29)
    expect(modules.every((row) => row.length === 29)).toBe(true)
    const finder = (x0: number, y0: number) =>
      [0, 1, 2, 3, 4, 5, 6].every((y) => [0, 1, 2, 3, 4, 5, 6].every((x) => modules[y0 + y]![x0 + x] === (Math.max(Math.abs(x - 3), Math.abs(y - 3)) !== 2)))
    expect(finder(0, 0)).toBe(true)
    expect(finder(22, 0)).toBe(true)
    expect(finder(0, 22)).toBe(true)
  })

  it('is the code the real screen drew, module for module, with the mask it picked', () => {
    // Logged by the C3 Super Mini (ESPER-118AC0) on 7 December 2026, fresh, running the Wi-Fi
    // player built with setup-qr-code.patch (scripts\usb-test.cmd -Fresh, its serial.log).
    const line =
      'I (1027) setup: showing the QR code to join "ESPER-118AC0" (mask 2): ' +
      '1fc8f27f1055fc411750a95d174ec75d1749935d10441d411fd5557f0009490007d70e7d0dd2e8af02b5fee81954aa2606a0d5620dd5863d05e4136a03415d921a1109520b94f10f0137f9691148b7a507f6ddcd051981000554027f1b1d5f4115f6155d06aac15d0dcfa95d0ae00a4104ef6f7f'
    const [, ssid, mask, rows] = /showing the QR code to join "([^"]+)" \(mask (\d)\): ([0-9a-f]+)/.exec(line)!
    expect(setupQrHex(setupQrModules(ssid!, Number(mask)))).toBe(rows)
    // Left to pick its own mask, the encoder picks the screen's.
    expect(setupQrHex(setupQrModules(ssid!))).toBe(rows)
  })

  it('writes its rows as the screen logs them: 8 hex digits a row, bit x for column x', () => {
    const modules = setupQrModules('ESPER-118AC0')
    const hex = setupQrHex(modules)
    expect(hex).toHaveLength(29 * 8)
    // The top row: a finder, the format and data between, a finder.
    const top = parseInt(hex.slice(0, 8), 16)
    for (let x = 0; x < 29; x++) expect(((top >>> x) & 1) === 1).toBe(modules[0]![x])
    // The timing row alternates between the finders.
    const timing = parseInt(hex.slice(6 * 8, 7 * 8), 16)
    for (let x = 8; x < 21; x++) expect(((timing >>> x) & 1) === 1).toBe(x % 2 === 0)
  })
})
