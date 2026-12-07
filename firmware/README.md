# Players with Wi-Fi on

The app sends over Wi-Fi first, but the players the website installs have had Wi-Fi off since
1.6.1 (their radio runs the Link between boards instead), so a screen running one only takes
sends over USB. This folder has the website's newest player, **1.23.0**, built with Wi-Fi on for
each board the website builds for:

| Folder | Board | Chip | Player |
| --- | --- | --- | --- |
| `esper-1.9-wifi/devkit-38/` | ESP32 DevKit 38-pin (BLK on GPIO 32) | ESP32 | 943,504 bytes |
| `esper-1.9-wifi/devkit-30/` | ESP32 DevKit 30-pin USB-C (BLK on GPIO 17) | ESP32 | 943,504 bytes |
| `esper-1.9-wifi/c3-mini/` | ESP32-C3 Super Mini (BLK on GPIO 5) | ESP32-C3 | 986,464 bytes |

Each folder has the bootloader, partition table, `ota_data_initial.bin` and the player, and a
`manifest.json` in the website's format (each file's offset, size and SHA-256), marked
`"wifi": true` with the commit and ESP-IDF it was built from, and the patches applied.
`SHA256SUMS` lists every file
(`sha256sum -c SHA256SUMS` on a Mac or Linux).

Install the build for the board you have. A build for another board never switches the
backlight on, and the screen looks dead.

## What's different from the website's 1.23.0

The same source, [0xMeePok/kybernetics](https://github.com/0xMeePok/kybernetics) at **3d72f51**
(4 December 2026, the website's newest), built with the same ESP-IDF (**v6.1**) and the website's
own settings for each board (`firmware/sdkconfig.defaults` and `sdkconfig.board.<board>`), plus:

- **A QR code to join its hotspot** ([`patches/setup-qr-code.patch`](patches/setup-qr-code.patch),
  this app's one change to the source). While the `ESPER-XXXXXX` hotspot is on and nothing has
  been sent to the screen, it shows the header "For SetUp" along the top, then "SCAN TO JOIN", a
  QR code, the hotspot's name and "NO PASSWORD", in place of the colour test card: on its first
  set-up and any time after that it's back in set-up mode. A phone's camera reads the code
  (`WIFI:T:nopass;S:ESPER-XXXXXX;;`) and joins the hotspot in one tap. Once it joins your Wi-Fi
  and the hotspot goes off, it's the test card again, and a picture always shows over both. The
  screen makes the code itself (version 3, 29 by 29, medium error correction, `setup_card.c`) and
  logs its rows (`setup: showing the QR code to join "ESPER-…" (mask n): …`), so it can be checked
  against another encoder: the app's tests check it against `uqr`, which draws the same code on
  the set-up page.

- **Wi-Fi on** ([`sdkconfig.wifi`](sdkconfig.wifi)). The screen joins your Wi-Fi and is found as
  `esper-xxxxxx.local` and by Bonjour. It takes pictures, signs and games over Wi-Fi
  (`POST /media`) and keeps its log for `GET /log`. With no Wi-Fi saved, or one it can't reach
  for a while, it opens the `ESPER-XXXXXX` set-up hotspot, which the app's set-up
  uses.
- **The Link off**, as the website's own settings do whenever Wi-Fi is on (both need the one
  radio). So there's no Proximity, no running several screens from one, and no passing
  pictures or players between boards by radio. The website's Boards and Proximity pages won't
  find this screen.
- **One bigger slot for the player** ([`partitions.wifi.csv`](partitions.wifi.csv)). With Wi-Fi on,
  the player doesn't fit the website's two 896 KB slots: 918 KB on a DevKit, 959 KB on the C3. So
  it gets one 1.75 MB slot where those two were. The pictures stay where they are on the website's
  layout, at `0x1D0000` with 2.19 MB, so the app's and the website's picture sizes still hold. With
  one slot, a new version can't be written beside the running one. Nothing does that with Wi-Fi on
  anyway, since only the Link did. (The website's firmware README says only the C3 is too big
  with Wi-Fi on; at 1.23.0 the DevKits are too, by 22 KB.)
- **On the C3 Super Mini only: its radio capped at 10 dBm**
  ([`sdkconfig.wifi.c3-mini`](sdkconfig.wifi.c3-mini)). The Super Mini's little antenna garbles
  the signal at full power (20 dBm), so with the website's settings its `ESPER-XXXXXX` hotspot
  didn't show up on a phone, or on a PC a metre away. The website's firmware knows (`board.h`,
  `BOARD_RADIO_MAX_TX_QDBM`: 8.5 dBm "is the usual cure") but only turns the power down for the
  Link, which this build leaves out. 10 dBm is the lowest ESP-IDF's setting allows. Capped, the
  same board's hotspot shows at about -65 dBm on a PC across the desk. Keep a capped C3 within a
  room or two of your router.

Everything else is the website's 1.23.0: pictures, GIFs, text designs, the shot counter,
Forehead, Spin the Bottle, the clock, the button and the gyro.

## Installing one

**From the app:** plug the screen into the phone and send anything over USB. The app carries
these builds (a copy in `public/firmware/esper-1.9-wifi/`, checked against this folder by
`src/flash/firmwareFiles.test.ts`) and the website's own. It installs the kind the screen runs:
one with Wi-Fi gets this build again, a website player gets the website's, and a screen that
says neither (a new board) gets this build. Then it asks for your Wi-Fi over USB.

**From a computer:** the website only installs its own builds, so use **esptool**, Espressif's
flashing tool:

1. Get esptool: `python -m pip install esptool`. On the Windows PC, ESP-IDF's Python already has
   it (esptool 5.7):
   `E:\dev\.espressif\python_env\idf6.1_py3.11_env\Scripts\python.exe -m esptool`.
2. Plug the board in and find its port. On Windows, look in Device Manager → Ports (COM & LPT):
   `Silicon Labs CP210x` for the 38-pin DevKit, `USB-SERIAL CH340` for the 30-pin one, and
   `USB Serial Device` for the C3. On a Mac it's `/dev/cu.usbserial-…`, or `/dev/cu.usbmodem…`
   for the C3.
3. In the board's folder here, with your port in place of `COM5`:

   DevKit, 38-pin or 30-pin:

   ```powershell
   python -m esptool --chip esp32 --port COM5 write-flash 0x1000 bootloader.bin 0x8000 partition-table.bin 0xe000 ota_data_initial.bin 0x10000 esper_player.bin
   ```

   ESP32-C3 Super Mini (its bootloader goes at 0, not 0x1000):

   ```powershell
   python -m esptool --chip esp32c3 --port COM5 write-flash 0x0 bootloader.bin 0x8000 partition-table.bin 0xe000 ota_data_initial.bin 0x10000 esper_player.bin
   ```

   esptool older than 5 spells it `write_flash`. If it can't connect to a DevKit, hold **BOOT**,
   tap **EN**, release **BOOT** and try again. If it can't connect to a C3, hold **BOOT** while
   plugging it in.
4. The screen restarts with the new player. Pictures already on it stay, and so do its saved
   settings, because only the start of the flash is written. A screen that had an older player
   with Wi-Fi (like `esper-49f5c0`'s 1.4.0) should still have its Wi-Fi details, kept by ESP-IDF's
   Wi-Fi driver, and join that Wi-Fi again. Otherwise it opens its `ESPER-XXXXXX` hotspot: give it
   your Wi-Fi from the app's set-up (or over USB from the app), and from then on the app finds it on your
   Wi-Fi.

To go back to the website's player, install it from the website as usual. That puts the
website's layout back too.

## Checked, and not

- Built on the Windows PC with ESP-IDF v6.1, the version the website's players were built with.
- The same setup rebuilds the website's own 1.23.0 player. Built with the website's settings
  (Wi-Fi off) for the 30-pin DevKit, it matched the published file in every byte except 78: the
  build's version label (`60001cd-dirty` there, `3d72f51` here), the ELF hash and the image's
  checksums. The bootloader, partition table and `ota_data_initial.bin` matched exactly.
- These builds' bootloaders and `ota_data_initial.bin` are byte for byte the website's, for all
  three boards. The partition table reads back as the layout above.
- In each player: Wi-Fi on and the Link off (in its settings, and its strings: the Wi-Fi routes
  `/info`, `/media`, `/log`, `/setup`, `/scan`, `/status` are in, and the "Wi-Fi off" and Link
  lines aren't), its own board, and player 1.23.0.
- **The C3 Super Mini build without the QR code ran on a real C3** (7 Dec, on the Windows PC): it
  starts, opens its hotspot, shows the test card, takes Wi-Fi details and fails cleanly on a
  network that isn't there (`scripts\usb-test.cmd`), and with the 10 dBm cap its hotspot is on the
  air at about -65 dBm, seen in the PC's own Wi-Fi scan. That player's SHA-256 was
  `417e8345…7129e65`.
- **With the QR code** (`setup-qr-code.patch`), all three build with no warnings, and the patch
  applies to the website at 3d72f51. Their players' SHA-256s are in `SHA256SUMS`.
- **The C3 build with the QR code (before the "For SetUp" header) ran on a real C3** (7 Dec, on the Windows PC; player SHA-256
  `f037afd8…f83c5df5`). Wiped (`scripts\usb-test.cmd -Fresh`), it shows the test card, opens
  `ESPER-118AC0` and, 0.4 s later, draws the QR code. The code it logged is the one `uqr` makes
  for `WIFI:T:nopass;S:ESPER-118AC0;;`, module for module, and with the same mask
  (`src/flash/setupQr.test.ts` keeps that line).
- **With the "For SetUp" header** (the builds here now), all three build with no warnings, and
  the header leaves the code itself as it was (the same rows for the same name). This build hasn't
  been on a board yet.
- **The two DevKit builds haven't run on a board yet**, so their first install is also their
  first test.

## Building them again

On Windows, with ESP-IDF v6.1 and a checkout of the website (the top of the script says how):

```powershell
powershell -ExecutionPolicy Bypass -File firmware\build-wifi-players.ps1
```

It copies the website's firmware folder to `E:\dev\build\esper-wifi\source`, applies
`patches\*.patch` there, builds all three, rewrites `esper-1.9-wifi\` and `SHA256SUMS`, and
leaves the website checkout as it was. Copy the new builds to `public/firmware/esper-1.9-wifi/` too (without
`SHA256SUMS`); `npm test` fails until the two match. A board with its own `sdkconfig.wifi.<board>` (only `c3-mini` so far) gets
it on top, and the script stops if any of its settings didn't make it into the build. Keep this
folder the same in the Android and iPhone repos.
