# Kybernetics for Android

The [Kybernetics](https://kybernetics.vercel.app) website as an Android app, in the same design
(the paper grid, DM Sans and Instrument Serif, the index / show / play / link dock, light and dark
mode). It finds your screen on your Wi-Fi, sets up its Wi-Fi, sends pictures, signs and games to
it, and shows its log. **Everything is over Wi-Fi: there is no USB at all.** Installing or
updating a screen's player stays on the website, over USB.

- **Download:** [`builds/Kybernetics-0.2.0-android.apk`](builds/) (arm64-v8a for phones and
  x86_64 for emulators), also on the [Releases](../../releases) page with its SHA-256. It
  installs over ESPER Magician 0.1.0 (same package and signing key), keeping your uploads.
- **Testing, live:** your phone, your real screen and your real Wi-Fi, with the screen started
  fresh every time from Windows over USB: [TESTING.md](TESTING.md). Nothing is mocked.
- **Set-up comes first.** Until a screen answers on your Wi-Fi, the app shows only its set-up:
  plug the screen in, join its `ESPER-XXXXXX` hotspot (on Android 10 and newer the app finds
  it in the phone's own Wi-Fi scan and joins it itself), pick your home Wi-Fi, then the app finds
  the screen there. link → setup → **Start set-up** goes through it again.
- The iPhone app is a separate repo, `kybernetics-ios`, with the same page code inside. The Mac
  app (`esper-magician-macos`) stays at 0.1.0 with the old design.

## Your screen's player decides what it can take

The app talks to the player (the screen's firmware) through its Wi-Fi web server. On the
website, players from **1.6.1 on are built with Wi-Fi off**: the radio is used for the Link
between boards instead, and the two can't be on together. A player built with Wi-Fi on
(`CONFIG_ESPER_WIFI=y`) has the Link off.

| What you send | Needs a player built with Wi-Fi, version |
| --- | --- |
| Pictures and GIFs, the callout | any (1.0.0 on) |
| Text designs (signs) | 1.6.0 or newer |
| Shot counter | 1.7.0 or newer |
| Forehead | 1.13.0 or newer, on a board with the gyro |
| Spin the Bottle | 1.17.0 or newer, on a board with the gyro |

The app reads the player's version (`GET /info`) before every send and, if it's too old, says
so instead of sending. Your test screen (`esper-49f5c0`) runs **1.4.0**, so today it takes
pictures, GIFs and the callout. For the rest it needs a newer player built with Wi-Fi on. The
website doesn't publish one, so [`firmware/`](firmware/) has the website's newest player, 1.23.0,
built with Wi-Fi on for each board it builds for (the 38-pin and 30-pin DevKits and the ESP32-C3
Super Mini). Installing one takes USB, from a computer; `firmware/README.md` says how.

## What it does

The website's pages, over Wi-Fi:

- **index:** the home page with the keychain, the slides and the cards.
- **show → Pictures:** your uploads (kept on the phone), crop and turn, compression with
  MozJPEG (jSquash) for pictures and gifuct-js + gifenc for GIFs.
- **show → Screens:** the callout (your name, a short description and a QR code).
- **show → Text:** sign designs, drawn by the screen itself (media kind 3).
- **play → Shots:** the shot counter (kind 4). The count on the page follows the screen's log.
- **play → Forehead:** the guessing game, with the website's decks (kind 7).
- **play → Bottle:** Spin the Bottle, with its decks (kind 8).
- **Brightness** on every page that sends, as on the website (it travels in the media header).
- **Send to several screens at once:** the app keeps every screen you've used (up to 8). Tick
  more than one under **Send to** on any page and it sends to each over Wi-Fi in turn, then says
  which ones took it.

And three pages where the website has Boards and Proximity, under **link**:

- **link → screen:** find your screen by **Bonjour** (the app lists the screens on your Wi-Fi by
  itself), by its Wi-Fi name (`ESPER-49F5C0`), its `.local` name (`esper-49f5c0.local`), an IP
  address, or a `?screen=` link from the screen's setup page. Each is checked with `GET /info`
  before it's used. The screens you've used are listed here too.
- **link → setup:** set up a screen's Wi-Fi from its `ESPER-XXXXXX` hotspot: the app asks the
  screen to scan (`GET /scan`), sends your Wi-Fi name and password (`POST /wifi`) and follows how
  it goes (`GET /status`), with the screen's reason if it fails.
- **link → logs:** the screen's own log (`GET /log` every second, with a Wi-Fi-lines view),
  **What the screen reported** (the checks from its log lines, "What your screen would show"),
  and the **App log** (every request with status, bytes, time or error; Bonjour; Wi-Fi changes).
  Copy, Export (to `Download/Kybernetics/`) and Share for both.

### Left out, because they need USB

- **Installing or updating a player**, and the board picker (Web Serial, esptool-js, Improv).
- **The digital clock** (show → Screens): the screen only learns the time over USB, or from a
  board linked to it over USB. Sent over Wi-Fi it would wait for the time for ever.
- **Proximity** and **Boards** (link): they work through the radio Link between boards, which is
  off in a player built with Wi-Fi, and pairing a C3 with a DevKit is done over USB. A Wi-Fi
  player refuses a proximity design. Sending to several boards through a hub is replaced by
  sending to each screen over Wi-Fi.
- **Live controls over USB:** the website's buttons that change a shot counter or spin the
  bottle while the board is plugged in. Over Wi-Fi the app sends the game, and the screen's own
  button and gyro play it.

### How it differs from the website

- **Native HTTP:** every request to the screen goes through the app's Rust code
  ([`src-tauri/src/http.rs`](src-tauri/src/http.rs)), not the webview's `fetch`, so there are no
  https-to-http or CORS blocks, and none of the website's Local Network Access pop-ups.
- **`.local` names** are looked up with mDNS by the app itself (Android usually can't).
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
  for location"; asked for from link → setup, for joining the hotspot from the app later; not
  used yet), and `ACCESS_LOCAL_NETWORK`.
- **Local network permission (Android 17).** Android 17 silently drops an app's connections to
  local addresses (the screen, its hotspot) unless the app holds `ACCESS_LOCAL_NETWORK`, part
  of the **Nearby devices** permission. From 0.2.1 the app asks for it at start
  (`MainActivity.kt`). If it's refused, the App log says so and where to allow it. 0.2.0 doesn't
  ask, so it can't reach a screen on Android 17.
- **Plain http** (`res/xml/network_security_config.xml`): allowed, because the screen has no
  https and its address on a home network can be any private address.
- **`window.EsperAndroid`**: a small bridge from the page to Kotlin for the above, Wi-Fi
  settings, saving logs to Downloads, the clipboard and sharing.

Joining the screen's hotspot from inside the app isn't built yet: you join it in Android's Wi-Fi
settings (link → setup has a button for that).

## Install

On a phone: open the APK, allow your browser or file app to **install unknown apps**, and tap
**Install** (Play Protect may ask you to confirm: **More details → Install anyway**). Or use
`adb install -r builds/Kybernetics-0.2.0-android.apk`. Android 7.0 (API 24) or newer.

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

- **Removed** (USB and Link): `src/flash/usb.ts`, `improv.ts`, `firmware.ts`, `md5.ts`,
  `src/boards.ts`, `src/link/`, `src/near/`, `src/components/boards/`,
  `src/components/near/`, `public/firmware/`, and the digital clock from `src/examples.ts`.
- **Rewritten:** `src/App.tsx`, `src/route.ts` (the link pages), `src/features.ts`,
  `src/flash/useFlash.ts`, `wifi.ts` (native HTTP, the player check), `copy.ts`, `serialLog.ts`,
  `src/components/FlashPanel.tsx` and `SerialPanel.tsx`, and the play pages' send and log parts.
- **New:** `src/native/` (Rust, Android and iOS calls, Bonjour, the app log, the screen's
  hotspot on Android), `src/flash/setup.ts` (hotspot setup), `src/flash/screens.ts` (screens
  you've used, Send to), `src/components/app/` (the link pages), `src/components/onboarding/`
  and `src/onboarding.ts` (set-up first), `src-tauri/`, `firmware/` (the Wi-Fi player builds)
  and `tools/usb-test/`.
- Everything else (the design, examples, uploads, crop, compression, the media formats, the
  text designs and games) is the website's, unchanged.

The tests are the website's too, changed to match. The ones that compare the TypeScript with the
firmware's C code are skipped here, because the firmware's source isn't in this repo (only its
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
src/                       the page (React 19 + TypeScript), mostly the website's
  native/                  Rust, Android and iOS calls: http.ts, discovery.ts, android.ts, hotspot.ts, appLog.ts, files.ts
  flash/                   the screen: wifi.ts (its routes), setup.ts, screens.ts, useFlash.ts, serialLog.ts
  components/onboarding/   set-up, shown before anything else until a screen answers
  components/app/          the link pages: screen, setup, logs
src-tauri/                 the Rust side (Tauri 2): http.rs, discovery.rs, files.rs
  gen/android/             the Android project: MainActivity.kt, AndroidManifest.xml, network config, signing
firmware/                  the 1.23.0 player built with Wi-Fi on, per board, and how it's built
tools/usb-test/            the USB test: usb_test.py, wifi-scan.ps1
scripts/build-android.sh   build the APK (Mac)
scripts/build-android.cmd  build the APK (Windows; runs build-android.ps1, see WINDOWS.md)
scripts/dev-shell.cmd      a Windows PowerShell with Node, Rust, Java, adb and the emulator on PATH
builds/                    the built APK and its SHA-256
```

## Licence

MIT, like the website. See [LICENSE](LICENSE).
