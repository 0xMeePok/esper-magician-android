# Carrying on from a Windows PC

On 5 December 2026 the work moved from the Mac to a Windows PC, and the Mac's Android, Rust and
iPhone build tools were removed. These are the steps for picking it up on Windows, as they were
done on 6 December 2026.

## Where things stand

| App | Repo | State |
| --- | --- | --- |
| Android | this one | **0.2.0** released (Releases page, and `builds/`), SHA-256 `da79b8e3…2b25`. Tested on the Mac in an Android 16 emulator; **it can't reach any screen on Android 17** (below). **0.2.1** fixes that: it builds on Windows with `scripts\build-android.cmd` and passed the autotest in an Android 17 emulator here, but it isn't released yet: that needs the signing key on this PC (part 1). |
| iPhone | [`kybernetics-ios`](https://github.com/0xMeePok/kybernetics-ios) | All code and the Xcode project are done. **Never built**: building needs Xcode, which only runs on a Mac. |
| macOS | [`esper-magician-macos`](https://github.com/0xMeePok/esper-magician-macos) | Being ported to Kybernetics 0.2.0 (branch `kybernetics-port`). A Mac app can only be built on a Mac, or on GitHub's Macs (Actions). |

**The Android 17 problem.** Apps that target Android 17 (API 37), as this one does, need the
new `ACCESS_LOCAL_NETWORK` permission (part of **Nearby devices**) to connect to anything on the
local network. Without it Android drops the connections silently, so every request to the screen
times out while the internet still works. 0.2.0 doesn't ask for it. 0.2.1 declares it in
`AndroidManifest.xml` and asks for it at start (`MainActivity.kt`); TESTING.md has the details.

Still open:

- The real screen (`esper-49f5c0`, player 1.4.0, last seen at `192.168.0.16`) wasn't reachable
  on 5 Dec, so the 0.2.0 apps haven't been tried against it.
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

You don't need Android Studio or Visual Studio: the command-line tools are enough. Everything
big can live on another drive; this PC keeps it all in `E:\dev`.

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
6. **Python 3**, for the mock screen.
7. **Developer Mode** on (**Settings → System → For developers → Developer Mode**). The Tauri
   build links the Rust library into the Android project with a symbolic link, and Windows only
   lets a normal user make one in Developer Mode. Without it the build stops with "Creation
   symbolic link is not allowed for this system".
8. For the emulator with Hyper-V on (it is on this PC): **Windows Hypervisor Platform**
   (**Turn Windows features on or off**, or
   `Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform` as administrator),
   then restart.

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

For everything else (`npm test`, `adb`, `emulator`, the mock screen), open
`scripts\dev-shell.cmd`: a PowerShell window in the repo folder with all the tools on `PATH`.

## 4. Test

[TESTING.md](TESTING.md) still applies, with these differences on Windows:

- Run `python` instead of `python3`, from the repo folder, with `\` in paths.
- The emulator reaches the PC at `10.0.2.2`, as it reached the Mac, and that leads to the PC's
  own `127.0.0.1`. So for emulator tests the mocks can listen on `127.0.0.1` only, which keeps
  Windows Firewall out of it, and tell the app they are at `10.0.2.2`. This is how they ran here:

  ```powershell
  python tools\mock-screen\mock_screen.py --bind 127.0.0.1 --advertise-ip 10.0.2.2 --no-mdns
  ```

  ```powershell
  python tools\mock-screen\mock_screen.py --mode hotspot --port 8081 --code 5e7a90 --bind 127.0.0.1 --advertise-ip 10.0.2.2 --no-mdns
  ```

  ```powershell
  python tools\mock-screen\mock_screen.py --player 1.4.0 --port 8082 --code c0ffee --bind 127.0.0.1 --advertise-ip 10.0.2.2 --no-mdns
  ```

  Without `--bind 127.0.0.1` (to reach a mock from a real phone, say), allow Python on
  **private** networks when Windows Firewall asks.
- With `--no-mdns` nothing is found by Bonjour, so leave `"discovery"` out of the autotest and
  skip the Bonjour items of the checklist. (Bonjour from the mock needs `pip install zeroconf`,
  and the emulator may still not see it through the PC.)
- If something else already uses port 80 on the PC, start the mock with `--port 8080` and use
  `10.0.2.2:8080` in the app.
- Make the emulator phone without Android Studio, in `scripts\dev-shell.cmd`:

  ```powershell
  avdmanager create avd -n Kybernetics_API_37 -k "system-images;android-37.0;google_apis;x86_64" -d medium_phone
  emulator -avd Kybernetics_API_37
  ```

  On an Intel or AMD PC it is an x86_64 phone, which the APK includes. That image is Android
  17, so allow **Nearby devices** when the app first starts (TESTING.md, "Android 17 and the
  Nearby devices permission"), or grant it before the autotest:

  ```powershell
  adb shell pm grant io.github.espermagician android.permission.ACCESS_LOCAL_NETWORK
  ```

- Windows PowerShell mangles the autotest's JSON on its way to `adb shell`. Put `--%` (stop
  parsing) after `shell` and write the JSON in single quotes with `\"` for each quote. This is
  the full run that passed here (Android 17 emulator, all three mocks as above):

  ```powershell
  adb shell --% am start -S -n io.github.espermagician/.MainActivity --es autotest '{\"screen\":\"10.0.2.2\",\"send\":[\"callout\",\"upload\",\"gif\",\"text\",\"shots\",\"forehead\",\"bottle\"],\"brightness\":60,\"setup\":\"10.0.2.2:8081\",\"exportLogs\":true}'
  ```

  Then, after about a minute:

  ```powershell
  adb logcat -d | Select-String autotest:
  ```

  It ends with `autotest: finished with 0 problems`. With `\"screen\":\"10.0.2.2:8082\"` (and
  no `setup`), it ends with 4 problems: text, shots, forehead and bottle are "too old" for a
  1.4.0 player, which is the right answer.
- For screenshots of the emulator use `adb shell screencap -p /sdcard/s.png` then
  `adb pull /sdcard/s.png`: `adb exec-out screencap -p > s.png` comes out damaged in Windows
  PowerShell.

## 5. iPhone and macOS need a Mac

Xcode and the iPhone Simulator only run on macOS, so the iPhone app can't be built or run on
Windows. When a Mac with about 25 GB free is available again, `kybernetics-ios`'s TESTING.md walks
through installing Xcode, building for the Simulator, and putting the app on your own iPhone
with a free Apple ID.

The Mac app's code can be changed and tested here (`npm test`, `npm run build`), but the DMG
needs a Mac. Without one, GitHub's Macs can build it: `esper-magician-macos` has a workflow for
that, started by hand from the Actions tab, and it uses the account's Actions minutes.
