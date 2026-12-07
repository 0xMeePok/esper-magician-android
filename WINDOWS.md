# Carrying on from a Windows PC

On 5 December 2026 the work moved from the Mac to a Windows PC, and the Mac's Android, Rust and
iPhone build tools were removed. These are the steps for picking it up on Windows, as they were
done on 6 December 2026.

## Where things stand

| App | Repo | State |
| --- | --- | --- |
| Android | this one | **0.2.0** released (Releases page, and `builds/`), SHA-256 `da79b8e3…2b25`. Tested on the Mac in an Android 16 emulator; **it can't reach any screen on Android 17** (below). **0.2.1** fixes that. **0.3.0** (7 Dec) drops the mock screen and the emulator autotest, shows set-up before anything else, and finds and joins the screen's hotspot from inside the app; it builds here and passes the unit tests, and the screen's side was tested live on the C3 over USB, but it hasn't been on a phone yet. **0.4.0** (7 Dec) has all of the website's pages (Home, Shots, Bottle, Boards and Proximity), and sends players over the phone's USB when Wi-Fi can't, keeping the kind the screen runs; it builds here and passes the unit tests, and reading which player a screen runs was tried live on the C3 from this PC, but it hasn't been on a phone yet. **0.4.1** (7 Dec) adds the plug at the top of every page that opens set-up again, and the QR code the screen shows to join its hotspot (the Wi-Fi players, rebuilt with `firmware/patches/setup-qr-code.patch`). None of 0.2.1 to 0.4.1 is released: that needs the signing key on this PC (part 1). |
| iPhone | [`kybernetics-ios`](https://github.com/0xMeePok/kybernetics-ios) | All code and the Xcode project are done. **Never built yet**: Xcode only runs on a Mac, so it builds and runs in the iPhone Simulator on GitHub's Macs (Actions; its TESTING.md parts 6 and 7). The repo is public, so those runs are free, but on 6 Dec GitHub wouldn't start them: the account was locked over a billing issue (part 5). |
| macOS | [`esper-magician-macos`](https://github.com/0xMeePok/esper-magician-macos) | Not continued: the iPhone app is wanted instead. The half-done port stays on its branch `kybernetics-port`. |

**The Android 17 problem.** Apps that target Android 17 (API 37), as this one does, need the
new `ACCESS_LOCAL_NETWORK` permission (part of **Nearby devices**) to connect to anything on the
local network. Without it Android drops the connections silently, so every request to the screen
times out while the internet still works. 0.2.0 doesn't ask for it. 0.2.1 declares it in
`AndroidManifest.xml` and asks for it at start (`MainActivity.kt`); TESTING.md has the details.

Still open:

- The test screen on this PC is an ESP32-C3 Super Mini on `COM3` (`ESPER-118AC0`), running the
  Wi-Fi player from `firmware/`. The older screen (`esper-49f5c0`, player 1.4.0) wasn't
  reachable on 5 Dec.
- Not decided yet: renaming this repo to `kybernetics-android`, and a player built with Wi-Fi on
  (a branch and pull request in the website repo; its `main` deploys to Vercel on every push).

## 1. The signing key

The APK is signed with a key that is **not in any repo**. On the Mac it was in
`~/.esper-magician/`: `android-release.jks` (the key) and `android-signing.properties` (its
passwords). Copy both to the PC privately, on a USB stick for example. Never put them in git or
paste them into a chat.

On the PC:

1. Put both files in one folder: `C:\Users\<you>\.esper-magician\` is where the build looks by
   default. Anywhere else works too if the `ESPER_ANDROID_SIGNING` environment variable points
   at the properties file. On this PC it is
   `E:\dev\.esper-magician\android-signing.properties` (C: is short of space).
2. Open `android-signing.properties` in Notepad and change the `storeFile` line to the key's new
   place, with forward slashes:
   `storeFile=E:/dev/.esper-magician/android-release.jks`
3. Check it's the right key (it asks for the store password):

   ```powershell
   keytool -list -v -keystore E:\dev\.esper-magician\android-release.jks
   ```

   The SHA256 line must end in `…:36:90:F0:74` (the full fingerprint is in the README,
   "Signing"). The build script checks this too, after every build.

Keep a second copy somewhere safe. If the key is lost, a new APK can't update the installed app:
people would have to uninstall it first.

## 2. Install the tools

You don't need Android Studio or Visual Studio to build and test: the command-line tools are
enough (Android Studio, which this PC has too, is step 9). Everything big can live on another
drive; this PC keeps it all in `E:\dev`.

1. **Git for Windows** and the **GitHub CLI** (`winget install Git.Git GitHub.cli`), then
   `gh auth login` and clone the repos.
2. **Node.js 22 or newer.** A zip from <https://nodejs.org> unpacked anywhere is enough; set
   `NODE_HOME` to its folder if an older Node comes first on `PATH` (this PC's nvm-windows still
   defaults to Node 18).
3. **A JDK 17 or newer** (Gradle 9 and the Android Gradle plugin 9 need it). Any will do:
   Oracle's, Temurin, Microsoft's, or Android Studio's `jbr`. `JAVA_HOME` should point at it.
4. **Android SDK command-line tools** from <https://developer.android.com/studio#command-line-tools-only>.
   Unpack them as `<SDK>\cmdline-tools\latest\`, set `ANDROID_HOME` to `<SDK>`, then:

   ```powershell
   sdkmanager.bat '"platform-tools"' '"build-tools;37.0.0"' '"platforms;android-37.0"' '"ndk;29.0.14206865"'
   ```

   (The inner quotes matter: without them Windows splits the names at the `;`.) For the
   emulator add `'"emulator"' '"system-images;android-37.0;google_apis;x86_64"'`.
5. **Rust** with `rustup-init.exe` from <https://rustup.rs>. `rust-toolchain.toml` pins Rust
   1.100.0 and the two Android targets; rustup fetches them the first time you build.
   - The usual Windows Rust (the MSVC host) needs the **Visual Studio Build Tools** with
     **Desktop development with C++**, about 6 GB on C:.
   - Or skip those with the **GNU host**, as this PC does:
     `rustup-init.exe --default-host x86_64-pc-windows-gnu`. It then needs MinGW's binutils for
     a few Windows-side crates: install MSYS2 (<https://www.msys2.org>, or its self-extracting
     `msys2-base-x86_64-*.sfx.exe` unpacked anywhere), run
     `pacman -S mingw-w64-x86_64-binutils` in its shell, and set `MINGW_BIN` to its
     `mingw64\bin` folder. The build script adds it to `PATH`.
6. **Python 3** with esptool 5 and pyserial, for `scripts\usb-test.cmd`. ESP-IDF's own Python
   (`E:\dev\.espressif`) has both, and the script uses it.
7. **Developer Mode** on (**Settings → System → For developers → Developer Mode**). The Tauri
   build links the Rust library into the Android project with a symbolic link, and Windows only
   lets a normal user make one in Developer Mode. Without it the build stops with "Creation
   symbolic link is not allowed for this system".
8. For the emulator with Hyper-V on (it is on this PC): **Windows Hypervisor Platform**
   (**Turn Windows features on or off**, or
   `Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform` as administrator),
   then restart.
9. **Android Studio** (optional): Google's own app around the same SDK, for its Device Manager
   (start, stop and wipe the emulator phones), Logcat window and layout inspector. This PC has
   2026.2.2 ("Rabbit 2") unzipped from the zip on <https://developer.android.com/studio> (the
   "no .exe installer" download) into `E:\dev\android-studio`, so nothing lands on C:. To keep
   its settings and caches off C: too, and skip its first-run wizard (which would download a
   second SDK to C:):

   - `E:\dev\android-studio-data\studio.properties`, with the `STUDIO_PROPERTIES` environment
     variable pointing at it, and the same lines at the end of
     `E:\dev\android-studio\bin\idea.properties` (Android Studio reads that one however it's
     started):

     ```properties
     idea.config.path=E:/dev/android-studio-data/config
     idea.system.path=E:/dev/android-studio-data/system
     idea.plugins.path=E:/dev/android-studio-data/plugins
     idea.log.path=E:/dev/android-studio-data/log
     disable.android.first.run=true
     ANDROID_USER_HOME=E:\\dev\\android-user
     ANDROID_AVD_HOME=E:\\dev\\android-user\\avd
     ```

   - `E:\dev\android-studio-data\config\options\android.sdk.path.xml`, so it uses
     `E:\dev\android-sdk`:

     ```xml
     <application>
       <component name="AndroidSdkPathStore">
         <option name="androidSdkAbsolutePath" value="E:\dev\android-sdk" />
       </component>
     </application>
     ```

   - A Start menu shortcut to `E:\dev\android-studio\bin\studio64.exe`.

   It opens on its welcome screen; **More Actions → Virtual Device Manager** lists the emulator
   phones from part 4. Opening this repo's `src-tauri\gen\android` folder in it isn't needed:
   `scripts\build-android.cmd` builds the APK.

The environment variables this PC uses (user-level, set once):

| Variable | This PC | What for |
| --- | --- | --- |
| `NODE_HOME` | `E:\dev\node` | Node 24 (Node 18 from nvm is first on `PATH`) |
| `RUSTUP_HOME`, `CARGO_HOME` | `E:\dev\rustup`, `E:\dev\cargo` | Rust |
| `MINGW_BIN` | `E:\dev\msys64\mingw64\bin` | `as` and `dlltool` for the GNU Rust host |
| `ANDROID_HOME`, `NDK_HOME` | `E:\dev\android-sdk`, `…\ndk\29.0.14206865` | SDK and NDK |
| `ANDROID_USER_HOME`, `ANDROID_EMULATOR_HOME` | `E:\dev\android-user` | adb and emulator settings |
| `ANDROID_AVD_HOME` | `E:\dev\android-user\avd` | emulator phones |
| `GRADLE_USER_HOME` | `E:\dev\gradle` | Gradle's downloads |
| `npm_config_cache` | `E:\dev\npm-cache` | npm's downloads |
| `ESPER_ANDROID_SIGNING` | `E:\dev\.esper-magician\android-signing.properties` | signing |
| `JAVA_HOME` | `C:\Program Files\Java\jdk-17` | Java |
| `STUDIO_PROPERTIES` | `E:\dev\android-studio-data\studio.properties` | Android Studio's folders (step 9) |

## 3. Build the APK

From the repo folder, in PowerShell or cmd:

```powershell
scripts\build-android.cmd
```

It finds the tools (`scripts\windows-env.ps1`), runs `npm ci` and `npm test`, builds the APK
(arm64-v8a and x86_64), copies it to `builds\Kybernetics-<version>-android.apk` with its
`.sha256`, and prints which certificate signed it (and whether that is the release key) and the
native libraries inside. Without the signing file it says so and makes
`Kybernetics-<version>-android-unsigned.apk` instead, which git ignores: it's only for testing.
Android won't install an unsigned APK; to try one in the emulator, sign a copy with the debug
key (`apksigner sign --ks <ANDROID_USER_HOME>\debug.keystore --ks-pass pass:android`). A
debug-signed app can't update a release-signed one, or the other way round, without uninstalling
first. Options: `-SkipTests`, and
`-RequireSigning` to stop rather than build unsigned.

The `.cmd` runs the PowerShell script with `-ExecutionPolicy Bypass`, because this PC only runs
signed scripts by default.

For everything else (`npm test`, `adb`, `emulator`), open
`scripts\dev-shell.cmd`: a PowerShell window in the repo folder with all the tools on `PATH`.

## 4. Test

Live, with nothing mocked: a real Android phone, the real screen and your real Wi-Fi.
[TESTING.md](TESTING.md) is the whole checklist. On this PC:

1. Plug the screen into USB (the ESP32-C3 Super Mini shows up as `COM3`). It needs a player from
   [`firmware/`](firmware/); on the C3 the one there has its radio capped, or phones can't see
   its hotspot (firmware/README.md).
2. Start it fresh, as a new screen:

   ```powershell
   scripts\usb-test.cmd -Fresh
   ```

   It backs up its settings and picture, wipes them, restarts it, then scans with this PC's own
   Wi-Fi adapter until the `ESPER-XXXXXX` hotspot shows up, and prints its signal ("its hotspot
   is on the air: ESPER-118AC0 at -64 dBm on channel 1"). The PC only scans: it never joins the
   hotspot, because that Wi-Fi is this PC's only way onto the internet.
3. In a second window, the screen's log, live:

   ```powershell
   scripts\usb-test.cmd -Watch
   ```

4. On the phone, install the APK from `builds\` and go through set-up (TESTING.md parts 1 to 3),
   then the rest of the app (part 4).
5. Again from fresh: `-Fresh` again on the screen, and the plug at the top right of any page in
   the app. `scripts\usb-test.cmd -Restore <folder>` puts back what `-Fresh` saved.

`scripts\usb-test.cmd -Wifi "penstamp"` runs the screen's side of set-up by itself, from fresh:
hotspot on the air, then it asks you for the Wi-Fi password, the screen joins over USB (Improv,
the same joining code the hotspot page runs), and this PC reaches it through the router
(`GET /info`). It puts the screen back as it was afterwards (`-Keep` doesn't). TESTING.md part 5.

It needs a Python with esptool 5 and pyserial: ESP-IDF's (`E:\dev\.espressif`) has both, and the
script finds it.

### The emulator

`scripts\setup-emulator.cmd` still makes an emulator phone (`Kybernetics_API_36`, or
`-Api 37` for Android 17), and `emulator -avd Kybernetics_API_36` in `scripts\dev-shell.cmd`
starts it. It's only good for looking at the app: it has no Wi-Fi radio of its own, so it can't
find or join a screen's hotspot, and set-up can't be done in it. It can reach a screen that's
already on your Wi-Fi through the PC (**It’s already on my Wi-Fi**, then type the screen's
address). On an Intel or AMD PC it is an x86_64 phone, which the APK includes. An unsigned APK
needs a copy signed with the debug key first (part 3).

For screenshots of a phone or the emulator use `adb shell screencap -p /sdcard/s.png` then
`adb pull /sdcard/s.png`: `adb exec-out screencap -p > s.png` comes out damaged in Windows
PowerShell.

## 5. The iPhone app

Apple's official way to run an iPhone app without an iPhone is the **iPhone Simulator** in
Xcode. Xcode only runs on macOS, and Apple's licence only allows macOS on Apple hardware, so there
is no iPhone emulator for Windows (none official, and the unofficial ones don't run real apps
like this one). `kybernetics-ios` therefore builds and tests on **GitHub's Macs**, started by
hand from its Actions tab:

- **Build iOS** (`build-ios.yml`): the unsigned iPhone app (`.ipa`), which Sideloadly on this PC
  signs with a free Apple ID and puts on your iPhone (its TESTING.md part 6).
- **Test iOS in the Simulator** (`test-ios-simulator.yml`): builds the Simulator app and runs
  that repo's autotest in an iPhone Simulator, against its mock screens (its TESTING.md part 7;
  the iPhone app hasn't had this repo's no-mocks change yet).

`kybernetics-ios` is public (since 6 December), so both run free, Macs included; a run is
roughly 15 to 30 minutes. (A private repo would pay 10 of the account's monthly Actions minutes
for each Mac minute.) Start one from the repo's Actions tab, or:

```powershell
gh workflow run test-ios-simulator.yml --repo 0xMeePok/kybernetics-ios
```

**Not running yet:** on 6 December GitHub refused to start them with "the job was not started
because your account is locked due to a billing issue". That stops all Actions, public repos too,
until **Settings → Billing and plans** on GitHub is sorted out.

Pushing workflow files needs the GitHub CLI's `workflow` permission, which this PC's login has
had since 6 December. On another PC, give it once (it opens the browser to confirm):

```powershell
& "C:\Program Files\GitHub CLI\gh.exe" auth refresh -h github.com -s workflow
```

On a Mac with about 25 GB free, `kybernetics-ios`'s TESTING.md parts 1 to 5 walk through Xcode,
the Simulator and a free Apple ID directly.
