# Kybernetics for Android

The [Kybernetics](https://kybernetics.vercel.app) website as an Android app: the same pages, the
same design (the paper grid, DM Sans and Instrument Serif, the index / show / play / link dock,
light and dark mode) and the same features. Only some wording differs ("this app" and "this
phone" where the website says "this site" and "Chrome"). **Wi-Fi first, USB as the fallback:**
every send can go over Wi-Fi to a screen on your Wi-Fi, or over USB to a screen plugged into the
phone, which also installs its player.

- **Download:** [`builds/`](builds/) (arm64-v8a for phones and x86_64 for emulators), also on
  the [Releases](../../releases) page with its SHA-256. It installs over ESPER Magician 0.1.0
  (same package and signing key), keeping your uploads.
- **Testing, live:** your phone, your real screen and your real Wi-Fi, with the screen started
  fresh every time from Windows over USB: [TESTING.md](TESTING.md). Nothing is mocked.
- **Set-up comes first.** Until a screen answers on your Wi-Fi, or you say it's plugged into the
  phone, the app shows only its set-up: plug the screen in, join its `ESPER-XXXXXX` hotspot (on
  Android 10 and newer the app finds it in the phone's own Wi-Fi scan and joins it itself; any
  phone's camera joins it from the QR code the screen shows), pick your home Wi-Fi, then the app
  finds the screen there. To go through it again, tap the plug at the top right of any page;
  **back to the app** leaves it unfinished, as things were.
- The iPhone app is a separate repo, `kybernetics-ios`, with the same page code inside. iPhones
  can't talk to USB serial devices, so it stays Wi-Fi only. The Mac app (`esper-magician-macos`)
  stays at 0.1.0 with the old design.

## Two players, and which one a screen gets

A screen's player (its firmware) comes in two kinds, and the radio can do only one of their jobs:

- **The website's player** (1.23.0, `public/firmware/esper-1.9/`): Wi-Fi off, the radio Link
  between boards on. It takes everything over USB, and its Link runs Boards and Proximity.
- **The same player with Wi-Fi on** (`firmware/esper-1.9-wifi/`, built here, copied to
  `public/firmware/esper-1.9-wifi/`): it joins your Wi-Fi, takes sends over Wi-Fi and keeps its
  log for the app, and opens its `ESPER-XXXXXX` hotspot when it has no Wi-Fi. While the hotspot
  is on and nothing has been sent to it, it shows a QR code that joins the hotspot, in place of
  the colour test card (this app's one change to the website's source, `firmware/patches/`). No
  Link.

**A USB send puts back the kind the screen already runs.** Before writing, the app restarts the
screen and reads its start-up log: the website's player says `Wi-Fi off in this build`, one with
Wi-Fi talks about its Wi-Fi (`no Wi-Fi saved yet`, `joining saved Wi-Fi`). A screen that says
neither (a new board, other firmware) gets the player with Wi-Fi on. Then, as on the website
with its Wi-Fi switch on, a Wi-Fi player is asked for your Wi-Fi over USB (Improv) and is sent to
over Wi-Fi from then on. A website player is told it changes over USB.

Over Wi-Fi the app reads the player's version (`GET /info`) before every send and says so if it's
too old for what you send:

| What you send | Needs a player built with Wi-Fi, version |
| --- | --- |
| Pictures and GIFs, the callout | any (1.0.0 on) |
| Text designs (signs) | 1.6.0 or newer |
| Shot counter | 1.7.0 or newer |
| Forehead | 1.13.0 or newer, on a board with the gyro |
| Spin the Bottle | 1.17.0 or newer, on a board with the gyro |

## What it does

Every page of the website, as the website has them with its Wi-Fi switch on (`VITE_WIFI=true`,
in `.env.production`):

- **index:** the home page with the keychain, the slides and the cards.
- **show → Pictures:** your uploads (kept on the phone), crop and turn, compression with
  MozJPEG (jSquash) for pictures and gifuct-js + gifenc for GIFs.
- **show → Screens:** the digital clock (the app sets its time over USB when the screen asks)
  and the callout (your name, a short description and a QR code).
- **show → Text:** sign designs, drawn by the screen itself.
- **play → Shots, Forehead, Bottle:** the shot counter and the two games, with the live controls
  over USB while the screen is plugged in.
- **link → Boards and Proximity:** boards linked by radio to the one plugged in, sending through
  it to them, updating their players, and the proximity screens (the website's player only).
- **Brightness** on every page that sends, and the screen's serial output and what it reported.

Each send panel has **Send over Wi-Fi** (to the screen it found, by name, address or Bonjour) and
**Send over USB** (the screen plugged into the phone; the first time, Android asks whether the app
may use it). If Wi-Fi can't reach the screen, the panel says to plug it in and send over USB.

### How it differs from the website, under the pages

- **USB:** Android has no Web Serial, so the app gives the page `navigator.serial` itself
  ([`src/native/webSerial.ts`](src/native/webSerial.ts)), from Android's USB host and
  [usb-serial-for-android](https://github.com/mik3y/usb-serial-for-android) (MIT) in
  [`UsbSerial.kt`](src-tauri/gen/android/app/src/main/java/io/github/espermagician/UsbSerial.kt):
  the DevKits' CP2102 and CH340, FTDI, and the C3's own USB. The website's USB code (esptool-js,
  Improv, the Link) runs on it unchanged. A phone needs USB host (most do) and often a USB-C OTG
  adapter.
- **Native HTTP:** every request to the screen goes through the app's Rust code
  ([`src-tauri/src/http.rs`](src-tauri/src/http.rs)), not the webview's `fetch`, so there are no
  https-to-http or CORS blocks, and none of the website's Local Network Access pop-ups. The
  website's "send through the screen's page" button is **Try Wi-Fi again** here.
- **`.local` names** are looked up with mDNS by the app itself (Android usually can't), and
  set-up can find screens by **Bonjour**.
- The two players and the start-up log check above (`src/flash/playerKind.ts`).

### Android specifics

All in [`src-tauri/gen/android/app/src/main/`](src-tauri/gen/android/app/src/main/):

- **Wi-Fi without internet.** When the phone joins the screen's hotspot, Android keeps mobile
  data as the way to the internet and would send requests for `192.168.4.1` there. The app
  binds itself to the Wi-Fi network (`bindProcessToNetwork`, in `MainActivity.kt`) whenever
  Wi-Fi is up, so its requests, Rust's included, go over Wi-Fi.
- **Multicast lock.** Android drops mDNS (Bonjour) packets unless an app holds a
  `MulticastLock`. The app holds one while it is in front.
- **USB host** (`UsbSerial.kt`): lists the serial devices plugged in, shows a list when there's
  more than one, asks Android's own "allow access?" question, and reads and writes on threads of
  its own so the page never waits. `android.hardware.usb.host` is optional in the manifest, so
  phones without it still install the app and send over Wi-Fi.
- **Permissions** (`AndroidManifest.xml`): `INTERNET`, `ACCESS_NETWORK_STATE`,
  `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, `CHANGE_WIFI_STATE`,
  `CHANGE_NETWORK_STATE`, `NEARBY_WIFI_DEVICES` (marked "never for location"; for finding and
  joining the screen's hotspot), location before Android 13 for the same, and
  `ACCESS_LOCAL_NETWORK`. USB needs no permission in the manifest: Android asks per device.
- **Local network permission (Android 17).** Android 17 silently drops an app's connections to
  local addresses (the screen, its hotspot) unless the app holds `ACCESS_LOCAL_NETWORK`, part
  of the **Nearby devices** permission. The app asks for it at start (`MainActivity.kt`).
- **Plain http** (`res/xml/network_security_config.xml`): allowed, because the screen has no
  https and its address on a home network can be any private address.
- **`window.EsperAndroid`** and **`window.EsperUsb`**: small bridges from the page to Kotlin for
  the above.

## Install

On a phone: open the APK, allow your browser or file app to **install unknown apps**, and tap
**Install** (Play Protect may ask you to confirm: **More details → Install anyway**). Or use
`adb install -r builds/Kybernetics-<version>-android.apk`. Android 7.0 (API 24) or newer.

**Google's developer verification.** Since 30 September 2026, in Brazil, Indonesia, Singapore
and Thailand, apps installed from the participating app stores must come from a registered
developer; `adb` installs and Android's "advanced flow" for unverified apps still work there.
Google plans to extend it to every install source in every country during 2027, with free
"limited distribution" accounts for hobbyists to share an app with a small number of devices.
This APK isn't registered. See <https://developer.android.com/developer-verification>.

## Where this code came from

The page code (`src/`, `public/`, the build config) comes from the website,
[`0xMeePok/kybernetics`](https://github.com/0xMeePok/kybernetics) (it was `esper-magician`), at
commit **`3d72f51`** (4 Dec 2026), copied in (not a git subtree) and then changed:

- **Changed, under the pages:** `src/flash/wifi.ts` (native HTTP and the player check, with
  the website's function names), `useFlash.ts` (the start-up log check before a USB send, and the
  firmware it picks), `firmware.ts` (two players), `serialLog.ts` (it also knows the Forehead and
  Spin the Bottle lines), `features.ts` is the website's, switched on by `.env.production`.
- **Wording only:** `copy.ts` and a few other strings say "this app" and "this phone".
- **Added to the website's:** `App.tsx` (set-up first) and `main.tsx` (USB on Android).
- **New:** `src/native/` (Rust, Android and iOS calls, Bonjour, USB, the app log, the screen's
  hotspot on Android), `src/flash/setup.ts` (hotspot set-up), `src/flash/playerKind.ts`,
  `src/components/onboarding/` and `src/onboarding.ts` (set-up first), `src-tauri/`,
  `firmware/` and `public/firmware/esper-1.9-wifi/` (the Wi-Fi player builds) and
  `tools/usb-test/`.
- Everything else (the design, examples, uploads, crop, compression, the media formats, the
  text designs and games) is the website's, unchanged.

The tests are the website's too, with the app's wording. The ones that compare the TypeScript with
the firmware's C code are skipped here, because the firmware's source isn't in this repo (only its
Wi-Fi builds, in `firmware/`).

**To sync later**, see what changed on the website since then:

```bash
git -C ~/Desktop/Repos/esper-magician diff 3d72f51..origin/main -- src public
```

Copy changes to the unchanged files as they are, merge the rest by hand, then update the commit
above. `src/` is the same in `kybernetics-ios`: keep the two in step.

## Build it yourself

These steps are for a Mac. On Windows, see [WINDOWS.md](WINDOWS.md).

You need:

- **Android Studio** (for the SDK), plus the **NDK**: in Android Studio, **Settings → Languages
  & Frameworks → Android SDK → SDK Tools → NDK (Side by side)**. Built here with NDK r29.
- **JDK 21** (Android Studio's own works: `/Applications/Android Studio.app/Contents/jbr/Contents/Home`).
- **Node.js 22** or newer (the build script uses Homebrew's if yours is older).
- Rust through **rustup** (<https://rustup.rs>). `rust-toolchain.toml` pins Rust 1.100.0 and
  the Android targets; Homebrew's Rust can't build for Android, so `~/.cargo/bin` must come first
  in your `PATH` (the build script does that).

Then:

```bash
scripts/build-android.sh
```

It runs the tests and builds `Kybernetics-<version>-android.apk` (arm64-v8a and x86_64) into
`builds/`, with its `.sha256`.

### Signing

Release builds are signed with a keystore that is **not in this repo**. The build reads a
properties file, `~/.esper-magician/android-signing.properties` (or wherever
`ESPER_ANDROID_SIGNING` points), with `storeFile`, `storePassword`, `keyAlias` and
`keyPassword`. Without it the APK comes out unsigned. Back up the keystore and that file
somewhere safe: an update must be signed with the same key, or Android makes people uninstall
the old version first. To make a new one:

```bash
mkdir -p ~/.esper-magician && keytool -genkeypair -keystore ~/.esper-magician/android-release.jks -storetype PKCS12 -alias esper-magician -keyalg RSA -keysize 4096 -validity 10000
```

(then write the properties file with the passwords you chose, and `chmod 600` both).

The APK in `builds/` is signed with the certificate whose SHA-256 fingerprint is
`D3:31:0D:60:F6:4F:F2:48:53:84:88:6F:A5:B4:86:C3:D7:B3:99:75:7C:A9:D6:6C:AD:7F:7A:65:36:90:F0:74`.

## Testing with the real screen

There is no mock screen: every test of the app is on a real phone with a real screen
([TESTING.md](TESTING.md)). With the screen on USB to a Windows PC,
[`scripts\usb-test.cmd`](scripts/usb-test.ps1) starts it fresh each time:

- `-Fresh` backs up the screen's settings and picture, wipes them, restarts it as if new, and
  checks with the PC's own Wi-Fi (when it has an adapter) that its `ESPER-XXXXXX` hotspot is on
  the air, with its signal. Then go through set-up on the phone. `-Restore <folder>` puts the
  backup back; `-Watch` shows the screen's log live.
- With no switch it runs the screen's side of set-up by itself: fresh start, hotspot on the air,
  Wi-Fi details over USB (with `-Wifi "Your WiFi"` it asks for the password and joins for real),
  then puts everything back.

`npm test` runs the unit tests on the computer. They use stand-ins for the screen and for
Android, since neither is there; none of that is built into the APK.

## Project layout

```
src/                       the page (React 19 + TypeScript), the website's
  native/                  Rust, Android and iOS calls: http.ts, discovery.ts, android.ts, webSerial.ts (USB), hotspot.ts, appLog.ts, files.ts
  flash/                   the screen: wifi.ts (its routes), usb.ts, playerKind.ts, firmware.ts, setup.ts, useFlash.ts
  components/onboarding/   set-up, shown before anything else until a screen answers
public/firmware/           both players for each board: esper-1.9 (the website's) and esper-1.9-wifi
src-tauri/                 the Rust side (Tauri 2): http.rs, discovery.rs, files.rs
  gen/android/             the Android project: MainActivity.kt, UsbSerial.kt, AndroidManifest.xml, network config, signing
firmware/                  the 1.23.0 player built with Wi-Fi on, per board, and how it's built
tools/usb-test/            the USB test: usb_test.py, wifi-scan.ps1
scripts/build-android.sh   build the APK (Mac)
scripts/build-android.cmd  build the APK (Windows; runs build-android.ps1, see WINDOWS.md)
scripts/dev-shell.cmd      a Windows PowerShell with Node, Rust, Java, adb and the emulator on PATH
builds/                    the built APK and its SHA-256
```

## Licence

MIT, like the website. See [LICENSE](LICENSE).
