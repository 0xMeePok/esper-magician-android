# Kybernetics for Android

The [Kybernetics](https://kybernetics.vercel.app) website as an Android app: the same pages, the
same design (the paper grid, DM Sans and Instrument Serif, the index / show / play / link dock,
light and dark mode) and the same features. Only some wording differs ("this app" and "this
phone" where the website says "this site" and "Chrome"). **Wi-Fi first, USB as the fallback:**
every send can go over the screen's own Wi-Fi, or over USB to a screen plugged into the phone,
which also installs its player.

- **Download:** [`builds/`](builds/) (arm64-v8a for phones and x86_64 for emulators), also on
  the [Releases](../../releases) page with its SHA-256. It installs over ESPER Magician 0.1.0
  (same package and signing key), keeping your uploads.
- **Testing, live:** your phone, your real screen and your real Wi-Fi, with the screen started
  fresh every time from Windows over USB: [TESTING.md](TESTING.md). Nothing is mocked.
- **Set-up comes first.** Until a screen answers, or you say it's plugged into the phone, the app
  shows only its set-up: plug the screen in, join its own `ESPER-XXXXXX` Wi-Fi with the password
  it shows (on Android 10 and newer the app finds it in the phone's Wi-Fi scan and joins it
  itself; any phone's camera joins it from the QR code on the screen), and the app connects to
  it at `192.168.4.1`. Set-up never puts the screen on another network: that is the **Boards**
  page, as on the website. To go through set-up again, tap the plug at the top right of any
  page; **back to the app** leaves it unfinished, as things were.
- The iPhone app is a separate repo, `kybernetics-ios`, with the same page code inside. iPhones
  can't talk to USB serial devices, so it stays Wi-Fi only. The Mac app (`esper-magician-macos`)
  stays at 0.1.0 with the old design.

## The player

Every screen gets the website's own player (1.24.0, `public/firmware/esper-1.9/`, one per board,
byte for byte the website's, signed by the website). It always runs its own Wi-Fi,
`ESPER-XXXXXX`, with a 12-digit password it keeps, and its radio Link between boards stays on.

- **A new screen** shows its join card: the Wi-Fi's name, its password and a QR code that joins
  it (`WIFI:T:WPA;S:…;P:…;;`), until something is sent to it. Over USB it also tells the app its
  name and password (`wifi?` → `wifi: @own NAME PASSWORD`), and the app shows them after a USB
  install.
- **Sends over Wi-Fi** go to it at `http://192.168.4.1/` while the phone is on its Wi-Fi
  (`src/flash/screenWifi.ts`): `GET /info`, `POST /media`, `POST /serial`, its log at `GET /log`.
- **Updates over Wi-Fi** (the **Update** page, and per board on **Boards**): the app downloads
  the signed player while the phone has internet, then sends it with its signature
  (`POST /update?board=…&sig=…`). The screen checks the ECDSA P-256 signature and refuses a
  player for another board or an older version.
- **Screens on one network together** is only on **Boards**: there a screen is told a network
  to join (`POST /network`) and is reached at its address on it.

A screen with a player from before 1.24.0 has no Wi-Fi of its own: plug it in and send over USB
once.

## What it does

Every page of the website, as the website has them (its older home-network mode, `VITE_WIFI`,
stays off, as on the website):

- **index:** the home page with the keychain, the slides and the cards.
- **show → Pictures:** your uploads (kept on the phone), crop and turn, compression with
  MozJPEG (jSquash) for pictures and gifuct-js + gifenc for GIFs.
- **show → Screens:** the digital clock (the app sets its time over USB when the screen asks)
  and the callout (your name, a short description and a QR code).
- **show → Text:** sign designs, drawn by the screen itself.
- **play → Shots, Forehead, Bottle:** the shot counter and the two games, with the live controls
  over USB while the screen is plugged in.
- **link → Boards, Proximity and Update:** boards linked by radio to the one plugged in, sending
  through it to them, putting screens on one Wi-Fi network, the proximity screens, and updating
  a screen's player over Wi-Fi or USB.
- **Brightness** on every page that sends, and the screen's serial output and what it reported.

Each send panel has **Send over Wi-Fi** (to the screen whose Wi-Fi the phone is on, after
**Connect**) and **Send over USB** (the screen plugged into the phone; the first time, Android
asks whether the app may use it). If Wi-Fi can't reach the screen, the panel says to plug it in
and send over USB.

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
  https-to-http or CORS blocks. The website opens a tab on the screen's own page and talks to it
  through that; the app makes the same calls itself (`src/flash/screenWifi.ts`).
- **Joining the screen's Wi-Fi from the app** (Android 10 and newer): set-up lists `ESPER-…`
  networks from the phone's Wi-Fi scan and joins the one picked, with its password
  (`src/native/hotspot.ts`, `MainActivity.kt`).

### Android specifics

All in [`src-tauri/gen/android/app/src/main/`](src-tauri/gen/android/app/src/main/):

- **Wi-Fi without internet.** When the phone joins the screen's own Wi-Fi, Android keeps mobile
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
  joining the screen's Wi-Fi), location before Android 13 for the same, and
  `ACCESS_LOCAL_NETWORK`. USB needs no permission in the manifest: Android asks per device.
- **Local network permission (Android 17).** Android 17 silently drops an app's connections to
  local addresses (the screen, at `192.168.4.1` or on a shared network) unless the app holds `ACCESS_LOCAL_NETWORK`, part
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
commit **`f4d7bfe`** (7 Dec 2026), copied in (not a git subtree) and then changed:

- **Changed, under the pages:** `src/flash/screenWifi.ts` (the app makes the screen's calls
  itself, through native HTTP, instead of through a tab on the screen's page), `src/flash/wifi.ts`
  (native HTTP; the older home-network mode, off), `useFlash.ts` (`flashDriver()` for set-up),
  `serialLog.ts` (it also knows the Forehead and Spin the Bottle lines). `features.ts` is the
  website's.
- **Wording only:** `copy.ts` and a few other strings say "this app" and "this phone".
- **Added to the website's:** `App.tsx` (set-up first) and `main.tsx` (USB on Android).
- **New:** `src/native/` (Rust, Android and iOS calls, USB, the app log, joining the screen's
  Wi-Fi on Android), `src/flash/setupQr.ts` (the join card's QR code, for set-up's picture of
  it), `src/components/onboarding/` and `src/onboarding.ts` (set-up first), `src-tauri/` and
  `tools/usb-test/`.
- Everything else (the design, examples, uploads, crop, compression, the media formats, the
  text designs and games) is the website's, unchanged.

The tests are the website's too, with the app's wording. The ones that compare the TypeScript with
the firmware's C code are skipped here, because the firmware's source isn't in this repo (only the
website's builds, in `public/firmware/`).

**To sync later**, see what changed on the website since then:

```bash
git -C ~/Desktop/Repos/esper-magician diff f4d7bfe..origin/main -- src public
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
([TESTING.md](TESTING.md)).

[`scripts\usb-test.cmd`](scripts/usb-test.ps1) (`tools/usb-test/`) was written for the players
before 1.24.0, which opened an open set-up hotspot and joined a home Wi-Fi over Improv. It
doesn't know the 1.24.0 player's own Wi-Fi yet; `-Watch` (the screen's log, live) and
`-Restore` still work.

`npm test` runs the unit tests on the computer. They use stand-ins for the screen and for
Android, since neither is there; none of that is built into the APK.

## Project layout

```
src/                       the page (React 19 + TypeScript), the website's
  native/                  Rust, Android and iOS calls: http.ts, android.ts, webSerial.ts (USB), hotspot.ts, appLog.ts, files.ts
  flash/                   the screen: screenWifi.ts (over its own Wi-Fi), wifiUpdate.ts, usb.ts, firmware.ts, setupQr.ts, useFlash.ts
  components/onboarding/   set-up, shown before anything else until a screen answers
public/firmware/           the website's signed player for each board: esper-1.9
src-tauri/                 the Rust side (Tauri 2): http.rs, discovery.rs, files.rs
  gen/android/             the Android project: MainActivity.kt, UsbSerial.kt, AndroidManifest.xml, network config, signing
tools/usb-test/            the USB test: usb_test.py, wifi-scan.ps1
scripts/build-android.sh   build the APK (Mac)
scripts/build-android.cmd  build the APK (Windows; runs build-android.ps1, see WINDOWS.md)
scripts/dev-shell.cmd      a Windows PowerShell with Node, Rust, Java, adb and the emulator on PATH
builds/                    the built APK and its SHA-256
```

## Licence

MIT, like the website. See [LICENSE](LICENSE).
