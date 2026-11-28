# ESPER Magician for Android

The [ESPER Magician](https://esper-magician.vercel.app) website as an Android app, for screens
that already have the ESPER firmware. It finds your screen on your Wi-Fi, sets up its Wi-Fi,
sends pictures and GIFs to it, and shows its log. **Everything is over Wi-Fi: there is no USB at
all.** Installing or repairing the firmware over USB stays on the website.

- **Download:** [`builds/ESPER-Magician-0.1.0-android.apk`](builds/) (arm64-v8a for phones and
  x86_64 for emulators), also on the [Releases](../../releases) page with its SHA-256.
- **Testing step by step** in the Android Emulator on your Mac, with a mock screen:
  [TESTING.md](TESTING.md).
- The Mac app is a separate repo, `esper-magician-macos`, with the same code inside.

## What it does

Everything the website does, except USB:

- **Find your screen** by its Wi-Fi name (`ESPER-49F5C0`), its `.local` name
  (`esper-49f5c0.local`), an IP address, or a `?screen=` link from the screen's setup page.
  The app checks `GET /info` before using it.
- **Bonjour discovery:** lists the screens on your Wi-Fi by itself. It browses `_http._tcp`,
  keeps hosts named `esper-…`, and checks each with `GET /info`.
- **Wi-Fi setup from the app:** join the screen's `ESPER-XXXXXX` hotspot in Android's Wi-Fi
  settings (the app has a button for it), then the app asks the screen to scan (`GET /scan`),
  sends your Wi-Fi name and password (`POST /wifi`) and follows how it goes (`GET /status`),
  with the screen's reason if it fails.
- **Pictures:** the website's examples, your uploads (kept on the phone in the app's IndexedDB),
  crop and rotate, and compression with MozJPEG (jSquash) for pictures and gifuct-js + gifenc
  in a Web Worker for GIFs.
- **Send over Wi-Fi** (`POST /media`), with a progress bar. The screen answers OK only if the
  CRC-32 matches.
- **Badges:** **On the screen** only for what the screen holds, confirmed by its CRC; a yellow
  **Selected** for the item to send next.
- **Logs, always on screen:** the screen's own log (`GET /log` every second, with a Wi-Fi-lines
  view), **Checks** ("What your screen would show" and the checks from its log lines), and the
  **App log** (every request with status, bytes, time or error; Bonjour; Wi-Fi changes). Copy,
  Export (to Downloads) and Share for both logs.

### How it differs from the website

- **No USB:** no Web Serial, esptool-js, Improv Serial, USB log or board picker.
- **Native HTTP:** every request to the screen goes through the app's Rust code
  ([`src-tauri/src/http.rs`](src-tauri/src/http.rs)), not the webview's `fetch`, so there are no
  https-to-http or CORS blocks; the website's Local Network Access path and pop-up are gone.
- **`.local` names** are looked up with mDNS by the app itself (Android usually can't).
- The board check reads "Built for the devkit-30 board" (what the screen reports).
- The screen log keeps trying every 5 seconds when the screen stops answering, and says when it
  restarted.

### Android specifics

All in [`src-tauri/gen/android/app/src/main/`](src-tauri/gen/android/app/src/main/):

- **Wi-Fi without internet.** When the phone joins the screen's hotspot, Android keeps mobile
  data as the way to the internet and would send requests for `192.168.4.1` there. The app
  binds itself to the Wi-Fi network (`bindProcessToNetwork`, in `MainActivity.kt`) whenever
  Wi-Fi is up, so its requests, Rust's included, go over Wi-Fi. The App log shows it.
- **Multicast lock.** Android drops mDNS (Bonjour) packets unless an app holds a
  `MulticastLock`. The app holds one while it is in front.
- **Permissions** (`AndroidManifest.xml`): `INTERNET`, `ACCESS_NETWORK_STATE`,
  `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, and `NEARBY_WIFI_DEVICES` (marked "never
  for location"; the app can ask for it from the Wi-Fi setup tab, for joining the hotspot from
  the app later; not used yet).
- **Plain http** (`res/xml/network_security_config.xml`): allowed, because the screen has no
  https and its address on a home network can be any private address, which the config can't
  list. The app's own requests go through Rust, which Android's config doesn't govern; the file
  covers the webview and Kotlin.
- **`window.EsperAndroid`**: a small bridge from the page to Kotlin for the above, Wi-Fi
  settings, saving logs to Downloads, the clipboard and sharing.

Automatic joining of the screen's hotspot from inside the app isn't built yet.

## Install

On a phone: open the APK, allow your browser or file app to **install unknown apps**, and tap
**Install** (Play Protect may ask you to confirm: **More details → Install anyway**). Or use
`adb install -r builds/ESPER-Magician-0.1.0-android.apk`. Android 7.0 (API 24) or newer.

**Google's developer verification.** Since 30 September 2026, in Brazil, Indonesia, Singapore
and Thailand, apps installed from the participating app stores must come from a registered
developer; `adb` installs and Android's "advanced flow" for unverified apps still work there.
Google plans to extend it to every install source in every country during 2027, with free
"limited distribution" accounts for hobbyists to share an app with a small number of devices.
This APK isn't registered. See <https://developer.android.com/developer-verification>.

## Where this code came from

The page code (`src/`, `public/examples/`, the build config) comes from
[`0xMeePok/esper-magician`](https://github.com/0xMeePok/esper-magician) at commit
**`0649293`** ("Read the screen's log over Wi-Fi", 27 Nov 2026), copied in (not a git subtree)
and then changed: the USB files are removed (`src/flash/usb.ts`, `improv.ts`, `firmware.ts`,
`md5.ts`, `src/boards.ts`, `public/firmware/`); `src/App.tsx`, `src/flash/useFlash.ts`,
`wifi.ts`, `copy.ts`, `src/components/FlashPanel.tsx` and `SerialPanel.tsx` are rewritten;
`src/native/`, `src/flash/setup.ts`, the new panels, `src-tauri/` and `tools/mock-screen/` are
new; everything else (examples, uploads, crop, compression, the media header) is unchanged.

**To sync later**, see what changed on the website since then:

```bash
git -C ~/Desktop/Repos/esper-magician diff 0649293..origin/main -- src public/examples
```

Copy changes to the unchanged files as they are, merge the rest by hand, then update the commit
above. `src/` and `src-tauri/src/` are the same as in `esper-magician-macos`: keep them in step.

## Build it yourself

You need:

- **Android Studio** (for the SDK), plus the **NDK**: in Android Studio, **Settings → Languages
  & Frameworks → Android SDK → SDK Tools → NDK (Side by side)**. Built here with NDK r29.
- **JDK 21** (Android Studio's own works: `/Applications/Android Studio.app/Contents/jbr/Contents/Home`).
- Node.js 20 or newer.
- Rust through **rustup** (<https://rustup.rs>). `rust-toolchain.toml` pins Rust 1.100.0 and
  the Android targets; Homebrew's Rust can't build for Android, so put `~/.cargo/bin` first in
  your `PATH` (the build script does).

Then:

```bash
scripts/build-android.sh
```

It runs the tests and builds `ESPER-Magician-<version>-android.apk` (arm64-v8a and x86_64) into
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

## The mock screen and the smoke test

[`tools/mock-screen/mock_screen.py`](tools/mock-screen/mock_screen.py) stands in for a screen
(Python 3, nothing else): `/info`, `/media` with the firmware's header and CRC-32 checks, `/log`,
`/scan`, `/wifi`, `/status`. In the emulator your Mac is `10.0.2.2`.

The app can press its own buttons for a quick check of a build (it does nothing unless asked):

```bash
adb shell am start -S -n io.github.espermagician/.MainActivity --es autotest '{"screen":"10.0.2.2","send":["photo-frame"]}'
```

Results are `autotest: …` lines in the App log and `adb logcat`. See
[`src/native/autotest.ts`](src/native/autotest.ts) and TESTING.md.

## Project layout

```
src/                       the page (React 19 + TypeScript), mostly from the website
  native/                  talking to Rust and Android: http.ts, discovery.ts, android.ts, appLog.ts, files.ts
  flash/                   the screen: wifi.ts (its routes), setup.ts (hotspot setup), useFlash.ts, serialLog.ts
src-tauri/                 the Rust side (Tauri 2): http.rs, discovery.rs, files.rs
  gen/android/             the Android project: MainActivity.kt, AndroidManifest.xml, network config, signing
tools/mock-screen/         the mock screen
scripts/build-android.sh   build the APK
builds/                    the built APK and its SHA-256
```

## Licence

MIT, like the website. See [LICENSE](LICENSE).
