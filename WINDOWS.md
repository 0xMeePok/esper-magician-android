# Carrying on from a Windows PC

On 5 December 2026 the work moved from the Mac to a Windows PC, and the Mac's Android, Rust and
iPhone build tools were removed. These are the steps for picking it up on Windows, as they were
done on 6 December 2026.

## Where things stand

| App | Repo | State |
| --- | --- | --- |
| Android | this one | **0.2.0** released (Releases page, and `builds/`), SHA-256 `da79b8e3…2b25`. Tested on the Mac in an Android 16 emulator; **it can't reach any screen on Android 17** (below). **0.2.1** fixes that: it builds on Windows with `scripts\build-android.cmd` and passed the autotest in an Android 17 emulator here, but it isn't released yet: that needs the signing key on this PC (part 1). |
| iPhone | [`kybernetics-ios`](https://github.com/0xMeePok/kybernetics-ios) | All code and the Xcode project are done. **Never built yet**: Xcode only runs on a Mac, so it builds and runs in the iPhone Simulator on GitHub's Macs (Actions; its TESTING.md parts 6 and 7). The repo is public, so those runs are free, but on 6 Dec GitHub wouldn't start them: the account was locked over a billing issue (part 5). |
| macOS | [`esper-magician-macos`](https://github.com/0xMeePok/esper-magician-macos) | Not continued: the iPhone app is wanted instead. The half-done port stays on its branch `kybernetics-port`. |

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
6. **Python 3**, for the mock screen.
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

For everything else (`npm test`, `adb`, `emulator`, the mock screen), open
`scripts\dev-shell.cmd`: a PowerShell window in the repo folder with all the tools on `PATH`.

## 4. Test

### In the emulator, in one command

Google's Android emulator (part of the SDK, the same one Android Studio runs) is the test phone.
Two scripts set it up and test the app in it, both run from the repo folder:

```powershell
scripts\setup-emulator.cmd
```

installs the emulator and the Android 16 system image if they're missing, makes the phone
`Kybernetics_API_36`, and sets it up to run well: the PC's graphics card, the PC's keyboard for
typing, and 2.5 GB of memory. The emulator takes about 1 GB more for itself, so this phone stays
under 4 GB of the PC's 16 GB: it peaked at 3.3 GB over a whole test run here.

`scripts\setup-emulator.cmd -Api 37` makes `Kybernetics_API_37`, an Android 17 phone, the only
one with the Nearby devices permission (TESTING.md, "Android 17 and the Nearby devices
permission"). It can't be kept under 4 GB: the emulator (37.3) gives an Android 17 phone at least
4 GB whatever the settings say, so it takes about 5 GB of the PC's memory while it runs. Use it
(`-Avd Kybernetics_API_37` below) to check that permission, with other big apps closed. Run
either again any time; it only changes what isn't so yet (`-Recreate` wipes and remakes the
phone).

```powershell
scripts\emulator-test.cmd
```

does the rest:

1. takes the newest APK in `builds\` (or `-Apk <file>`), and signs a copy with the debug key if
   it's unsigned;
2. starts the three mock screens below, on `127.0.0.1` only;
3. starts the emulator unless one is running (the Android 16 phone; `-Avd Kybernetics_API_37`
   for the Android 17 one, `-Headless` for no window), waits for Android to start and then calm
   down (a just-started emulator is busy for minutes, and apps can stall then);
4. installs the APK with every permission granted;
5. runs the autotest twice: the full run against the 1.23.0 mock (all seven kinds of screen,
   brightness, the Wi-Fi set-up with a wrong and then the right password, the log export) must
   end with 0 problems; against the 1.4.0 mock, text, shots, forehead and bottle must each be
   refused as "too old" and the rest must arrive.

It prints every autotest line and "Both runs came out as they should." (exit code 0), and saves
the autotest lines, the whole logcat, a screenshot after each run, the mocks' logs and
`summary.txt` in `test-results\<time>-<phone>\` (git ignores it). If Android reports the app or
the phone's System UI "not responding" during a run, it says so as a warning. The emulator stays
open afterwards; `-StopEmulator` closes it, `-KeepMocks` leaves the mocks running for trying
things by hand.

What it doesn't cover: the Nearby devices **dialog** itself (granted at install), Bonjour (the
mocks run with `--no-mdns`), and anything judged by eye. TESTING.md's checklist covers those by
hand.

### By hand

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
- Start the emulator phone (made by `scripts\setup-emulator.cmd`) from Android Studio's Device
  Manager, or in `scripts\dev-shell.cmd`:

  ```powershell
  emulator -avd Kybernetics_API_36
  ```

  (`Kybernetics_API_37` for the Android 17 one.) On an Intel or AMD PC both are x86_64 phones,
  which the APK includes. On Android 17, allow **Nearby devices** when the app first starts
  (TESTING.md, "Android 17 and the Nearby devices permission"), or grant it before the autotest:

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

## 5. The iPhone app

Apple's official way to run an iPhone app without an iPhone is the **iPhone Simulator** in
Xcode. Xcode only runs on macOS, and Apple's licence only allows macOS on Apple hardware, so there
is no iPhone emulator for Windows (none official, and the unofficial ones don't run real apps
like this one). `kybernetics-ios` therefore builds and tests on **GitHub's Macs**, started by
hand from its Actions tab:

- **Build iOS** (`build-ios.yml`): the unsigned iPhone app (`.ipa`), which Sideloadly on this PC
  signs with a free Apple ID and puts on your iPhone (its TESTING.md part 6).
- **Test iOS in the Simulator** (`test-ios-simulator.yml`): builds the Simulator app and runs
  the same autotest as `emulator-test.cmd` above, in an iPhone Simulator, against the mocks
  (its TESTING.md part 7).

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
