import type { PlayerKind } from './firmware.ts'
import { LineBuffer } from './serialLog.ts'
import { ImprovLink } from './usb.ts'

/** How long a screen gets to say which player it runs after it restarts. */
export const KIND_WAIT_MS = 6000

/**
 * Which player a line of the screen's start-up log shows it runs (firmware/main/main.c and
 * network.c): the website's says "Wi-Fi off in this build" just after its backlight comes on,
 * and one with Wi-Fi on talks about its Wi-Fi there instead. Null for any other line.
 */
export function playerKindIn(line: string): PlayerKind | null {
  if (/Wi-Fi off in this build/.test(line)) return 'link'
  if (/no Wi-Fi saved yet|joining saved Wi-Fi|hotspot on: join/.test(line)) return 'wifi'
  return null
}

/**
 * Restarts the screen and reads its start-up log until it says which player it runs, for up to
 * `timeoutMs`, then lets go of the port. Null when it doesn't say: a new board, another firmware,
 * or a player too old to. Everything it prints goes to `onText`, for the send panel's log.
 */
export async function readPlayerKind(
  port: SerialPort,
  onText: (bytes: Uint8Array) => void = () => {},
  timeoutMs = KIND_WAIT_MS,
): Promise<PlayerKind | null> {
  const lines = new LineBuffer()
  let kind: PlayerKind | null = null
  let heard = () => {}
  const decided = new Promise<void>((resolve) => {
    heard = resolve
  })
  const link = await ImprovLink.open(port, {
    restart: true,
    onText: (bytes) => {
      onText(bytes)
      for (const line of lines.push(bytes)) kind ??= playerKindIn(line)
      if (kind) heard()
    },
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([decided, new Promise<void>((resolve) => (timer = setTimeout(resolve, timeoutMs)))])
  } finally {
    clearTimeout(timer)
    await link.close()
  }
  return kind
}
