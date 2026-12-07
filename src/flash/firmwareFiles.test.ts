import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { boards } from '../boards.ts'
import { checkLayout, loadFirmware, parseManifest } from './firmware.ts'

/**
 * The players the app carries (public/firmware/esper-1.9): the website's, signed for updates over
 * the screen's own Wi-Fi, for every board. A USB send or an update installs one of them, so each
 * has to be whole and for its board.
 */

const root = process.cwd()
const read = (board: string, file: string) => readFileSync(join(root, 'public', 'firmware', 'esper-1.9', board, file))

/** fetch, served from public/ as Vite serves it. */
const fromPublic: typeof fetch = async (input) => {
  const path = String(input)
  try {
    return new Response(readFileSync(join(root, 'public', path)))
  } catch {
    return new Response(null, { status: 404 })
  }
}

describe('the players the app carries', () => {
  it.each(boards.map((board) => board.id))('are whole for %s, signed, and keep pictures where the app writes them', async (board) => {
    const manifest = parseManifest(JSON.parse(read(board, 'manifest.json').toString('utf8')), board)
    expect(() => checkLayout(manifest)).not.toThrow()
    for (const part of manifest.builds[0]!.parts) {
      const data = read(board, part.path)
      expect(data.length).toBe(part.size)
      expect(createHash('sha256').update(data).digest('hex')).toBe(part.sha256)
    }
    // The player carries its signature, which the screen checks before it takes an update over Wi-Fi.
    expect(manifest.builds[0]!.parts.find((part) => part.path === 'esper_player.bin')?.signature).toMatch(/^[0-9a-f]{128}$/)
    // And the app's own loader takes it.
    const firmware = await loadFirmware(board, fromPublic)
    expect(firmware.parts.map((part) => part.address)).toEqual(manifest.builds[0]!.parts.map((part) => part.offset))
  })
})
