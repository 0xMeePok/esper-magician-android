# Testing ESPER Magician for Android

This walks you through testing every feature of the app on your Mac, in the **Android
Emulator** that comes with Android Studio, against a **mock screen** that runs on your Mac,
and then with your real screen and a real phone.

Your screen's display is dark, so don't judge by the glass. Judge by what the app shows: the
screen's answers (`/info`), its log, the CRC check, and the **Checks** tab ("What your screen
would show"). The mock screen also saves every picture it receives so you can look at it.

## What you need

- This Mac, with **Android Studio** (you have it, in Applications).
- The app: `builds/ESPER-Magician-0.1.0-android.apk` in this repo, or the same file from the
  repo's **Releases** page on GitHub. Its SHA-256 is in the `.sha256` file next to it.
- Python 3, for the mock screen (macOS has it).
- This repo on your Mac: `~/Desktop/Repos/esper-magician-android`.

Two Terminal shortcuts used below (paste each into Terminal once per window):

```bash
export PATH="$HOME/Library/Android/sdk/platform-tools:$HOME/Library/Android/sdk/emulator:$PATH"
```

## 1. Start the mock screen

1. Open **Terminal** and run:

   ```bash
   cd ~/Desktop/Repos/esper-magician-android
   ```

   ```bash
   python3 tools/mock-screen/mock_screen.py
   ```

   It answers like a real screen on port 80 and prints its addresses. Inside the Android
   Emulator your Mac is always **`10.0.2.2`**, so that is the mock's address there. Leave the
   window open (it shows every request); **Ctrl+C** stops it.

2. For the Wi-Fi set-up tests, start a second mock in set-up mode in a **new Terminal window**
   (port 8081):

   ```bash
   cd ~/Desktop/Repos/esper-magician-android && python3 tools/mock-screen/mock_screen.py --mode hotspot --port 8081 --code 5e7a90 --no-mdns
   ```

   Its made-up networks: **HomeWiFi** (password `esper1234`), **CoffeeShop** (open),
   **Neighbour**, **Silent** (never answers) and **FarAway** (out of range).

Extras (in a third window): see the last picture at `http://127.0.0.1/mock` in a browser on the
Mac; make the next send fail with `curl "http://127.0.0.1/mock/fail?next=crc"` (or `size`,
`drop`, `busy`); slow sends down by starting the mock with `--kbps 40`;
`python3 tools/mock-screen/mock_screen.py --help` for the rest.

## 2. Start an emulator and install the app

You already have an emulator called **Medium Phone API 36** (Android 16, arm64, which is what an
Apple Silicon Mac needs).

1. Open **Android Studio**. On the welcome screen click **More Actions → Virtual Device
   Manager** (or, with a project open, **View → Tool Windows → Device Manager**).
2. Press ▶ next to **Medium Phone API 36**. A phone window opens and starts up (the first time
   takes a minute).

   No such device? Click **+** (Create Virtual Device) → **Medium Phone** → **Next** → pick an
   image whose ABI is **arm64-v8a** (API 36, "Google APIs" or "Google Play"), download it,
   **Next**, **Finish**.

   From Terminal instead: `emulator -avd Medium_Phone_API_36`

3. Install the app, either way:
   - **Drag** `ESPER-Magician-0.1.0-android.apk` from Finder onto the emulator's screen. It
     says "Installing APK…".
   - Or in Terminal:

     ```bash
     adb install -r ~/Desktop/Repos/esper-magician-android/builds/ESPER-Magician-0.1.0-android.apk
     ```

4. Open the app list (swipe up from the bottom of the emulator's screen) and tap
   **ESPER Magician**.

Installing with drag-and-drop or `adb` doesn't show Android's "unknown apps" warning; a real
phone does (see part 5).

## 3. Feature checklist (in the emulator)

The **logs are always on screen** at the bottom, with tabs **Screen log**, **Checks** and **App
log**. The top part has tabs **Screen**, **Wi-Fi setup** and **Picture**.

**Finding the screen (Screen tab)**

- [ ] The top bar says `0.1.0 · Android · Wi-Fi only`.
- [ ] **App log** starts with the network: Wi-Fi is up, "requests go over Wi-Fi", and
      "multicast lock held (for mDNS)".
- [ ] **Screens on this network** lists `ESPER screen (mock)` · `esper-4d4f43.local` · your
      Mac's address, with a ✓ (checked with `GET /info`); printers and other `_http._tcp`
      devices appear under "Not screens". (In my test, the Android 16 emulator on this Mac did
      see Bonjour from the Wi-Fi. If yours lists nothing, type the address as below.)
- [ ] **Use this screen** on the mock: the top bar shows its address and "reading its log".
- [ ] Type `10.0.2.2` into **Your screen on Wi-Fi** and tap **Connect**. It asks `GET /info`
      first, then shows the firmware, name (`esper-4d4f43`), size and picture space, and the top
      bar says "reading its log".
- [ ] **Forget**, then try `http://10.0.2.2/` and
      `https://esper-magician.vercel.app/?screen=http%3A%2F%2F10.0.2.2%2F` (a `?screen=` link).
- [ ] `ESPER-4D4F43` and `esper-4d4f43.local` work too when Bonjour does (the App log shows
      `via 192.168.0.10 (found by discovery)`). Where Bonjour is blocked, the error says it couldn't
      find that name.
- [ ] `10.0.2.99` (nothing there): it says it couldn't reach a screen, and why.

**Pictures (Picture tab)**

- [ ] Each example previews on the 170×320 screen; **Digital clock** can't be sent.
- [ ] **Upload a picture or animation** opens Android's picker. Drag a few pictures and a GIF
      onto the emulator first (they land in Downloads). Each appears under **My uploads** and
      stays after you close and reopen the app.
- [ ] **Crop**: rotate, crop, **Apply**.
- [ ] A big picture (over 2.18 MB) shows the compression panel: **Light / Balanced / Strong**,
      **Show original**.
- [ ] The picked item has a yellow **Selected** badge.
- [ ] **Send over Wi-Fi**: "Getting your picture ready…", a progress bar, then "Done … the
      screen checked its CRC". The badge turns to **On the screen**. The mock's window shows
      `POST /media` and `… CRC 0x… OK`; `http://127.0.0.1/mock` on the Mac shows the picture.
- [ ] Send a GIF too.

**What the screen reports (Checks tab)**

- [ ] "On Wi-Fi HomeWiFi · signal strong (-48 dBm)" and the address.
- [ ] Player started, Built for the devkit-30 board, Picture matches what this app sent,
      Picture sent to the screen over SPI, Backlight pin set high, Should be showing the
      picture: all ✓.

**Logs**

- [ ] **Screen log** updates every second; **Everything** / **Wi-Fi lines**; **Stop** /
      **Start reading**.
- [ ] **App log**: every request with status, size and time; filters; **Hide /log reads**.
- [ ] **Copy**, **Export** ("Saved to Download/ESPER Magician/…"; check it in the Files app)
      and **Share** (Android's share sheet) on both logs.

**When things go wrong**

- [ ] `curl "http://127.0.0.1/mock/fail?next=crc"` on the Mac, then send: "The picture
      arrived damaged. Try again." and the badge stays **Selected**. Try `size`, `drop`, `busy`.
- [ ] Stop the mock: after three misses the log says it isn't answering and keeps trying every
      5 seconds. Start it again: reading carries on, with a note that the screen restarted.

**Wi-Fi setup (Wi-Fi setup tab), with the second mock**

- [ ] Set **Screen's set-up address** to `10.0.2.2:8081`.
- [ ] **Check set-up mode** → "ESPER-5E7A90 is in set-up mode."
- [ ] **Find networks** → HomeWiFi 🔒, CoffeeShop (open), Neighbour, Silent, FarAway.
- [ ] HomeWiFi with a wrong password → "The password for HomeWiFi was wrong…"; FarAway →
      "can't see FarAway"; Silent → "didn't answer".
- [ ] HomeWiFi with `esper1234` → "Your screen is on HomeWiFi at http://…:8081/", and Wi-Fi
      sends now go there.
- [ ] **Open Wi-Fi settings** opens Android's Wi-Fi settings.
- [ ] **Allow "Nearby Wi-Fi devices"** shows Android's permission question (Android 13+). The
      app doesn't need it yet.
- [ ] The password never appears in either log.

**Android's own log**

```bash
adb logcat | grep -E "esper_magician|EsperAndroid"
```

Every request appears there as `esper_magician_lib::http: [http] GET http://10.0.2.2/log?since=… -> 200 (…)`,
with Bonjour (`esper_magician_lib::discovery`), the network events (`EsperAndroid`) and the App
log's lines (`[app]`).

**Automatic smoke test (optional)**

With both mocks running, this makes the app press its own buttons and report in the App log:

```bash
adb shell am start -S -n io.github.espermagician/.MainActivity --es autotest '{"screen":"10.0.2.2","send":["photo-frame","animation-loop","info-card","upload"],"setup":"10.0.2.2:8081"}'
```

Then `adb logcat -d | grep autotest`. It ends with `autotest: finished with 0 problems`.

## 4. Test with your real screen

Your test screen is `esper-49f5c0` (`ESPER-49F5C0`), at `192.168.0.16` on your home Wi-Fi.

**From the emulator, on your Wi-Fi**

The emulator reaches your home network through your Mac. Your screen should appear under
**Screens on this network**; if not, type `192.168.0.16` into **Your screen on Wi-Fi**. Then send
a picture and check the log and the **Checks** tab as above: the display stays dark because it's
broken.

**The hotspot set-up**

The screen opens its own Wi-Fi, `ESPER-49F5C0` (no password), when it has no Wi-Fi saved or
after 6 failed tries on the saved one. To make that happen without a USB cable, switch off your
router's 2.4 GHz Wi-Fi for a minute (if your router allows it), or take the screen out of range;
within about 20 seconds it opens the hotspot. Switch the router back on.

From the emulator (through your Mac):

1. On your Mac, click the Wi-Fi icon in the menu bar and join **ESPER-49F5C0**. It has no
   internet; that's expected. Your Mac is now off your home network, and so is the emulator.
2. In the app's **Wi-Fi setup** tab keep the address `192.168.4.1`, then **Check set-up mode**
   and **Find networks**. The emulator's requests go out through your Mac to the screen.
3. Pick your home Wi-Fi, type its password, **Join**.
4. When it says "Your screen is on … at http://…", switch the Mac back to your home Wi-Fi and
   press **Check the screen**. The hotspot turns itself off 90 seconds after joining.

From a real phone it is the same, except the phone joins **ESPER-49F5C0** itself: tap **Open
Wi-Fi settings**, join it, and if Android asks whether to stay on a network without internet,
choose to stay. The app sends its requests over that Wi-Fi even though it has no internet (the
App log says "requests go over Wi-Fi … even if it has no internet").

## 5. On a real Android phone

1. Copy the APK to the phone (USB cable, Google Drive, or download it from the GitHub Release
   in the phone's browser; the repo is private, so sign in to GitHub first).
2. Open it. Android asks to allow your browser or file app to **install unknown apps**:
   **Settings**, turn on **Allow from this source**, go back, **Install**.
3. **Google Play Protect** may warn that it doesn't know this app or developer. Tap **More
   details → Install anyway** (wording varies by phone).
4. Or, with **USB debugging** on (Settings → About phone → tap **Build number** 7 times →
   System → Developer options → USB debugging), plug the phone in and run
   `adb install -r builds/ESPER-Magician-0.1.0-android.apk`.

**Google's developer verification**, as of late November 2026: since 30 September 2026, in
Brazil, Indonesia, Singapore and Thailand, apps from the participating app stores must come from
a registered developer. Installing with `adb` still works there, and so does Android's new
"advanced flow" for installing unverified apps (it adds a few security steps). Google plans to
require verification for apps from every install source in every country during 2027, and
offers free "limited distribution" accounts for hobbyists to share an app with a small number of
devices. Outside those four countries nothing changes yet. See
<https://developer.android.com/developer-verification> for the current rules.
