import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { boards } from '../boards.ts'
import { checkLayout, loadFirmware, parseManifest, type PlayerKind } from './firmware.ts'

/**
 * The players the app carries (public/firmware): the website's, and the same version with Wi-Fi
 * on, for every board. A USB send installs one of them, so each has to be whole and for its board.
 */

const root = process.cwd()
const folder = (kind: PlayerKind) => join(root, 'public', 'firmware', kind === 'wifi' ? 'esper-1.9-wifi' : 'esper-1.9')
const read = (kind: PlayerKind, board: string, file: string) => readFileSync(join(folder(kind), board, file))

/** fetch, served from public/ as Vite serves it. */
const fromPublic: typeof fetch = async (input) => {
  const path = String(input)
  try {
    return new Response(readFileSync(join(root, 'public', path)))
  } catch {
    return new Response(null, { status: 404 })
  }
}

describe.each(['link', 'wifi'] as const)('the %s player', (kind) => {
  it.each(boards.map((board) => board.id))('is whole for %s, and keeps pictures where the app writes them', async (board) => {
    const manifest = parseManifest(JSON.parse(read(kind, board, 'manifest.json').toString('utf8')), board)
    expect(() => checkLayout(manifest)).not.toThrow()
    expect((manifest as { wifi?: boolean }).wifi === true).toBe(kind === 'wifi')
    for (const part of manifest.builds[0]!.parts) {
      const data = read(kind, board, part.path)
      expect(data.length).toBe(part.size)
      expect(createHash('sha256').update(data).digest('hex')).toBe(part.sha256)
    }
    // And the app's own loader takes it.
    const firmware = await loadFirmware(board, fromPublic, kind)
    expect(firmware.parts.map((part) => part.address)).toEqual(manifest.builds[0]!.parts.map((part) => part.offset))
  })
})

describe('the players with Wi-Fi on', () => {
  it.each(boards.map((board) => board.id))('are the ones in firmware/esper-1.9-wifi for %s', (board) => {
    for (const file of ['manifest.json', 'bootloader.bin', 'partition-table.bin', 'ota_data_initial.bin', 'esper_player.bin']) {
      expect(read('wifi', board, file).equals(readFileSync(join(root, 'firmware', 'esper-1.9-wifi', board, file)))).toBe(true)
    }
  })
})
