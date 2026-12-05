# Carrying on from a Windows PC

On 5 December 2026 the work moved from the Mac to a Windows PC, and the Mac's Android, Rust and
iPhone build tools were removed. These are the steps for picking it up on Windows. They were
written on the Mac and **haven't been tried on Windows yet**, so expect to adjust a path or two.

## Where things stand

| App | Repo | State |
| --- | --- | --- |
| Android | this one | **0.2.0** released (Releases page, and `builds/`), SHA-256 `da79b8e3…2b25`. Tested in the Android Emulator against the mock screen: every page, all 7 kinds of send, Wi-Fi set-up, logs. Can be built on Windows. |
| iPhone | [`kybernetics-ios`](https://github.com/0xMeePok/kybernetics-ios) | All code and the Xcode project are done. **Never built**: building needs Xcode, which only runs on a Mac. |
| macOS | [`esper-magician-macos`](https://github.com/0xMeePok/esper-magician-macos) | Left at **0.1.0** (the old ESPER Magician design). A Mac app can only be built on a Mac. |

Still open:

- The real screen (`esper-49f5c0`, player 1.4.0, last seen at `192.168.0.16`) wasn't reachable
  on 5 Dec, so the 0.2.0 apps haven't been tried against it.
- Not decided yet: renaming this repo to `kybernetics-android`, and a player built with Wi-Fi on
  (a branch and pull request in the website repo; its `main` deploys to Vercel on every push).

## 1. Copy the signing key first

The APK is signed with a key that is **not in any repo**. On the Mac it is in
`~/.esper-magician/`: `android-release.jks` (the key) and `android-signing.properties` (its
passwords). Copy both to the PC privately, on a USB stick for example. Never put them in git or
paste them into a chat.

On the PC:

1. Put both files in `C:\Users\<you>\.esper-magician\` (the build looks for
   `android-signing.properties` in `.esper-magician` in your user folder, or wherever the
   `ESPER_ANDROID_SIGNING` environment variable points).
2. Open `android-signing.properties` in Notepad and change the `storeFile` line to the key's new
   place, with forward slashes:
   `storeFile=C:/Users/<you>/.esper-magician/android-release.jks`
3. Check it's the right key (it asks for the store password):

   ```powershell
   & "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -list -v -keystore "$env:USERPROFILE\.esper-magician\android-release.jks"
   ```

   The SHA256 line must end in `…:36:90:F0:74` (the full fingerprint is in the README,
   "Signing").

Keep a second copy somewhere safe. If the key is lost, a new APK can't update the installed app:
people would have to uninstall it first.

## 2. Install the tools

1. **Git for Windows** (<https://git-scm.com>), then clone the repos:

   ```powershell
   git clone https://github.com/0xMeePok/esper-magician-android.git
   ```

2. **Android Studio** (<https://developer.android.com/studio>). Open it once, then **More
   Actions → SDK Manager**:
   - **SDK Platforms:** API **37** (the project compiles against it).
   - **SDK Tools:** **NDK (Side by side)** (built on the Mac with 29.0.14206865), **Android SDK
     Command-line Tools**, **Android SDK Platform-Tools**, **Android Emulator**.
3. **Visual Studio Build Tools** with **Desktop development with C++**
   (<https://visualstudio.microsoft.com/visual-cpp-build-tools/>). Rust on Windows needs its
   linker.
4. **Rust** with `rustup-init.exe` from <https://rustup.rs>. `rust-toolchain.toml` pins Rust
   1.100.0 and the two Android targets; rustup fetches them the first time you build.
5. **Node.js 22** or newer (the LTS from <https://nodejs.org>).
6. **Python 3** (<https://python.org>), for the mock screen.

Then point the build at Android Studio's Java and the SDK, in PowerShell (change the NDK folder if
you installed a different version):

```powershell
[Environment]::SetEnvironmentVariable("JAVA_HOME", "C:\Program Files\Android\Android Studio\jbr", "User")
[Environment]::SetEnvironmentVariable("ANDROID_HOME", "$env:LOCALAPPDATA\Android\Sdk", "User")
[Environment]::SetEnvironmentVariable("NDK_HOME", "$env:LOCALAPPDATA\Android\Sdk\ndk\29.0.14206865", "User")
```

Close PowerShell and open a new one so it sees them.

## 3. Build the APK

`scripts/build-android.sh` was written for the Mac (Homebrew, `/usr/libexec/java_home`,
`shasum`), so on Windows run its steps yourself, in PowerShell from the repo folder:

```powershell
npm ci
npm test
npx tauri android build --apk --target aarch64 --target x86_64
```

The APK comes out in `src-tauri\gen\android\app\build\outputs\apk\universal\release\`. To put it
in `builds\` with its `.sha256`, in the same format as before (change the version):

```powershell
$name = "Kybernetics-0.2.0-android.apk"
Copy-Item src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk "builds\$name"
$hash = (Get-FileHash "builds\$name" -Algorithm SHA256).Hash.ToLower()
Set-Content -Path "builds\$name.sha256" -Value "$hash  $name" -Encoding ascii
```

If the build stops with an error about creating a symbolic link, turn on **Developer Mode**
(**Settings → System → For developers**) and build again.

Or ask Claude Code on the PC to make `scripts/build-android.sh` work in Git Bash as well.

## 4. Test

[TESTING.md](TESTING.md) still applies, with these differences on Windows:

- Run `python` instead of `python3`, from the repo folder, with `\` in paths.
- When Windows Firewall asks about Python, allow it on **private** networks.
- If something else already uses port 80 on the PC, start the mock with `--port 8080` and use
  `10.0.2.2:8080` in the app. The emulator reaches the PC at `10.0.2.2`, as it reached the Mac.
- Make the emulator phone in Android Studio's **Device Manager** (API 36 or 37). On an Intel or
  AMD PC it is an x86_64 phone, which the APK includes.
- `adb` is in `%LOCALAPPDATA%\Android\Sdk\platform-tools`.

## 5. iPhone and macOS need a Mac

Xcode and the iPhone Simulator only run on macOS, so the iPhone app can't be built or run on
Windows. When a Mac with about 25 GB free is available again, `kybernetics-ios`'s TESTING.md walks
through installing Xcode, building for the Simulator, and putting the app on your own iPhone
with a free Apple ID.

Without your own Mac, GitHub's Mac machines (GitHub Actions) can build the Simulator app. That
takes a workflow file in `kybernetics-ios` and uses the account's monthly Actions minutes. It
can't put the app on your iPhone; that step needs Xcode on a Mac.
