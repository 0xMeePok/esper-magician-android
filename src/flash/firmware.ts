import type { BoardId } from '../boards.ts'
import { flashLayout, partition } from '../flashLayout.ts'

export type FirmwarePart = { path: string; offset: number; size: number; sha256: string }

/**
 * public/firmware/esper-1.9/<board>/manifest.json, written by firmware/tools/build_web.sh. The
 * ESP Web Tools format (builds, chipFamily, parts) that ESPVerse uses too, plus the board it was
 * built for and each part's size and SHA-256.
 */
export type FirmwareManifest = {
  name: string
  version: string
  board: BoardId
  mediaOffset: number
  builds: Array<{ chipFamily: string; parts: FirmwarePart[] }>
}

export const FIRMWARE_BASE = '/firmware/esper-1.9/'

/**
 * The app carries two players for each board: the website's (`link`: Wi-Fi off, the radio Link
 * between boards on) and the same version built with Wi-Fi on (`wifi`, from the repo's
 * firmware/esper-1.9-wifi/, with one bigger slot for the player and the pictures in the same
 * place). A USB send installs the kind the screen already runs.
 */
export type PlayerKind = 'link' | 'wifi'

export const WIFI_FIRMWARE_BASE = '/firmware/esper-1.9-wifi/'

const baseFor = (kind: PlayerKind) => (kind === 'wifi' ? WIFI_FIRMWARE_BASE : FIRMWARE_BASE)

export type FlashPart = { data: Uint8Array; address: number }

export type Firmware = { manifest: FirmwareManifest; chipFamily: string; parts: FlashPart[] }

export function parseManifest(value: unknown, board: BoardId): FirmwareManifest {
  const manifest = value as Partial<FirmwareManifest>
  const build = Array.isArray(manifest?.builds) ? manifest.builds[0] : undefined
  if (
    !manifest ||
    typeof manifest.version !== 'string' ||
    typeof manifest.mediaOffset !== 'number' ||
    typeof build?.chipFamily !== 'string' ||
    !Array.isArray(build.parts) ||
    build.parts.length === 0
  ) {
    throw new Error('The firmware description is damaged.')
  }
  // Firmware for another board's wiring leaves this board's backlight dark.
  if (manifest.board !== board) {
    throw new Error(`The firmware for this board is the wrong one (made for ${String(manifest.board)}).`)
  }
  return manifest as FirmwareManifest
}

/** The partition table in the firmware has to put the picture where the website writes it. */
export function checkLayout(manifest: FirmwareManifest) {
  const media = partition(flashLayout(), 'media')
  if (manifest.mediaOffset !== media.offset) {
    throw new Error(
      `The firmware keeps pictures at 0x${manifest.mediaOffset.toString(16)}, ` +
        `but the website writes them at 0x${media.offset.toString(16)}.`,
    )
  }
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Downloads the bootloader, partition table and player built for `board`, checking each against
 * the manifest. `kind` picks the website's player or the one with Wi-Fi on.
 */
export async function loadFirmware(board: BoardId, fetcher: typeof fetch = fetch, kind: PlayerKind = 'link'): Promise<Firmware> {
  const base = `${baseFor(kind)}${board}/`
  const response = await fetcher(`${base}manifest.json`, { cache: 'no-cache' })
  if (!response.ok) throw new Error('The firmware could not be downloaded.')
  const manifest = parseManifest(await response.json(), board)
  checkLayout(manifest)
  const build = manifest.builds[0]!
  const parts = await Promise.all(
    build.parts.map(async (part) => {
      const file = await fetcher(`${base}${part.path}`, { cache: 'no-cache' })
      if (!file.ok) throw new Error('The firmware could not be downloaded.')
      const data = new Uint8Array(await file.arrayBuffer())
      if (data.length !== part.size || (await sha256(data)) !== part.sha256) {
        throw new Error('The firmware download was damaged. Try again.')
      }
      return { data, address: part.offset }
    }),
  )
  return { manifest, chipFamily: build.chipFamily, parts }
}

/** The player version this site installs on `board`, from its manifest alone. */
export async function firmwareVersion(board: BoardId, fetcher: typeof fetch = fetch): Promise<string> {
  const response = await fetcher(`${FIRMWARE_BASE}${board}/manifest.json`, { cache: 'no-cache' })
  if (!response.ok) throw new Error('The firmware could not be downloaded.')
  return parseManifest(await response.json(), board).version
}

/** Just the player (esper_player.bin), for a board updated by radio into its spare slot. */
export function playerPart(firmware: Firmware): Uint8Array {
  const app = partition(flashLayout(), 'ota_0').offset
  const part = firmware.parts.find((item) => item.address === app)
  if (!part) throw new Error('The firmware has no player in it.')
  return part.data
}

/** True when `version` is older than `than` ("1.8.1" < "1.9.0"). */
export function olderVersion(version: string, than: string): boolean {
  const a = version.split('.').map(Number)
  const b = than.split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x < y
  }
  return false
}
