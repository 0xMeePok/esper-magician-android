# Testing Kybernetics for Android

Everything here is live: a real Android phone, a real screen and your real Wi-Fi. There is no
mock screen and no emulator smoke test any more. The screen starts from fresh every time
(`scripts\usb-test.cmd -Fresh`), so each run goes through set-up the way a new screen does.

(`npm test` still runs the unit tests on the computer. They use stand-ins for the screen and
for Android, because they run without either; none of that is in the APK.)

Your screen's display may be dark or broken, so don't judge by the glass. Judge by what the app
shows (the screen's answers, its log, the CRC check, **What the screen reported** in **Your
screen's serial output** on each page) and by the screen's own log over USB
(`scripts\usb-test.cmd -Watch`).

## What you need

- **An Android phone.** Android 10 or newer joins the screen's hotspot from inside the app;
  Android 9 and older join it in Wi-Fi settings instead.
- **A screen.** For set-up over its hotspot it needs a player from [`firmware/`](firmware/):
  1.23.0 built with Wi-Fi on. The ESP32-C3 Super Mini needs the build there with its radio
  capped at 10 dBm; the website's build garbles its signal so badly that phones don't list its
  hotspot (firmware/README.md). Over USB from the phone, any board does: the app installs a
  player.
- **For the USB part: a cable from the phone to the screen.** A USB-C phone and the C3 or the
  30-pin DevKit: a USB-C to USB-C data cable. The 38-pin DevKit (micro-USB) or a USB-A cable: a
  USB-C OTG adapter. The phone has to support USB host ("OTG"); most do.
- **The app:** `builds/Kybernetics-0.4.1-android.apk` (its SHA-256 is in the `.sha256` next to
  it), or the same file from the repo's **Releases** page. It must be signed: Android won't
  install an `-unsigned.apk`.
- **This Windows PC with the screen on USB**, for starting the screen fresh and reading its log
  (move the screen's cable to the phone for the USB part).
  A Wi-Fi adapter on the PC is optional: with one, the fresh start also checks the hotspot is
  really on the air.
- **Your home Wi-Fi on 2.4 GHz.** The screen can't join 5 GHz.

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
   `adb install -r builds\Kybernetics-0.4.1-android.apk`. That cable is for the app; the screen's
   own cable is another one (part 5).

## 2. Start from fresh, every time

**The screen.** With the screen on USB:

```
scripts\usb-test.cmd -Fresh
```

It backs up the screen's settings and picture (to `test-results\<time>-fresh\`), wipes them,
restarts the screen and checks it acts like a new one: "no Wi-Fi saved yet", the test card, its
hotspot `ESPER-XXXXXX` on, and then the QR code that joins it. Then it scans with this PC's own Wi-Fi until the hotspot shows up
and prints its signal, for example:

```
ok   starts fresh: hotspot "ESPER-118AC0" is on (no password); the QR code that joins it is showing
ok   its hotspot is on the air: ESPER-118AC0 at -64 dBm on channel 1, in this computer's own Wi-Fi scan
```

If the PC can't see the hotspot, a phone won't either (on a C3 Super Mini, check it runs the
player from `firmware/`). In a second window, leave the screen's log running:

```
scripts\usb-test.cmd -Watch
```

It doesn't restart the screen, and keeps a copy in `test-results\<time>-log.txt`. Afterwards,
`scripts\usb-test.cmd -Restore <folder>` puts back what `-Fresh` saved; or run `-Fresh` again.

**The app.** Set-up shows by itself on the app's first start. To go through it again, tap the
plug at the top right of any page. To start the app from nothing (it also forgets your uploads
and the screen): Android **Settings → Apps → Kybernetics → Storage → Clear storage**.

## 3. Set-up (the first thing the app shows)

- [ ] On Android 17 and newer, the first start asks about **nearby devices**: **Allow** (see
      "Android 17 and the Nearby devices permission" below).
- [ ] Only set-up shows: "hello!", "let’s get your screen talking to your phone", **Set up my
      screen**, **It’s already on my Wi-Fi** and, on a phone that can use USB devices, **It’s
      plugged into this phone**. No dock: no other page until set-up is done, whatever link
      opened the app.
- [ ] The picture of a new screen shows the header "For SetUp" over a thin rule, then "SCAN TO
      JOIN", a QR code, `ESPER-XXXXXX` and "NO PASSWORD", as the real screen draws it.
- [ ] **Set up my screen** → step 1, *power*: the QR code. The screen shows the colour test card
      for a moment, then, once its hotspot is on, "For SetUp" along the top, "SCAN TO JOIN", a QR
      code, its name (for example `ESPER-118AC0`) and "NO PASSWORD". **It’s showing a QR code**.
      The same shows whenever the screen is back in set-up (set-up again from the plug, after
      `-Fresh`).
- [ ] Point a phone's camera at the screen's QR code (an iPhone's Camera, or Android's camera or
      Google Lens): it offers to join `ESPER-118AC0`, and joins with one tap.
- [ ] Step 2, *its wi-fi*. The app asks for **Nearby devices** (Android 13 and newer) or
      **Location** (Android 12 and older; Location must also be switched on): **Allow**. The
      screen's hotspot appears, for example **ESPER-118AC0**, with signal bars and its dBm.
      Weak signal? Bring the phone closer: the screen's antenna is tiny.
- [ ] Not listed after 15 seconds: "Not showing up?" with what to check.
- [ ] **Join** → Android's own sheet asks to connect to ESPER-118AC0 → **Connect**. The app asks
      the screen `GET /status` at `192.168.4.1` and moves on by itself. (Say no on Android's
      sheet once: "Couldn’t join it: …", then join again.)
- [ ] Android 9 and older, or **show how**: the manual steps (join `ESPER-…` in Wi-Fi settings,
      stay on it although it has no internet, come back), then **I’m on its Wi-Fi**.
- [ ] Step 3, *your wi-fi*: "ESPER-118AC0 is listening", then the networks **the screen** sees
      (`GET /scan`), with signal bars; **look again** asks it again. **Another network…** takes a
      typed name.
- [ ] Pick your home Wi-Fi, type a **wrong** password, **Join**: "The password for … was wrong",
      and "Its hotspot is still on". The `-Watch` log shows `couldn't join "…"`.
- [ ] The right password, **Join**: "Your screen is joining …", then step 4. The log shows
      `joining "…"`, then `on Wi-Fi at http://192.168.x.x/` and `hotspot off in 90 s`.
- [ ] Step 4, *find it*: "Your screen is on … at http://192.168.x.x/" and "This phone is going
      back to its usual Wi-Fi by itself" (Android 10 and newer; else put it back yourself).
      Within about 10 seconds: **Your screen is ready**, "all set :3", with its name, address,
      player (`ESPER player 1.23.0`) and screen size.
- [ ] Can't reach it within 90 seconds: "Can’t reach it yet", with **Try again** and **Find it
      another way**.
- [ ] **Start using Kybernetics** → the home page and the dock. Close the app and open it again:
      no set-up this time, and every send panel says "Wi-Fi sends go to http://192.168.x.x/".
- [ ] The other way in: **It’s already on my Wi-Fi** → **Screens on this network** lists it (Bonjour),
      or type its address and **Connect** → **Use this screen** → ready.
- [ ] The third way in: **It’s plugged into this phone** → "Send to it over USB" → **Start
      using Kybernetics** → Pictures, with **Send over USB** (part 5).
- [ ] The password appears in neither log (the serial output in the app, and the `-Watch` log).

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

- [ ] **Your screen's serial output** → **Show log over Wi-Fi**: "Reading the log over Wi-Fi from
      …", its last lines, then each new one; **Wi-Fi lines** / **Everything**; **Stop**.
- [ ] **What the screen reported**: "Player started", "Picture matches what this app sent", and
      the rest.

**When things go wrong**

- [ ] Unplug the screen: after three misses the log says it isn't answering and keeps trying
      every 5 seconds. Plug it back in: reading carries on, with a note that the screen restarted.
- [ ] Away from home: power the screen where your Wi-Fi doesn't reach (or switch the router's
      2.4 GHz off). After about 30 seconds its hotspot comes back (`can't reach the saved Wi-Fi:
      opening the setup hotspot`). Plug it into the phone and send over USB: the app asks for
      the Wi-Fi again.

## 5. Over USB, from the phone

A USB send installs the player as well as the picture, so it writes the screen's flash. Plug the
screen into the phone (see "What you need").

- [ ] Nothing plugged in, **Send over USB**: "Nothing was sent: no screen is plugged into this
      phone…".
- [ ] Plugged in, **Send over USB**: Android asks "Allow Kybernetics to access …?" (with
      **Always open…** unticked) → **OK**. With two serial devices plugged in, the app first asks
      which one is your screen. Say **Cancel** once: nothing is sent and nothing breaks.
- [ ] The serial output shows the screen restarting and its start-up log (it reads which player
      the screen runs), then "Installing on your screen…" with a percentage and esptool's lines
      (`Chip is ESP32-C3…`), then "Restarting your screen…".
- [ ] **A screen with the Wi-Fi player** (the one set-up uses): after the restart, "Change
      pictures over Wi-Fi next time" asks for your Wi-Fi. Enter it, **Connect**: "Joining your
      Wi-Fi…", then "Done… Next time you can send it over Wi-Fi.", and Wi-Fi sends go to its new
      address. **Not now** instead: "Done… To change it over Wi-Fi next time, plug it in again and
      set up Wi-Fi."
- [ ] **A screen with the website's player** (installed from the website): no Wi-Fi question;
      "Done… To change it, plug it in again and send over USB." Its log still says `Wi-Fi off in
      this build`, so it kept its kind.
- [ ] **A board with nothing on it** (or other firmware): it gets the Wi-Fi player, then the
      Wi-Fi question.
- [ ] **Show output over USB** (serial output) without sending: the live log, **Restart screen**
      restarts it, **Stop** lets go of it.
- [ ] **Shots** and **Bottle** while plugged in: the live controls change the count / spin the
      bottle on the screen at once.
- [ ] **Digital clock** over USB: the screen says `clock: needs the time` and the app answers;
      the clock shows the phone's time.
- [ ] Unplug part way through an install: "The screen was unplugged. Plug it back in and try
      again." Plug it in and send again: it finishes.
- [ ] **link → Boards / Proximity** need the website's player on two boards (the radio Link). The
      board plugged in with the Wi-Fi player: "The board plugged in has no Link…".

## 6. The automatic USB test

`scripts\usb-test.cmd` checks the screen's side of set-up with no phone, from fresh each run:

1. backs up the screen's settings and picture, **wipes them**, restarts it and checks it acts
   like a new screen: "no Wi-Fi saved yet", its hotspot on, the test card and then the QR code
   that joins the hotspot (its name, and the code's three finders), and "ready for Wi-Fi details"
   over Improv;
2. scans with this PC's Wi-Fi until the hotspot shows up, and reports its signal (skipped when
   the PC has no Wi-Fi adapter);
3. gives it Wi-Fi details over USB (Improv). The hotspot page's Join (what the app sends) and
   Improv run the same joining code in the player. With `-Wifi "Your WiFi"` it asks for the
   password (it goes to the screen only, never into a file or log), joins for real, and checks
   this PC reaches the screen through your router (`GET /info`). Without `-Wifi` it gives the
   screen a network that isn't there: the join must fail cleanly with the hotspot staying on,
   and after a restart the screen must try it, give up and reopen the hotspot;
4. asks the gyro (`imu?`);
5. puts the settings and picture back (`-Keep` leaves the screen as the test left it).

Results go to `test-results\<time>-usb\`: `summary.txt` and the screen's whole `serial.log`.

## 7. Android's own log

With USB debugging on and the phone plugged in:

```
adb logcat | findstr /i "esper_magician EsperAndroid EsperUsb"
```

Every request appears as `esper_magician_lib::http: [http] GET http://192.168.x.x/log?since=… -> 200 (…)`,
with Bonjour (`esper_magician_lib::discovery`), the Wi-Fi and hotspot events (`EsperAndroid`),
USB (`EsperUsb`: allowed, open, lost) and the App log's lines (`[app]`). The app has no page for
its own log any more (the website has none), so this is where it is.

## Android 17 and the Nearby devices permission

From Android 17 (API 37) on, an app built for it (this one targets API 37) may only connect to
addresses on the local network (your screen at `192.168.x.x`, its hotspot at `192.168.4.1`) if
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
