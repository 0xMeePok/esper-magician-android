import { wifiEnabled } from '../features.ts'
import { HubError } from '../link/hub.ts'
import { TooBigError } from './deviceAsset.ts'
import { UsbError } from './usb.ts'
import { WifiError } from './wifi.ts'

export const FLASH_COPY = {
  sendWifi: 'Send over Wi-Fi',
  sendUsb: 'Send over USB',
  helperUsb: 'Plug your screen into this phone with a USB cable. The first time, Android asks whether the app may use it.',
  helperWifi: 'Wi-Fi sends straight from this app. USB installs everything, for the first time or if Wi-Fi isn’t working.',
  connectFirst: 'Connect to your screen above to send over Wi-Fi.',
  connectHeading: 'Your screen on Wi-Fi',
  connectHelper:
    'Enter its name or address, like ESPER-49F5C0 (its setup Wi-Fi name) or 192.168.0.16. New screen? Plug it into this phone and send over USB: that installs its player, then asks for your Wi-Fi.',
  connectLabel: 'Screen name or address',
  connectPlaceholder: 'ESPER-49F5C0',
  connect: 'Connect',
  connecting: 'Looking for your screen…',
  connectBad: "That doesn't look like a screen name or address. Try its Wi-Fi name, like ESPER-49F5C0, or an address like 192.168.0.16.",
  connectUnreachable:
    "Couldn't find your screen. Check it's on and on the same Wi-Fi as this phone, and that the app may reach devices on your local network (Android asks the first time).",
  connectOther: "There's a different kind of screen at that address.",
  keepAddress: 'Use this address anyway',
  keepAddressHelper: 'Keeps it anyway, for when the screen is back on the Wi-Fi.',
  sendingTo: 'Wi-Fi sends go to',
  change: 'Change',
  usbSummary: 'Install over USB',
  usbSummaryHelper: 'Only needed for a screen without the Kybernetics firmware, or to repair one.',
  dismiss: 'Dismiss',
  screenPage: 'Try Wi-Fi again',
  screenPageHelper: 'Sends again, showing how far it has got. If it still can’t reach your screen, plug it in and send over USB.',
  needsChrome:
    "This device can't send over USB (it needs a phone that can use USB devices). A screen that already has the Kybernetics player with Wi-Fi doesn't need it: connect to it over Wi-Fi instead.",
  nothing: 'Upload a picture or pick a saved one first.',
  nothingScreen: 'Pick a screen first.',
  preparing: 'Getting your picture ready…',
  installing: 'Installing on your screen…',
  sendingWifi: 'Sending over Wi-Fi…',
  restarting: 'Restarting your screen…',
  joining: 'Joining your Wi-Fi…',
  done: 'Done. Your screen is showing it now.',
  doneSentWifi: 'Sent over Wi-Fi.',
  doneWifi: 'Next time you can send it over Wi-Fi.',
  doneNoWifi: 'To change it over Wi-Fi next time, plug it in again and set up Wi-Fi.',
  doneUsbOnly: 'To change it, plug it in again and send over USB.',
  wifiHeading: 'Change pictures over Wi-Fi next time',
  wifiHelper:
    "Your screen joins your home Wi-Fi (2.4 GHz), so you won't need the cable again. The details go straight to the screen over USB.",
  wifiName: 'Wi-Fi name',
  wifiPassword: 'Password',
  wifiConnect: 'Connect',
  wifiSkip: 'Not now',
  wifiFailed: "Your screen couldn't join that Wi-Fi. Check the name and password. It needs a 2.4 GHz network.",
  tryAgain: 'Try again',
  boardHeading: 'Which board is your screen wired to?',
  boardHelper: 'Each board gets firmware made for its wiring. The wrong one leaves the screen dark.',
  pickBoard: 'Pick the board your screen is wired to first.',
  serialHeading: "Your screen's serial output",
  serialHelper:
    "Live from your screen: over USB from the very first line (with esptool's lines while installing), or over Wi-Fi once it's on your Wi-Fi (about its last 100 lines, then each new one).",
  serialHelperUsbOnly: "Live from your screen over USB, from the very first line (with esptool's lines while installing).",
  serialChecksHeading: 'What the screen reported',
  serialChecksNote:
    "The board can only report what it sent: nothing is wired back from the screen, so it can't see the glass. If these are ticked but the screen stays dark, the problem is the wiring, power or the screen itself.",
  serialEmpty: 'Nothing received yet.',
  serialWatch: 'Show output over USB',
  serialWatchWifi: 'Show log over Wi-Fi',
  serialReadingWifi: 'Reading the log over Wi-Fi from',
  serialWifiFailed:
    "Couldn't read the log over Wi-Fi. The screen needs firmware 1.4.0 or newer with Wi-Fi on (install it over USB once), and the app has to be allowed to reach devices on your local network.",
  serialRestart: 'Restart screen',
  serialStop: 'Stop',
  serialListening: 'Listening to your screen…',
  serialViewLabel: 'Which lines to show',
  serialViewWifi: 'Wi-Fi lines',
  serialViewAll: 'Everything',
  serialNoWifiLines: 'No Wi-Fi lines yet. Pick “Everything” to see the rest.',
  screenWouldShow: 'What your screen would show',
  wifiWaiting: 'Waiting for Wi-Fi messages from your screen…',
  setupMode: 'Set-up mode: your screen has its own Wi-Fi network.',
  setupNoInternet:
    "That network has no internet. Switch back to your home Wi-Fi when the setup page says it's done.",
  useThisScreen: 'Send to this screen over Wi-Fi',
  screenInUse: 'Wi-Fi sends go to this screen.',
  sendTo: 'Send to',
  sendToThis: 'This board (USB)',
  sendToOff: 'not answering last time',
  sendLinked: (name: string) => `Send to ${name}`,
  linkedHelper: 'Goes by radio through the board plugged in over USB, so keep that one plugged in.',
  linkedSelfHelper: 'The others get it by radio through the board plugged in over USB, then that board gets it too.',
  doneBoth: 'Done. This board and the others are showing it now.',
  sendingLinked: (name: string) => `Sending to ${name} by radio…`,
  doneLinked: 'Done. Sent by radio through the board plugged in.',
} as const

export type FlashProblem =
  | 'no-serial'
  | 'popup-blocked'
  | 'too-big'
  | 'busy'
  | 'no-response'
  | 'stalled'
  | 'wrong-chip'
  | 'unplugged'
  | 'verify-failed'
  | 'no-board'
  | 'no-port-list'
  | 'unreachable'
  | 'other-screen'
  | 'failed'
  | 'hub-old'
  | 'hub-radio-off'
  | 'hub-silent'
  | 'hub-child'
  | 'linked-off'
  | 'linked-busy'
  | 'linked-too-big'
  | 'linked-damaged'
  | 'linked-lost'
  | 'linked-flash'
  | 'linked-other-board'

const MESSAGES: Record<FlashProblem, string> = {
  'no-serial': FLASH_COPY.needsChrome,
  'popup-blocked':
    'Your browser blocked the small window that talks to your screen. Allow pop-ups for this site, then try again.',
  'too-big': 'This is too big for your screen, even with strong compression.',
  busy: "Another app is using your screen's USB connection. Close it (for example a serial monitor), then try again.",
  stalled:
    "Your screen stopped answering part way through, so nothing changed. Unplug it, plug it back in, and try again.",
  'no-response':
    "Your screen didn't answer. Unplug it, plug it back in, and try again. If that doesn't work, hold the BOOT button on the board while you tap.",
  'wrong-chip': "That device isn't a Kybernetics screen. Pick your screen's board in the list.",
  unplugged: 'The screen was unplugged. Plug it back in and try again.',
  'verify-failed':
    "What's in your screen's memory doesn't match what was sent, so the install didn't take. Try again; if it keeps happening, try another USB cable.",
  'no-board': FLASH_COPY.pickBoard,
  'no-port-list':
    'Nothing was sent: no screen is plugged into this phone. Plug it in with a USB cable (with an OTG adapter if the phone needs one), then try again, or send over Wi-Fi.',
  unreachable:
    "Couldn't reach your screen over Wi-Fi. Check it's switched on and on the same Wi-Fi as this phone, or plug it in and send over USB.",
  'other-screen': "The screen at that address isn't a Kybernetics screen this app can send to. Set it up again with USB.",
  failed: "The picture didn't reach your screen. Try again.",
  'hub-old':
    'The board plugged in has no Link: its player is from before linking, or it’s the one with Wi-Fi on. A website player from before linking updates when you send anything to it over USB; a Wi-Fi player keeps Wi-Fi, so put the website’s player on it from the website, on a computer.',
  'hub-radio-off': "The radio on the board plugged in didn't start. Restart it from the serial panel and try again.",
  'hub-silent': 'The board plugged in stopped answering. Unplug it, plug it back in, and try again.',
  'hub-child':
    'The board plugged in is itself linked to another board, so it can’t send to others. Make it leave on the Boards page first.',
  'linked-off': "That board didn't answer. Check it's switched on and near the board plugged in, then try again.",
  'linked-busy': 'That board is busy with another send. Try again in a moment.',
  'linked-too-big': "That's too big for the other board's memory.",
  'linked-damaged': 'It arrived damaged at the other board, so it kept what it had. Try again.',
  'linked-lost': 'The send was interrupted part way. Try again.',
  'linked-flash': "The other board couldn't save it. Try again; if it keeps happening, update that board over USB.",
  'linked-other-board':
    'That board is a different kind from the one plugged in, so it can’t take this board’s firmware. Plug it in and update it over USB.',
}

/** With Wi-Fi off, USB is the only way: these don't point to Wi-Fi. */
const USB_ONLY_MESSAGES: Partial<Record<FlashProblem, string>> = {
  'no-serial': 'Sending to your screen needs a phone that can use USB devices, with the screen plugged in.',
  'no-port-list': 'Nothing was sent: no screen is plugged into this phone. Plug it in with a USB cable, then try again.',
}

export function problemMessage(problem: FlashProblem, detail?: string): string {
  if (problem === 'failed' && detail) return detail
  return (!wifiEnabled() && USB_ONLY_MESSAGES[problem]) || MESSAGES[problem]
}

/** Why USB can't be used in this browser. */
export function needsChromeMessage(): string {
  return problemMessage('no-serial')
}

const HUB_PROBLEMS: Record<HubError['problem'], FlashProblem> = {
  'old-firmware': 'hub-old',
  'radio-off': 'hub-radio-off',
  'no-answer': 'hub-silent',
  child: 'hub-child',
  off: 'linked-off',
  busy: 'linked-busy',
  'too-big': 'linked-too-big',
  damaged: 'linked-damaged',
  lost: 'linked-lost',
  failed: 'linked-flash',
  'other-board': 'linked-other-board',
}

/** Turns anything thrown during a send into a plain problem. */
export function problemFor(error: unknown): { problem: FlashProblem; detail?: string } {
  if (error instanceof TooBigError) return { problem: 'too-big' }
  if (error instanceof HubError) return { problem: HUB_PROBLEMS[error.problem] }
  if (error instanceof UsbError) return { problem: error.problem }
  if (error instanceof WifiError) {
    if (error.problem === 'blocked') return { problem: 'popup-blocked' }
    if (error.problem === 'failed') return { problem: 'failed', detail: error.message === 'failed' ? undefined : error.message }
    return { problem: error.problem }
  }
  return { problem: 'failed', detail: error instanceof Error ? error.message : undefined }
}
