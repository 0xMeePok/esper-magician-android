# Testing Kybernetics for Android

Everything here is live: a real Android phone, a real screen and its real Wi-Fi. There is no
mock screen and no emulator smoke test any more.

(`npm test` still runs the unit tests on the computer. They use stand-ins for the screen and
for Android, because they run without either; none of that is in the APK.)

Your screen's display may be dark or broken, so don't judge by the glass. Judge by what the app
shows (the screen's answers, its log, the CRC check, **What the screen reported** in **Your
screen's serial output** on each page) and by the screen's own log over USB
(`scripts\usb-test.cmd -Watch`).

## What you need

- **An Android phone.** Android 10 or newer joins the screen's own Wi-Fi from inside the app;
  Android 9 and older join it in Wi-Fi settings (or with the camera and the QR code) instead.
- **A screen with the website's player 1.24.0 or newer** (`public/firmware/esper-1.9/`, signed
  by the website). It always runs its own Wi-Fi, `ESPER-XXXXXX`, with a 12-digit password. A
  screen with an older player has no Wi-Fi of its own: send to it over USB from the phone once
  (part 5), which installs 1.24.0.
- **For the USB part: a cable from the phone to the screen.** A USB-C phone and the C3 or the
  30-pin DevKit: a USB-C to USB-C data cable. The 38-pin DevKit (micro-USB) or a USB-A cable: a
  USB-C OTG adapter. The phone has to support USB host ("OTG"); most do.
- **The app:** `builds/Kybernetics-0.4.2-android.apk` (its SHA-256 is in the `.sha256` next to
  it), or the same file from the repo's **Releases** page. It must be signed: Android won't
  install an `-unsigned.apk`.
- **This Windows PC with the screen on USB**, for reading its log (move the screen's cable to
  the phone for the USB part).
- **For Boards only: a 2.4 GHz Wi-Fi network** (your home Wi-Fi or the phone's hotspot) to put
  screens on together. The screen can't join 5 GHz. Set-up never needs one.

## 1. Put the app on the phone

1. Copy the APK to the phone (Google Drive, a USB cable, or download it from the GitHub Release
   in the phone's browser; the repo is private, so sign in to GitHub first).
2. Open it. Android asks to allow your browser or file app to **install unknown apps**:
   **Settings**, turn on **Allow from this source**, go back, **Install**. An older Kybernetics
   signed with the same key is updated in place.
3. **Google Play Protect** may warn that it doesn't know this app or developer. Tap **More
   details → Install anyway** (wording varies by phone).
4. Or, with **USB debugging** on (Settings → About phone → tap **Build number** 7 times →
   System → Developer options → USB debugging), plug the phone in and run
   `adb install -r builds\Kybernetics-0.4.2-android.apk`. That cable is for the app; the screen's
   own cable is another one (part 5).

## 2. Start from fresh

**The screen.** A new screen shows its join card. One that has been sent to shows its picture
instead; its Wi-Fi is still on, with the same name and password. To read the screen's log over
USB while you test, leave this running in a second window:

```
scripts\usb-test.cmd -Watch
```

It doesn't restart the screen, and keeps a copy in `test-results\<time>-log.txt`. At start the
1.24.0 player logs `own Wi-Fi ESPER-XXXXXX at http://192.168.4.1/`.

(`scripts\usb-test.cmd -Fresh` and the automatic test in part 6 were written for the players
before 1.24.0 and don't know its own Wi-Fi yet.)

**The app.** Set-up shows by itself on the app's first start. To go through it again, tap the
plug at the top right of any page. To start the app from nothing (it also forgets your uploads
and the screen): Android **Settings → Apps → Kybernetics → Storage → Clear storage**.

## 3. Set-up (the first thing the app shows)

Set-up does one thing: it gets the phone onto the screen's own Wi-Fi and connects to the screen
there. It never asks for your home Wi-Fi.

- [ ] On Android 17 and newer, the first start asks about **nearby devices**: **Allow** (see
      "Android 17 and the Nearby devices permission" below).
- [ ] Only set-up shows: "hello!", "let’s get your screen talking to your phone", **Set up my
      screen** and, on a phone that can use USB devices, **It’s plugged into this phone**. No
      dock: no other page until set-up is done, whatever link opened the app. No "already on my
      Wi-Fi" button.
- [ ] The picture of a new screen shows its join card as the real screen draws it, over the
      colour bars: "JOIN WI-FI", `ESPER-A1B2C3`, "PASSWORD", a 12-digit password in amber, a QR
      code and "SCAN TO JOIN".
- [ ] **Set up my screen** → step 1, *power*. The real screen shows the same card with its own
      name and password. **It’s showing a QR code**.
- [ ] Point a phone's camera at the screen's QR code (an iPhone's Camera, or Android's camera or
      Google Lens): it offers to join `ESPER-…` and joins with one tap, no typing.
- [ ] Step 2, *its wi-fi*. The app asks for **Nearby devices** (Android 13 and newer) or
      **Location** (Android 12 and older; Location must also be switched on): **Allow**. The
      screen's Wi-Fi appears, for example **ESPER-118AC0**, with signal bars and its dBm.
      Weak signal? Bring the phone closer: the screen's antenna is tiny.
- [ ] Not listed after 15 seconds: "Not showing up?" with what to check.
- [ ] **Pick** it: a password box (numbers). **Join** stays greyed out under 8 characters.
      Type the password the screen shows, **Join ESPER-…** → Android's own sheet asks to connect
      → **Connect**. The app asks the screen `GET /info` at `192.168.4.1` and moves on by itself.
- [ ] A wrong password, or say no on Android's sheet: "Couldn’t join it: … Check the password,
      or join it with the QR code below."
- [ ] Android 9 and older, or **show how**: the manual steps (scan the QR code or join `ESPER-…`
      in Wi-Fi settings, stay on it although it has no internet, come back), then **I’m on its
      Wi-Fi**.
- [ ] **I’m on its Wi-Fi** while the phone is on another network: "Your screen didn’t answer.
      Check this phone is on your screen’s Wi-Fi (ESPER-…)…" after about 12 seconds.
- [ ] A screen with a player older than 1.24.0: "Your screen’s firmware is too old to use over
      Wi-Fi. Update it once over USB…".
- [ ] **Your screen is ready**, "all set :3", with its name (`ESPER-…`), address
      (`http://192.168.4.1/`), player (`ESPER player 1.24.0`) and board.
- [ ] **Start using Kybernetics** → the home page and the dock. Each send panel says it is
      connected to `ESPER-…`, and **Send over Wi-Fi** sends there.
- [ ] Close the app and open it again: no set-up this time. Join the screen's Wi-Fi and tap
      **Connect** on a send panel to send again.
- [ ] The other way in: **It’s plugged into this phone** → "Send to it over USB" → **Start
      using Kybernetics** → Pictures, with **Send over USB** (part 5).
- [ ] The password appears in neither log (the serial output in the app, and `adb logcat`), and
      the screen was asked nothing but `GET` (the `-Watch` log shows no `@saved`).

## 4. The rest of the app, on your screen

The dock has **index**, **show**, **play** and **link**, as on the website; each section has its
own tabs under the title (link has **Boards** and **Proximity**).

**The design (index)**

- [ ] The home page looks like <https://kybernetics.vercel.app> on a phone: KYBERNETICS with the
      red star, the keychain, the slides and the cards below.
- [ ] **Dark mode** switches the whole app to dark and back, and stays after you reopen it.
- [ ] The dock takes you to each section, and Android's back gesture goes back a page.
- [ ] The small plug at the top right, next to GITHUB, on every page: set-up opens again from its
      start, with **back to the app** beside "set-up". Go a step or two in, then **back to the
      app**: the same page as before, and sending still goes to the same screen. Open it again
      and finish it: the app uses the screen you found this time.

**Pictures (show → Pictures)**

- [ ] **Upload a picture or GIF** opens Android's picker. Each appears under **My uploads** and
      stays after you close and reopen the app.
- [ ] **Crop**: turn, crop, **Apply**.
- [ ] A big picture (over 2.18 MB) shows the compression choices: **Light / Balanced /
      Strong**, **Show original**.
- [ ] Set **Brightness** to about 60%, then **Send over Wi-Fi**: "Getting your picture ready…",
      "Sending over Wi-Fi…" with a moving bar (no percentage, as on the website), then "Done.
      Your screen is showing it now." The `-Watch` log shows `JPEG, … bytes, CRC 0x… OK` and
      `drew JPEG …`, with the same CRC as **What the screen reported**.
- [ ] Send a GIF too (`GIF played … frames`).

**Screens (show → Screens)**

- [ ] **Digital clock** and **Callout**, as on the website. Type a callout name and description:
      the preview follows. Send it.
- [ ] The clock learns the time over USB only (part 5); sent over Wi-Fi it shows that it needs
      the time.

**Text (show → Text)**

- [ ] Pick or make a design, then send it: `Text design, … bytes, CRC 0x… OK`, `drew design …`.

**Games (play → Shots, Forehead, Bottle)**

- [ ] **Shots:** send the counter. The page follows the count from the screen's log.
- [ ] **Forehead:** pick a deck, send it. **Bottle:** send it.

**The screen's log (on each page that sends)**

- [ ] **Your screen's serial output**, connected over its Wi-Fi: its last lines, then each new
      one (`GET /log`).
- [ ] **What the screen reported**: "Player started", "Picture matches what this app sent", and
      the rest.

**When things go wrong**

- [ ] Unplug the screen while connected: after a few misses the panel says "Your screen isn’t
      answering. Is your phone still on its Wi-Fi?". Plug it back in, wait for its Wi-Fi, and
      **Connect** again.

**Update (link → Update)**

- [ ] **Update over Wi-Fi**: with internet, **Download the update** (about 850 KB, signed), then
      join the screen's Wi-Fi, **Connect**, **Send update**: a percentage, then "Updated to …";
      the screen restarts on it. The `-Watch` log shows `update arriving` and `@updated`.
- [ ] The wrong board picked: "This screen is built on the …, but the update you got is for the
      …". Nothing is written.

**Boards (link → Boards): screens on one network**

- [ ] Only here can a screen be put on another network: give it a 2.4 GHz network's name and
      password; its log shows `@network joining …` then `@network joined 192.168.x.x`. Keep the
      phone on that network and connect to the screen at its address there.

## 5. Over USB, from the phone

A USB send installs the player as well as the picture, so it writes the screen's flash. Plug the
screen into the phone (see "What you need").

- [ ] Nothing plugged in, **Send over USB**: "Nothing was sent: no screen is plugged into this
      phone…".
- [ ] Plugged in, **Send over USB**: Android asks "Allow Kybernetics to access …?" (with
      **Always open…** unticked) → **OK**. With two serial devices plugged in, the app first asks
      which one is your screen. Say **Cancel** once: nothing is sent and nothing breaks.
- [ ] "Installing on your screen…" with a percentage and esptool's lines (`Chip is ESP32-C3…`),
      then "Restarting your screen…" and "Done. Your screen is showing it now."
- [ ] After the install the panel shows the screen's own Wi-Fi: "Its own Wi-Fi (for the card in
      the box): ESPER-… password …", read from the screen over USB (`wifi?`). Join it and the
      next send can go over Wi-Fi. The app doesn't ask for your home Wi-Fi.
- [ ] **Show output over USB** (serial output) without sending: the live log, **Restart screen**
      restarts it, **Stop** lets go of it.
- [ ] **Shots** and **Bottle** while plugged in: the live controls change the count / spin the
      bottle on the screen at once.
- [ ] **Digital clock** over USB: the screen says `clock: needs the time` and the app answers;
      the clock shows the phone's time.
- [ ] Unplug part way through an install: "The screen was unplugged. Plug it back in and try
      again." Plug it in and send again: it finishes.
- [ ] **link → Boards / Proximity** need two boards with the website's player (the radio Link). A
      board plugged in with a player from before linking: "Your main screen has firmware from
      before linking…".

## 6. The automatic USB test

`scripts\usb-test.cmd` (`tools/usb-test/usb_test.py`) was written for the players before
1.24.0: it checks for an open set-up hotspot and joins a home Wi-Fi over Improv, neither of which
1.24.0 does. Until it is brought up to date, use `-Watch` for the screen's log and go through
part 3 by hand.

## 7. Android's own log

With USB debugging on and the phone plugged in:

```
adb logcat | findstr /i "esper_magician EsperAndroid EsperUsb"
```

Every request appears as `esper_magician_lib::http: [http] GET http://192.168.x.x/log?since=… -> 200 (…)`,
with the Wi-Fi events, joining the screen's Wi-Fi included (`EsperAndroid`),
USB (`EsperUsb`: allowed, open, lost) and the App log's lines (`[app]`). The app has no page for
its own log any more (the website has none), so this is where it is.

## Android 17 and the Nearby devices permission

From Android 17 (API 37) on, an app built for it (this one targets API 37) may only connect to
addresses on the local network (your screen at `192.168.4.1`, or at `192.168.x.x` on Boards) if
it holds the **Nearby devices** permission (`ACCESS_LOCAL_NETWORK`). Without it Android drops
the connections silently: every request just times out, while the internet still works.
Android 16 and older don't ask for it.

The app asks at start. Android's question is worded for its whole Nearby devices group: "Allow
**Kybernetics** to find, connect to, and determine the relative position of nearby devices?" Tap
**Allow**. (The app doesn't use positions.) If you said no: **Settings → Apps → Kybernetics →
Permissions → Nearby devices → Allow**, then start the app again.

## Google's developer verification

As of December 2026: since 30 September 2026, in Brazil, Indonesia, Singapore and Thailand, apps
from the participating app stores must come from a registered developer. Installing with `adb`
still works there, and so does Android's new "advanced flow" for installing unverified apps (it
adds a few security steps). Google plans to require verification for apps from every install
source in every country during 2027, and offers free "limited distribution" accounts for
hobbyists to share an app with a small number of devices. Outside those four countries nothing
changes yet. See <https://developer.android.com/developer-verification> for the current rules.
