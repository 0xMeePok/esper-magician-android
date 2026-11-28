import type { RefObject } from 'react'
import type { useScreenContent } from '../useScreenContent.ts'
import { problemMessage } from '../flash/copy.ts'
import { assetIdentity } from '../flash/onScreen.ts'
import type { useSetup } from '../flash/setup.ts'
import { checkBoardLog } from '../flash/serialLog.ts'
import type { useFlash } from '../flash/useFlash.ts'
import { screenAddress } from '../flash/wifi.ts'
import { SCREEN_ID } from '../screens.ts'
import { callAndroid } from './android.ts'
import { addAppLog, formatAppLog } from './appLog.ts'
import type { useDiscovery } from './discovery.ts'
import { exportText } from './files.ts'
import { IN_APP, invoke } from './tauri.ts'

/**
 * An opt-in smoke test that presses the app's own controls, for checking a build without
 * clicking through it by hand. It does nothing unless it is asked for:
 *
 *   macOS:    ESPER_AUTOTEST='{"screen":"127.0.0.1:8080","send":["photo-frame"]}' "ESPER Magician.app/Contents/MacOS/esper-magician"
 *   Android:  adb shell am start -n io.github.espermagician/.MainActivity --es autotest '{"screen":"10.0.2.2:8080"}'
 *
 * Plan fields (all optional): discovery (seconds to wait for Bonjour), screen (address to
 * connect to), send (example ids, or "upload" for a made-up picture), setup (the set-up address
 * of a mock screen started with --mode hotspot), exportLogs, quit. Every step lands in the app
 * log as "autotest: …" (and in the native log file / adb logcat).
 */
export type AutotestPlan = {
  discovery?: number
  screen?: string
  send?: string[]
  setup?: string
  exportLogs?: boolean
  quit?: boolean
}

export type Live = {
  flash: ReturnType<typeof useFlash>
  content: ReturnType<typeof useScreenContent>
  setup: ReturnType<typeof useSetup>
  discovery: ReturnType<typeof useDiscovery>
}

let started = false

async function readPlan(): Promise<AutotestPlan | null> {
  let raw: string | null = null
  const android = callAndroid((bridge) => bridge.autotest())
  if (android) raw = typeof android.plan === 'string' && android.plan ? android.plan : null
  else if (IN_APP) raw = await invoke<string | null>('autotest_plan').catch(() => null)
  if (!raw) return null
  try {
    return JSON.parse(raw) as AutotestPlan
  } catch {
    addAppLog('app', `autotest: the plan isn't JSON: ${raw}`, 'error')
    return null
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(check: () => boolean, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    if (check()) return true
    await wait(100)
  }
  return check()
}

/** A 480×640 test picture, as if someone had picked it. */
async function madeUpPicture(): Promise<File> {
  const canvas = new OffscreenCanvas(480, 640)
  const context = canvas.getContext('2d')!
  const gradient = context.createLinearGradient(0, 0, 480, 640)
  gradient.addColorStop(0, '#0f766e')
  gradient.addColorStop(1, '#f59e0b')
  context.fillStyle = gradient
  context.fillRect(0, 0, 480, 640)
  context.fillStyle = '#ffffff'
  context.font = 'bold 56px system-ui, sans-serif'
  context.fillText('autotest', 110, 330)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new File([blob], 'autotest.png', { type: 'image/png' })
}

export async function runAutotest(live: RefObject<Live | null>) {
  if (started) return
  started = true
  const plan = await readPlan()
  if (!plan) return
  let problems = 0
  const say = (text: string, ok = true) => {
    if (!ok) problems++
    addAppLog('app', `autotest: ${text}`, ok ? 'info' : 'error')
  }
  const now = () => live.current!
  say(`starting ${JSON.stringify(plan)}`)
  await wait(1500)

  if (plan.discovery) {
    await until(() => now().discovery.screens.some((screen) => screen.check.status === 'ok'), plan.discovery * 1000)
    await wait(1000)
    const found = now().discovery.screens.map((screen) => `${screen.host} ${screen.url} ${screen.check.status}`)
    say(`Bonjour found ${found.length ? found.join('; ') : 'nothing'}`, found.length > 0)
  }

  if (plan.screen) {
    const url = screenAddress(plan.screen)
    now().flash.connectScreen(plan.screen)
    await until(() => now().flash.device?.url === url || now().flash.connect.status === 'failed', 20000)
    const { device, info, connect } = now().flash
    if (device?.url === url) say(`connected to ${url}: ${info?.firmware} ${info?.version} ${info?.screen?.width}×${info?.screen?.height}`)
    else say(`couldn't connect to ${plan.screen}: ${JSON.stringify(connect)}`, false)
    await wait(2500)
    say(`screen log: ${now().flash.wifiLog}, ${now().flash.log.length} lines so far`, now().flash.wifiLog === 'on')
  }

  for (const what of plan.send ?? []) {
    if (what === 'upload') {
      const before = now().content.selectedId
      await now().content.openFile(await madeUpPicture())
      await until(() => now().content.selectedId !== null && now().content.selectedId !== before, 15000)
    } else {
      now().content.selectExample(what)
    }
    await wait(800)
    if (!(await until(() => now().content.assetFor(SCREEN_ID) !== null, 10000))) {
      say(`${what}: nothing selected to send`, false)
      continue
    }
    const clicked = Date.now()
    now().flash.startWifi()
    await until(() => now().flash.state.phase === 'preparing' || now().flash.state.phase === 'sending', 3000)
    await until(() => now().flash.state.phase === 'done' || now().flash.state.phase === 'error', 180000)
    const state = now().flash.state
    if (state.phase === 'done') say(`${what}: sent to ${state.to} in ${Date.now() - clicked} ms`)
    else say(`${what}: not sent: ${state.phase === 'error' ? problemMessage(state.problem, state.detail) : state.phase}`, false)
    // The screen's report arrives with the next log read.
    await wait(3000)
    const checks = checkBoardLog(now().flash.log, now().flash.expected)
    const identity = assetIdentity(now().content.assetFor(SCREEN_ID), now().content.selectedId)
    const badge = identity && now().flash.onScreen?.item === identity.item && now().flash.onScreen?.version === identity.version
    say(`${what}: checks ${checks.map((check) => `${check.id}=${check.status}`).join(', ')}; badge ${badge ? 'On the screen' : 'not on the screen'}`, state.phase !== 'done' || Boolean(badge))
  }

  if (plan.setup) {
    now().setup.setAddress(plan.setup)
    await wait(300)
    await now().setup.check()
    const status = now().setup.status
    say(`set-up mode check: ${status ? JSON.stringify(status) : now().setup.statusError}`, Boolean(status))
    await now().setup.findNetworks()
    const scan = now().setup.scan
    say(`networks: ${scan.phase === 'done' ? scan.networks.map((net) => net.ssid).join(', ') : JSON.stringify(scan)}`, scan.phase === 'done')
    await now().setup.joinNetwork('HomeWiFi', 'not-the-password')
    await until(() => ['failed', 'joined', 'error'].includes(now().setup.join.phase), 40000)
    say(`wrong password gives: ${JSON.stringify(now().setup.join)}`, now().setup.join.phase === 'failed')
    await now().setup.joinNetwork('HomeWiFi', 'esper1234')
    await until(() => ['failed', 'joined', 'error'].includes(now().setup.join.phase), 40000)
    say(`right password gives: ${JSON.stringify(now().setup.join)}`, now().setup.join.phase === 'joined')
    await wait(500)
    say(`sends now go to ${now().flash.device?.url ?? 'nowhere'}`)
  }

  if (plan.exportLogs) {
    try {
      const saved = await exportText('app-log', formatAppLog())
      say(`exported the app log to ${saved.path}`)
    } catch (error) {
      say(`exporting failed: ${String(error)}`, false)
    }
  }

  say(`finished with ${problems} problem${problems === 1 ? '' : 's'}`, problems === 0)
  if (plan.quit && IN_APP && !callAndroid((bridge) => bridge.status())) {
    await wait(500)
    await invoke('exit_app').catch(() => {})
  }
}
