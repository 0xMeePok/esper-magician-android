# Testing Kybernetics for Android

This walks you through testing every feature of the app on your Mac, in the **Android
Emulator** that comes with Android Studio, against a **mock screen** that runs on your Mac,
and then with your real screen and a real phone.

**On Windows**, see [WINDOWS.md](WINDOWS.md) part 4 for the differences. There
`scripts\setup-emulator.cmd` makes the emulator phone, and `scripts\emulator-test.cmd` runs the
automatic smoke test below (both runs, with the mocks) in one command.

Your screen's display is dark, so don't judge by the glass. Judge by what the app shows: the
screen's answers (`/info`), its log, the CRC check, and **What the screen reported** under
link → logs. The mock screen also saves every picture it receives so you can look at it.

## What you need

- This Mac, with **Android Studio** (you have it, in Applications).
- The app: `builds/Kybernetics-0.2.0-android.apk` in this repo, or the same file from the
  repo's **Releases** page on GitHub. Its SHA-256 is in the `.sha256` file next to it.
  **0.2.0 can't reach any screen on Android 17** (API 37), on a phone or in the emulator: see
  "Android 17 and the Nearby devices permission" below. 0.2.1 fixes that.
- Python 3, for the mock screen (macOS has it).
- This repo on your Mac: `~/Desktop/Repos/esper-magician-android`.

One Terminal shortcut used below (paste it into each new Terminal window once):

```bash
export PATH="$HOME/Library/Android/sdk/platform-tools:$HOME/Library/Android/sdk/emulator:$PATH"
```

## 1. Start the mock screens

1. Open **Terminal** and run:

   ```bash
   cd ~/Desktop/Repos/esper-magician-android
   ```

   ```bash
   python3 tools/mock-screen/mock_screen.py
   ```

   It answers like a screen running player **1.23.0 built with Wi-Fi** on port 80, and prints
   its addresses. Inside the Android Emulator your Mac is always **`10.0.2.2`**, so that is the
   mock's address there. Leave the window open (it shows every request); **Ctrl+C** stops it.

2. For the Wi-Fi set-up tests, start a second mock in set-up mode in a **new Terminal window**
   (port 8081):

   ```bash
   cd ~/Desktop/Repos/esper-magician-android && python3 tools/mock-screen/mock_screen.py --mode hotspot --port 8081 --code 5e7a90 --no-mdns
   ```

   Its made-up networks: **HomeWiFi** (password `esper1234`), **CoffeeShop** (open),
   **Neighbour**, **Silent** (never answers) and **FarAway** (out of range). Once it has joined
   a network it stays joined: press Ctrl+C and start it again to repeat the set-up tests.

3. For the old-player and several-screens tests, a third mock that plays your real screen's
   player, **1.4.0**, in another window (port 8082):

   ```bash
   cd ~/Desktop/Repos/esper-magician-android && python3 tools/mock-screen/mock_screen.py --player 1.4.0 --port 8082 --code c0ffee --no-mdns
   ```

Extras: see the last picture at `http://127.0.0.1/mock` in a browser on the Mac; make the next
send fail with `curl "http://127.0.0.1/mock/fail?next=crc"` (or `size`, `drop`, `busy`); slow
sends down by starting the mock with `--kbps 40`; `python3 tools/mock-screen/mock_screen.py --help`
for the rest.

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
   - **Drag** `Kybernetics-0.2.0-android.apk` from Finder onto the emulator's screen. It says
     "Installing APK…".
   - Or in Terminal:

     ```bash
     adb install -r ~/Desktop/Repos/esper-magician-android/builds/Kybernetics-0.2.0-android.apk
     ```

   If ESPER Magician 0.1.0 is installed, this replaces it and keeps your uploads.

4. Open the app list (swipe up from the bottom of the emulator's screen) and tap
   **Kybernetics** (the red star on graph paper).

Installing with drag-and-drop or `adb` doesn't show Android's "unknown apps" warning; a real
phone does (see part 5).

### Android 17 and the Nearby devices permission

From Android 17 (API 37) on, an app built for it (this one targets API 37) may only connect to
addresses on the local network (your screen at `192.168.x.x`, its hotspot at `192.168.4.1`,
the mock at `10.0.2.2`) if it holds the **Nearby devices** permission
(`ACCESS_LOCAL_NETWORK`). Without it Android drops the connections silently: every request
just times out, while the internet still works. Android 16 and older don't ask for it.

0.2.1 asks at start. On Android 17 the first start shows Android's question, in Android's own
wording for its whole Nearby devices group: "Allow **Kybernetics** to find, connect to, and
determine the relative position of nearby devices?" Tap **Allow**. (The app doesn't use
positions; that part of the sentence is about other devices in the group.)

0.2.0 doesn't ask, so on Android 17 it can't reach any screen. The 0.2.0 tests on the Mac ran in
an Android 16 emulator, which is why it slipped through.

## 3. Feature checklist (in the emulator)

The dock at the bottom has **index**, **show**, **play** and **link**. Each page has its own
tabs under the title (for example link has **screen**, **setup** and **logs**).

**The design (index)**

- [ ] The home page looks like <https://kybernetics.vercel.app> on a phone: KYBERNETICS with the
      red star, the keychain, the slides (pause, pictures, text, callout, shots, forehead,
      bottle) and the cards below.
- [ ] **Dark mode** switches the whole app to dark and back, and stays after you reopen it.
- [ ] The dock takes you to each section, and Android's back gesture goes back a page.

**The Nearby devices permission (Android 17 and newer only)**

- [ ] The first start asks "Allow Kybernetics to find, connect to, and determine the relative
      position of nearby devices?". **Don't allow**: the App log (link → logs) says "local
      network permission: not granted, so Android blocks every request to your screen…", and
      **Connect** can't reach `10.0.2.2`.
- [ ] Android **Settings → Apps → Kybernetics → Permissions → Nearby devices → Allow**, then
      start the app again: the App log's "network now:" line has `"localNetwork":"granted"`, and
      **Connect** works.

**Finding the screen (link → screen)**

- [ ] **Screens on this network** lists `ESPER screen (mock)` · `esper-4d4f43.local` · your
      Mac's address, with a ✓ and "ESPER player 1.23.0, 170×320" (checked with `GET /info`).
      Printers and other `_http._tcp` devices appear under "Not screens". (The Android 16
      emulator on this Mac does see Bonjour from your Wi-Fi. If yours lists nothing, type the
      address as below.)
- [ ] **Use this screen** on the mock: **Your screen on Wi-Fi** says "Sends go to
      http://…/".
- [ ] **Forget**, then type `10.0.2.2` into **Your screen on Wi-Fi** and tap **Connect**. It
      asks `GET /info` first, then shows the player, name (`esper-4d4f43`), size and picture
      space.
- [ ] **Forget**, then try `http://10.0.2.2/` and
      `https://kybernetics.vercel.app/?screen=http%3A%2F%2F10.0.2.2%2F` (a `?screen=` link).
- [ ] `ESPER-4D4F43` and `esper-4d4f43.local` work too when Bonjour does (the App log says it
      was found by discovery).
- [ ] `10.0.2.99` (nothing there): it says it couldn't reach a screen, and why.
- [ ] Connect to `10.0.2.2:8082` as well (the 1.4.0 mock), then use `10.0.2.2` again.
      **Screens you've used** lists both, `esper-4d4f43` and `esper-c0ffee`.

**Pictures (show → Pictures)**

- [ ] **Upload a picture or GIF** opens Android's picker. Drag a few pictures and a GIF onto the
      emulator first (they land in Downloads). Each appears under **My uploads** and stays after
      you close and reopen the app.
- [ ] **Crop**: turn, crop, **Apply**.
- [ ] A big picture (over 2.18 MB) shows the compression choices: **Light / Balanced /
      Strong**, **Show original**.
- [ ] The picked item has a yellow **Selected** badge.
- [ ] Set **Brightness** to about 60%, then **Send over Wi-Fi**: "Getting it ready…", a progress
      bar, then "Done. Your screen is showing it now." and "Sent over Wi-Fi; the screen checked
      its CRC". The badge turns to **On the screen**. The mock's window shows `POST /media` and
      `… CRC 0x… OK`; `http://127.0.0.1/mock` on the Mac shows the picture.
- [ ] Send a GIF too.

**The callout (show → Screens)**

- [ ] Only **Callout** is listed (the website's digital clock needs USB for its time, so the
      app leaves it out). Type a name and description: the preview follows as you type. Send it.

**Text (show → Text)**

- [ ] Pick or make a design, then send it. The mock's window shows `Text design, … bytes, CRC
      0x… OK`.

**Games (play → Shots, Forehead, Bottle)**

- [ ] **Shots:** send the counter. The page follows the count from the screen's log.
- [ ] **Forehead:** pick a deck, send it.
- [ ] **Bottle:** send it.
- [ ] Each send ends with "Done" and the mock prints the kind it stored (Shot counter,
      Forehead, Spin the Bottle).

**An old player (your real screen's 1.4.0)**

- [ ] On link → screen, **Use this screen** on `esper-c0ffee` (`10.0.2.2:8082`).
- [ ] Pictures, a GIF and the callout send as before.
- [ ] Text, Shots, Forehead and Bottle say "Your screen's player (1.4.0) is too old for …: it
      needs … or newer, built with Wi-Fi on", and nothing is sent.
- [ ] Use `esper-4d4f43` again before the next part.

**Several screens at once**

- [ ] On show → Pictures, **Send to** lists both screens. Tick both: the button reads **Send to
      2 screens**. Send: "Done. esper-4d4f43, esper-c0ffee are showing it now." Both mocks'
      windows show the picture arriving.
- [ ] On show → Text with both ticked: it goes to `esper-4d4f43`, and the result names
      `esper-c0ffee` with the "too old" reason.

**Logs (link → logs)**

- [ ] **Your screen's log** updates every second; **Everything** / **Wi-Fi lines**; **Stop** /
      **Start reading**.
- [ ] **What the screen reported**: "Player started", "Built for the devkit-30 board",
      "Picture matches what this app sent", and the rest from the mock's log lines.
- [ ] **App log**: every request with status, size and time; the filters.
- [ ] **Copy**, **Export** ("Saved to Download/Kybernetics/…"; check it in the Files app) and
      **Share** (Android's share sheet) on both logs.

**When things go wrong**

- [ ] `curl "http://127.0.0.1/mock/fail?next=crc"` on the Mac, then send a picture: "The
      picture arrived damaged. Try again.", and the badge stays **Selected**. Try `size`, `drop`,
      `busy`.
- [ ] Stop the first mock (Ctrl+C): after three misses the log says it isn't answering and keeps
      trying every 5 seconds. Start it again: reading carries on, with a note that the screen
      restarted.

**Wi-Fi setup (link → setup), with the set-up mock**

- [ ] Set **Screen's set-up address** to `10.0.2.2:8081`.
- [ ] **Check set-up mode** → "ESPER-5E7A90 is in set-up mode."
- [ ] **Find networks** → HomeWiFi 🔒, CoffeeShop (open), Neighbour, Silent, FarAway.
- [ ] HomeWiFi with a wrong password → the password was wrong; FarAway → it can't see FarAway;
      Silent → it didn't answer.
- [ ] HomeWiFi with `esper1234` → "Your screen is on HomeWiFi at http://…:8081/", and sends now
      go there.
- [ ] **Open Wi-Fi settings** opens Android's Wi-Fi settings.
- [ ] **Allow "Nearby Wi-Fi devices"** shows Android's permission question (Android 13 to 16).
      The app doesn't need it yet. On Android 17 it is in the same Nearby devices group as the
      permission the app asks for at start, so once that is allowed Android may grant this one
      without asking.
- [ ] The password never appears in either log.

**Android's own log**

```bash
adb logcat | grep -E "esper_magician|EsperAndroid"
```

Every request appears there as `esper_magician_lib::http: [http] GET http://10.0.2.2/log?since=… -> 200 (…)`,
with Bonjour (`esper_magician_lib::discovery`), the network events (`EsperAndroid`) and the App
log's lines (`[app]`). (The app's inside names still say esper_magician; only the visible name
changed.)

**Automatic smoke test (optional)**

With the first two mocks running (restart the set-up mock first if it has already joined), this
makes the app press its own buttons and report. On Android 17, allow Nearby devices first
(tap **Allow** once, or grant it from Terminal as below; `adb install -r -g` also grants it).
Without it every step fails with "couldn't connect to 10.0.2.2". Android 16 and older don't
know this permission, so skip the `pm grant` line there.

```bash
adb shell pm grant io.github.espermagician android.permission.ACCESS_LOCAL_NETWORK
```

```bash
adb shell am start -S -n io.github.espermagician/.MainActivity --es autotest '{"discovery":8,"screen":"10.0.2.2","send":["callout","upload","gif","text","shots","forehead","bottle"],"brightness":60,"setup":"10.0.2.2:8081","exportLogs":true}'
```

Then `adb logcat -d | grep autotest`. Each send says "the screen's log reports the same CRC",
and it ends with `autotest: finished with 0 problems`. With `"screen":"10.0.2.2:8082"` instead,
text, shots, forehead and bottle report the "too old" message: that is the right answer for a
1.4.0 player. (On Windows, `scripts\emulator-test.cmd` does all of this, both runs, and checks
the results; WINDOWS.md part 4.)

## 4. Test with your real screen

Your test screen is `esper-49f5c0` (`ESPER-49F5C0`), at `192.168.0.16` on your home Wi-Fi, with
player **1.4.0**: it takes pictures, GIFs and the callout. Text designs and games need a newer
player built with Wi-Fi on (README, "Your screen's player decides what it can take"):
[`firmware/`](firmware/) has 1.23.0 built that way for each board, installed over USB from a
computer. The ESP32-C3 Super Mini one runs on a real C3 (the USB test below); the two DevKit
ones haven't run on a board yet, so their first install is also their first test.

**From the emulator, on your Wi-Fi**

The emulator reaches your home network through your Mac. Your screen should appear under
**Screens on this network**; if not, type `192.168.0.16` into **Your screen on Wi-Fi**. Then send
a picture and check the log and **What the screen reported** as above: the display stays dark
because it's broken.

**The hotspot set-up**

The screen opens its own Wi-Fi, `ESPER-49F5C0` (no password), when it has no Wi-Fi saved or
after 6 failed tries on the saved one. To make that happen without a USB cable, switch off your
router's 2.4 GHz Wi-Fi for a minute (if your router allows it), or take the screen out of range;
within about 20 seconds it opens the hotspot. Switch the router back on.

From the emulator (through your Mac):

1. On your Mac, click the Wi-Fi icon in the menu bar and join **ESPER-49F5C0**. It has no
   internet; that's expected. Your Mac is now off your home network, and so is the emulator.
2. On link → setup keep the address `192.168.4.1`, then **Check set-up mode** and **Find
   networks**. The emulator's requests go out through your Mac to the screen.
3. Pick your home Wi-Fi, type its password, **Join**.
4. When it says "Your screen is on … at http://…", switch the Mac back to your home Wi-Fi and
   press **Check the screen**. The hotspot turns itself off 90 seconds after joining.

From a real phone it is the same, except the phone joins **ESPER-49F5C0** itself: tap **Open
Wi-Fi settings**, join it, and if Android asks whether to stay on a network without internet,
choose to stay. The app sends its requests over that Wi-Fi even though it has no internet (the
App log says "requests go over Wi-Fi … even if it has no internet").

**From a fresh screen, every time: `scripts\usb-test.cmd` (Windows, screen on USB)**

For a computer with no Wi-Fi of its own. Plug the screen in by USB (it needs a player from
[`firmware/`](firmware/)) and run `scripts\emulator-test.cmd` once first: it keeps every send
the app makes in `test-results\<run>\media\`. Then each run of `scripts\usb-test.cmd`:

1. backs up the screen's settings and picture, **wipes them**, restarts it and checks it acts
   like a new screen: "no Wi-Fi saved yet", its hotspot `ESPER-XXXXXX` on, the test card showing,
   and "ready for Wi-Fi details" over Improv;
2. gives it Wi-Fi details over USB. The hotspot page's Join and the USB set-up run the same
   joining code in the player, so this tests what the app's hotspot set-up makes the screen do.
   Without `-Wifi` it uses a network that doesn't exist: the join must fail cleanly with the
   hotspot staying on, and after a restart the screen must try the saved network, give up and
   reopen the hotspot (what happens away from home). With `-Wifi "Your WiFi"` it asks for the
   password, joins for real, and checks this computer reaches the screen through your router;
3. sends it everything the app sent (7 sends: 2 pictures, a GIF, a text design, the shot
   counter, Forehead, Spin the Bottle): over Wi-Fi exactly as the app does with `-Wifi`, else
   written over USB. The screen's log must report the same kind, size and CRC-32 and draw it;
4. tries the live USB controls: gyro, shot counter (count, drink, turn), Spin the Bottle;
5. puts the settings and picture back (`-Keep` leaves the screen as the test left it).

Results go to `test-results\<time>-usb\`: `summary.txt` and the screen's whole `serial.log`.
What it can't do without Wi-Fi on this computer: open the hotspot's own web page. The app's side
of that (Check set-up mode, Find networks, Join) is tested against the mock screen in part 3,
and on a phone by hand below.

**From a fresh screen, by hand (phone + USB)**

1. `scripts\usb-test.cmd -Fresh` backs up the screen, wipes its settings and picture and
   restarts it. The screen shows the test card; the script prints the hotspot's name and the
   folder of the backup.
2. In a second window, `scripts\usb-test.cmd -Watch` shows the screen's log live (it doesn't
   restart the screen). Leave it running.
3. On the phone: in the app, go to link → setup. Tap **Open Wi-Fi settings**, join
   **ESPER-XXXXXX** (no password) and choose to stay on it when Android says it has no internet.
   Back in the app: **Check set-up mode**, **Find networks**, pick your home Wi-Fi, type its
   password, **Join**. The log shows `joining "…"`, then `on Wi-Fi at http://192.168.x.x/` and
   `joined "…" from the setup page; hotspot off in 90 s`.
4. Put the phone back on your home Wi-Fi (Android usually does this itself once the hotspot
   goes) and tap **Check the screen**. The screen should be listed under **Screens on this
   network**.
5. Send a picture, a GIF, a text design and each game. For each, the log shows
   `<kind>, <size> bytes, CRC 0x… OK` and a "drew …" line, and the app's **What the screen
   reported** shows the same CRC.
6. This computer can see it too, through the router, even on a cable: open
   `http://192.168.x.x/info` (the address from step 3) in a browser.
7. Away from home: unplug the screen and power it somewhere your Wi-Fi doesn't reach (or switch
   the router's 2.4 GHz Wi-Fi off). After about 30 seconds the hotspot comes back
   (`can't reach the saved Wi-Fi: opening the setup hotspot`).
8. `scripts\usb-test.cmd -Restore <folder from step 1>` puts the screen back as it was. Or
   run `-Fresh` again to repeat from scratch.

## 5. On a real Android phone

1. Copy the APK to the phone (USB cable, Google Drive, or download it from the GitHub Release
   in the phone's browser; the repo is private, so sign in to GitHub first).
2. Open it. Android asks to allow your browser or file app to **install unknown apps**:
   **Settings**, turn on **Allow from this source**, go back, **Install**.
3. **Google Play Protect** may warn that it doesn't know this app or developer. Tap **More
   details → Install anyway** (wording varies by phone).
   On Android 17, the app's first start asks about **nearby devices**: tap **Allow**, or it
   can't reach your screen (see "Android 17 and the Nearby devices permission" in part 2).
4. Or, with **USB debugging** on (Settings → About phone → tap **Build number** 7 times →
   System → Developer options → USB debugging), plug the phone in and run
   `adb install -r builds/Kybernetics-0.2.0-android.apk`. (That cable only puts the app on the
   phone; the app itself never uses USB.)

**Google's developer verification**, as of December 2026: since 30 September 2026, in Brazil,
Indonesia, Singapore and Thailand, apps from the participating app stores must come from a
registered developer. Installing with `adb` still works there, and so does Android's new
"advanced flow" for installing unverified apps (it adds a few security steps). Google plans to
require verification for apps from every install source in every country during 2027, and
offers free "limited distribution" accounts for hobbyists to share an app with a small number of
devices. Outside those four countries nothing changes yet. See
<https://developer.android.com/developer-verification> for the current rules.
