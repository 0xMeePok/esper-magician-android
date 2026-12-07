import { describe, expect, it } from 'vitest'
import { setupQrModules, setupQrText } from './setupQr.ts'

/**
 * The QR code on a new screen's join card. The screen makes it itself (the website's
 * firmware/main/wifi_update_core.c, checked there against uqr for every mask); the set-up page
 * draws the same one.
 */

describe('the QR code that joins a screen’s own Wi-Fi', () => {
  it('says its name and password, as phones’ cameras read them', () => {
    expect(setupQrText('ESPER-A1B2C3', '482177305512')).toBe('WIFI:T:WPA;S:ESPER-A1B2C3;P:482177305512;;')
    // The characters a Wi-Fi QR code gives meaning to are escaped, as the screen escapes them.
    expect(setupQrText('a;b,c"d:e\\f', 'p;w')).toBe(String.raw`WIFI:T:WPA;S:a\;b\,c\"d\:e\\f;P:p\;w;;`)
  })

  it('is version 3 (29 by 29) with its finders in three corners', () => {
    const modules = setupQrModules('ESPER-A1B2C3', '482177305512')
    expect(modules).toHaveLength(29)
    expect(modules.every((row) => row.length === 29)).toBe(true)
    const finder = (x0: number, y0: number) =>
      [0, 1, 2, 3, 4, 5, 6].every((y) => [0, 1, 2, 3, 4, 5, 6].every((x) => modules[y0 + y]![x0 + x] === (Math.max(Math.abs(x - 3), Math.abs(y - 3)) !== 2)))
    expect(finder(0, 0)).toBe(true)
    expect(finder(22, 0)).toBe(true)
    expect(finder(0, 22)).toBe(true)
  })
})
