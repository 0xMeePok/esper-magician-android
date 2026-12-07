import { encode } from 'uqr'

/**
 * The QR code a screen shows while its set-up hotspot is on, with nothing sent to it yet: the
 * app's Wi-Fi player draws it in place of the colour test card (firmware/patches/
 * setup-qr-code.patch). A phone's camera reads it as the hotspot, an open network, and joins it.
 */

/** The hotspot as a Wi-Fi QR code says it, with \ ; , " and : escaped, as the screen writes it. */
export function setupQrText(ssid: string): string {
  return `WIFI:T:nopass;S:${ssid.replace(/[\\;,":]/g, (c) => `\\${c}`)};;`
}

/**
 * Its modules, row by row (true is dark), made as the screen makes them: version 3 (29 by 29),
 * medium error correction, and the mask the standard's penalty picks unless `mask` says one.
 */
export function setupQrModules(ssid: string, mask = -1): boolean[][] {
  return encode(setupQrText(ssid), { ecc: 'M', minVersion: 3, maxVersion: 3, boostEcc: false, border: 0, maskPattern: mask }).data
}

/** The rows as the screen logs them ("setup: showing the QR code to join …"): 8 hex digits a row, bit x for column x. */
export function setupQrHex(modules: boolean[][]): string {
  return modules
    .map((row) => row.reduce((bits, dark, x) => (dark ? bits + 2 ** x : bits), 0).toString(16).padStart(8, '0'))
    .join('')
}
