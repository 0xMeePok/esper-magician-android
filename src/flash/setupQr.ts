import { encode } from 'uqr'

/**
 * The QR code a new screen shows on its join card (player 1.24.0 and newer, the website's
 * firmware/main/wifi_update_core.c): its own Wi-Fi, ESPER-XXXXXX, and that Wi-Fi's password. A
 * phone's camera reads it and joins with no typing.
 */

const escape = (value: string) => value.replace(/[\\;,":]/g, (c) => `\\${c}`)

/** The Wi-Fi as the QR code says it, with \ ; , " and : escaped, as the screen writes it (wu_wifi_qr_text). */
export function setupQrText(name: string, password: string): string {
  return `WIFI:T:WPA;S:${escape(name)};P:${escape(password)};;`
}

/**
 * Its modules, row by row (true is dark), made as the screen makes them (wu_qr): version 3 (29 by
 * 29), low error correction, and the mask the standard's penalty picks unless `mask` says one.
 */
export function setupQrModules(name: string, password: string, mask = -1): boolean[][] {
  return encode(setupQrText(name, password), { ecc: 'L', minVersion: 3, maxVersion: 3, boostEcc: false, border: 0, maskPattern: mask }).data
}
