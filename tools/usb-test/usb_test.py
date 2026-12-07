r"""Tests a real ESPER screen plugged into this computer by USB, from a fresh start every run.

    python tools/usb-test/usb_test.py [--port COM3] [--wifi NAME] [--keep]

Run it through scripts\usb-test.cmd, which finds a Python with esptool 5 and pyserial (both come
with ESP-IDF; or: python -m pip install esptool) and asks for the Wi-Fi password itself.

Nothing here stands in for anything: it is the real screen, its real hotspot and your real Wi-Fi.
Every run treats the screen as if it had just come out of the box:

 1. FRESH: backs up the screen's settings (NVS: its saved Wi-Fi) and picture area, wipes both,
    restarts it and checks it does what a new screen does: "no Wi-Fi saved yet", opens its setup
    hotspot ESPER-XXXXXX, shows the test card, and says over Improv it's ready for Wi-Fi details.
 2. ON THE AIR: asks this computer's Wi-Fi adapter for fresh scans (wifi-scan.ps1) until the
    hotspot shows up, and reports its signal: what a phone looking for it sees. Skipped when this
    computer has no Wi-Fi adapter.
 3. SET-UP: gives it Wi-Fi details over USB (Improv Serial, as the website does). The hotspot's
    page (POST /wifi, what the app sends) and Improv both call the same join() in the player.
      - with --wifi NAME (password in ESPER_WIFI_PASSWORD; usb-test.cmd asks for it): joins your
        real Wi-Fi, checks the screen reports its address, then reaches it from this computer
        (GET /info) through your router;
      - without: gives it a network that isn't there, checks it fails cleanly and keeps the
        hotspot on, then restarts it with those details saved and checks it gives up and reopens
        the hotspot (what happens away from home). Then wipes the settings again.
 4. THE GYRO over USB (imu?).
 5. Puts the settings and picture back as they were before the run (unless --keep, which leaves
    the screen as the test left it: on your Wi-Fi if it joined, else fresh).

For trying the app's set-up on a phone: --fresh backs up, wipes and restarts the screen, then
checks its hotspot is on the air; --restore DIR puts that backup back; --watch prints its log.

Everything lands in test-results/<time>-usb/ (or -fresh/): the screen's whole serial log, the
backups and summary.txt. Exit code 0 when every check passed.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import serial
from serial.tools import list_ports

REPO = Path(__file__).resolve().parents[2]
NVS_AT, NVS_SIZE = 0x9000, 0x5000  # firmware/partitions.wifi.csv (the same on the website's layouts)
MEDIA_AT, MEDIA_SIZE = 0x1D0000, 0x230000
CRASH = re.compile(r"Guru Meditation|abort\(\) was called|Backtrace:|Brownout|stack overflow", re.I)
USB_CHIPS = {0x303A: "the chip's own USB (ESP32-C3)", 0x10C4: "CP210x (38-pin DevKit)",
             0x1A86: "CH340 (30-pin DevKit)"}
ANSI = re.compile(r"\x1b\[[0-9;]*m")
MISSING_WIFI = "kybernetics-usb-test"  # a network that isn't there: the away-from-home check
IMPROV_STATE, IMPROV_ERROR, IMPROV_RESULT = 0x01, 0x02, 0x04
IMPROV_STATES = {2: "ready for Wi-Fi details", 3: "joining", 4: "on Wi-Fi"}
WIFI_SCAN = REPO / "tools" / "usb-test" / "wifi-scan.ps1"


class Results:
    def __init__(self, folder: Path):
        self.folder = folder
        self.checks: list[tuple[str, bool, str]] = []
        self.log = (folder / "serial.log").open("a", encoding="utf-8")

    def check(self, name: str, ok: bool, detail: str = "") -> bool:
        self.checks.append((name, ok, detail))
        print(f"  {'ok  ' if ok else 'FAIL'} {name}{': ' + detail if detail else ''}", flush=True)
        return ok

    def note(self, text: str) -> None:
        print(f"  {text}", flush=True)
        self.log.write(f"--- {text}\n")
        self.log.flush()


class Screen:
    """The screen's USB serial port: its log, the commands it takes, and resets."""

    def __init__(self, port: str, results: Results):
        self.port, self.results = port, results
        self.ser: serial.Serial | None = None
        self.pending = b""

    def open(self) -> None:
        deadline = time.monotonic() + 8
        while True:
            try:
                ser = serial.Serial()
                ser.port, ser.baudrate, ser.timeout = self.port, 115200, 0.1
                ser.dtr = False  # GPIO0 / GPIO9 high: start the player, not the ROM's download mode
                ser.rts = False
                ser.open()
                self.ser, self.pending = ser, b""
                return
            except (serial.SerialException, OSError):
                if time.monotonic() > deadline:
                    raise
                time.sleep(0.3)

    def close(self) -> None:
        if self.ser:
            self.ser.close()
            self.ser = None

    def reset(self) -> None:
        """Restarts the chip into the player (EN low, then high)."""
        if not self.ser:
            self.open()
        self.ser.rts = True
        self.ser.dtr = self.ser.dtr  # Windows' usbser.sys only sends a new RTS along with DTR
        time.sleep(0.15)
        self.ser.rts = False
        self.ser.dtr = self.ser.dtr

    def send(self, line: str) -> None:
        self.results.log.write(f">>> {line}\n")
        self.ser.write(line.encode() + b"\n")
        self.ser.flush()

    def lines(self, until: str | None, seconds: float) -> tuple[list[str], bool]:
        """Reads log lines until one matches `until` or time runs out; returns them and whether it matched."""
        pattern = re.compile(until) if until else None
        got: list[str] = []
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            try:
                self.pending += self.ser.read(4096)
            except (serial.SerialException, OSError):
                self.close()
                self.open()
                continue
            while b"\n" in self.pending:
                raw, self.pending = self.pending.split(b"\n", 1)
                line = ANSI.sub("", raw.decode("utf-8", "replace")).rstrip("\r")
                got.append(line)
                self.results.log.write(f"{time.strftime('%H:%M:%S')} {line}\n")
                if pattern and pattern.search(line):
                    self.results.log.flush()
                    return got, True
        self.results.log.flush()
        return got, False

    def improv(self, command: int, payload: bytes = b"", until: int | None = None,
               seconds: float = 3) -> tuple[list[tuple[int, bytes]], list[str]]:
        """Sends an Improv Serial RPC; returns the Improv packets (type, data) and the log lines that
        came back. Stops early once a packet of type `until`, or an error, arrives."""
        body = b"IMPROV" + bytes([1, 0x03, len(payload) + 2, command, len(payload)]) + payload
        self.results.log.write(f">>> Improv command {command}\n")
        self.ser.write(body + bytes([sum(body) & 0xFF]) + b"\n")
        self.ser.flush()
        packets: list[tuple[int, bytes]] = []
        log: list[str] = []
        buf = self.pending
        self.pending = b""
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            buf += self.ser.read(4096)
            while (i := buf.find(b"IMPROV")) >= 0 and len(buf) >= i + 9 and len(buf) >= i + 10 + buf[i + 8]:
                log += self._text(buf[:i])
                kind, length = buf[i + 7], buf[i + 8]
                packets.append((kind, buf[i + 9:i + 9 + length]))
                buf = buf[i + 10 + length:]
            if until is not None and any(k in (until, IMPROV_ERROR) for k, _ in packets):
                break
        cut = buf.rfind(b"\n") + 1
        log += self._text(buf[:cut])
        self.pending = buf[cut:]
        return packets, log

    def _text(self, data: bytes) -> list[str]:
        out = [ANSI.sub("", l.decode("utf-8", "replace")).rstrip("\r") for l in data.split(b"\n") if l.strip()]
        for line in out:
            self.results.log.write(f"{time.strftime('%H:%M:%S')} {line}\n")
        self.results.log.flush()
        return out


def esptool(port: str, *args: str) -> None:
    """Runs esptool, leaving the chip in its flasher afterwards (the next reset starts the player)."""
    command = [sys.executable, "-m", "esptool", "--port", port, "--before", "default-reset",
               "--after", "no-reset", *args]
    done = subprocess.run(command, capture_output=True, text=True)
    if done.returncode:
        raise RuntimeError(f"esptool {' '.join(args)} failed:\n{done.stdout[-1500:]}{done.stderr[-1500:]}")


def find_port() -> str:
    for p in list_ports.comports():
        if p.vid in USB_CHIPS:
            print(f"Screen on {p.device}: {USB_CHIPS[p.vid]}")
            return p.device
    raise SystemExit("No ESP32 found on USB (looked for Espressif, CP210x and CH340 ports). Plug it in, or pass --port.")


def strings(data: bytes) -> list[str]:
    """The strings in an Improv RPC result: command, total length, then length-prefixed strings."""
    out, j = [], 2
    while j < len(data):
        n = data[j]
        out.append(data[j + 1:j + 1 + n].decode("utf-8", "replace"))
        j += 1 + n
    return out


def start(screen: Screen, seconds: float = 12) -> str:
    """Restarts the screen and returns its start-up log, up to a few seconds after the picture."""
    screen.reset()
    lines, _ = screen.lines(r"backlight on", seconds)
    more, _ = screen.lines(None, 3)  # the hotspot comes up after the picture; a GIF loops once
    return "\n".join(lines + more)


QR_LINE = re.compile(r'showing the QR code to join "([^"]+)" \(mask (\d)\): ([0-9a-f]{232})')


def setup_qr(text: str) -> tuple[str, list[list[bool]]] | None:
    """The QR code the screen says it drew to join its hotspot (firmware/patches/setup-qr-code.patch):
    the network's name and its 29 rows of modules, or None if it drew none."""
    found = QR_LINE.search(text)
    if not found:
        return None
    rows = found.group(3)
    return found.group(1), [[(int(rows[y * 8:y * 8 + 8], 16) >> x) & 1 == 1 for x in range(29)] for y in range(29)]


def has_finders(modules: list[list[bool]]) -> bool:
    """A QR code's three finders, where they belong: a sign it was made whole."""
    def finder(x0: int, y0: int) -> bool:
        return all(modules[y0 + y][x0 + x] == (max(abs(x - 3), abs(y - 3)) != 2) for y in range(7) for x in range(7))
    return finder(0, 0) and finder(22, 0) and finder(0, 22)


def improv_state(screen: Screen) -> int | None:
    packets, _ = screen.improv(0x02, until=IMPROV_STATE)
    state = [d[0] for k, d in packets if k == IMPROV_STATE and d]
    return state[-1] if state else None


def http(url: str, timeout: float = 30) -> tuple[int, str]:
    try:
        with urllib.request.urlopen(urllib.request.Request(url), timeout=timeout) as answer:
            return answer.status, answer.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", "replace")


def on_air(r: Results, name: str, seconds: float = 30) -> None:
    """Scans with this computer's Wi-Fi until the hotspot shows up: what a phone looking for it sees."""
    if sys.platform != "win32":
        r.note("on the air: skipped (the scan uses Windows' Wi-Fi)")
        return
    deadline = time.monotonic() + seconds
    while True:
        try:
            done = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(WIFI_SCAN),
                                   "-Match", "^ESPER-"], capture_output=True, text=True, timeout=60)
        except (OSError, subprocess.TimeoutExpired) as error:
            r.note(f"on the air: skipped (couldn't scan: {error})")
            return
        rows = [line.split("\t") for line in done.stdout.splitlines() if line.strip()]
        if not rows and done.returncode:
            r.note(f"on the air: skipped (the scan failed: {done.stderr.strip()[-300:]})")
            return
        if rows and rows[0][0] in ("no-adapter", "no-access"):
            r.note("on the air: skipped (" + ("this computer has no Wi-Fi adapter" if rows[0][0] == "no-adapter"
                                              else f"Windows didn't allow a Wi-Fi scan: {' '.join(rows[0][1:])}") + ")")
            return
        seen = {row[0]: row for row in rows if len(row) >= 3}
        if name in seen:
            _, rssi, channel = seen[name][:3]
            r.check("its hotspot is on the air", True,
                    f"{name} at {rssi} dBm on channel {channel}, in this computer's own Wi-Fi scan")
            return
        if time.monotonic() > deadline:
            others = ", ".join(seen) or "no ESPER- hotspots at all"
            r.check("its hotspot is on the air", False,
                    f"{name} isn't in this computer's Wi-Fi scan after {int(seconds)} s ({others}): a phone won't see it either")
            return
        time.sleep(2)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--port", help="the screen's serial port (default: the first ESP32 found)")
    parser.add_argument("--wifi", help="your Wi-Fi's name, to join for real (password in ESPER_WIFI_PASSWORD)")
    parser.add_argument("--keep", action="store_true", help="leave the screen as the test left it")
    parser.add_argument("--watch", action="store_true", help="only print the screen's log, without restarting it")
    parser.add_argument("--fresh", action="store_true", help="only back up, wipe and restart the screen, for set-up on a phone")
    parser.add_argument("--restore", metavar="DIR", help="only put back the settings and picture backed up in DIR")
    args = parser.parse_args()

    port = args.port or find_port()
    if args.watch:
        return watch(port)
    if args.fresh or args.restore:
        return fresh_or_restore(port, args.restore)
    folder = REPO / "test-results" / f"{time.strftime('%Y%m%d-%H%M%S')}-usb"
    folder.mkdir(parents=True)
    r = Results(folder)
    screen = Screen(port, r)
    print(f"Results in {folder}")

    print("\n== Backing up the screen's settings and picture area")
    esptool(port, "read-flash", hex(NVS_AT), hex(NVS_SIZE), str(folder / "nvs-before.bin"))
    esptool(port, "read-flash", hex(MEDIA_AT), hex(MEDIA_SIZE), str(folder / "media-before.bin"))
    r.note(f"saved nvs-before.bin and media-before.bin ({MEDIA_SIZE // 1024} KB)")

    url = None
    try:
        print("\n== 1. A fresh screen, as if new")
        fresh(port, r)
        screen.open()
        text = start(screen)
        player = re.search(r"ESPER player (\S+) on a (\d+x\d+) screen", text)
        board = re.search(r"board (\S+): ([^,]+)", text)
        hotspot = re.search(r'hotspot on: join "([^"]+)"', text)
        r.check("player starts", bool(player), f"{player.group(1)} on a {player.group(2)} screen" if player else "no 'ESPER player' line")
        r.check("board", bool(board), f"{board.group(1)} ({board.group(2)})" if board else "no board line")
        gyro = re.search(r"gyro board: (\S+)", text)
        r.note(f"gyro board: {gyro.group(1) if gyro else 'none found'}")
        r.check("no crash at start", not CRASH.search(text))
        if not re.search(r"wifi:mode|no Wi-Fi saved", text):
            r.check("Wi-Fi on in this player", False, "built with Wi-Fi off: install a player from firmware/")
            return 1
        r.check("says no Wi-Fi saved yet", "no Wi-Fi saved yet" in text)
        r.check("opens its setup hotspot", bool(hotspot), f'"{hotspot.group(1)}", no password, http://192.168.4.1/' if hotspot else "no 'hotspot on' line")
        r.check("shows the test card (no picture yet)", "no picture yet: showing the test card" in text)
        qr = setup_qr(text)
        r.check("then a QR code that joins its hotspot", bool(qr and hotspot and qr[0] == hotspot.group(1) and has_finders(qr[1])),
                f'for "{qr[0]}", 29 by 29' if qr else "no QR code line: install the player from firmware/")
        packets, _ = screen.improv(0x03, until=IMPROV_RESULT)
        info = [d for k, d in packets if k == IMPROV_RESULT]
        r.check("Improv: what it is", bool(info), ", ".join(strings(info[0])) if info else "no answer")
        state = improv_state(screen)
        r.check("Improv: ready for Wi-Fi details", state == 2, IMPROV_STATES.get(state, f"state {state}"))

        print("\n== 2. Its hotspot, as a phone looking for it sees it")
        if hotspot:
            on_air(r, hotspot.group(1))
        else:
            r.note("on the air: skipped (no hotspot name in its log)")

        print("\n== 3. Set-up: Wi-Fi details over USB (the same join the hotspot page runs)")
        if args.wifi:
            url = join_real(screen, r, args.wifi, os.environ.get("ESPER_WIFI_PASSWORD", ""))
        else:
            join_missing(screen, port, r)

        print("\n== 4. The gyro over USB")
        screen.send("imu?")
        lines, ok = screen.lines(r"imu: .*accel", 4)
        r.check("imu? answers", ok, next((l.split("imu: ", 1)[1] for l in lines if "accel" in l), "no answer (no gyro board?)"))
    finally:
        screen.close()
        if args.keep:
            print("\n== Leaving the screen as the test left it (--keep)")
            r.note(f"on your Wi-Fi at {url}" if url else "fresh: no Wi-Fi saved, the test card showing")
        else:
            print("\n== 5. Putting its settings and picture back")
            esptool(port, "write-flash", hex(NVS_AT), str(folder / "nvs-before.bin"),
                    hex(MEDIA_AT), str(folder / "media-before.bin"))
            screen.open()
            text = start(screen)
            screen.close()
            shown = re.search(r"[A-Z][\w ]*, \d+ bytes, CRC 0x[0-9a-f]+ OK", text)
            r.check("starts again as before", "ESPER player" in text and not CRASH.search(text),
                    shown.group(0) if shown else "showing the test card" if "test card" in text else "started")
    return finish(r)


def fresh(port: str, r: Results) -> None:
    """Wipes the saved settings (Wi-Fi included) and the picture: what a new screen has."""
    esptool(port, "erase-region", hex(NVS_AT), hex(NVS_SIZE))
    esptool(port, "erase-region", hex(MEDIA_AT), "0x1000")
    r.note("wiped its settings (NVS, with any saved Wi-Fi) and its picture")


def join_real(screen: Screen, r: Results, name: str, password: str) -> str | None:
    r.note(f'joining "{name}" (up to 40 s)...')
    ssid, secret = name.encode(), password.encode()
    payload = bytes([len(ssid)]) + ssid + bytes([len(secret)]) + secret
    packets, log = screen.improv(0x01, payload, until=IMPROV_RESULT, seconds=40)
    more, _ = screen.lines(None, 2)
    text = "\n".join(log + more)
    result = [strings(d) for k, d in packets if k == IMPROV_RESULT]
    errors = [d[0] for k, d in packets if k == IMPROV_ERROR and d]
    address = re.search(r"on Wi-Fi at (http://[\d.]+/)", text)
    url = (result[0][0] if result and result[0] else None) or (address.group(1) if address else None)
    why = re.search(r"couldn't join \"[^\"]*\": ([^\n]+)", text)
    if not r.check(f'joins "{name}"', bool(url),
                   url or (why.group(1) if why else f"Improv error {errors[-1]}" if errors else "no answer in 40 s")):
        return None
    state = improv_state(screen)
    r.check("Improv: on Wi-Fi", state == 4, IMPROV_STATES.get(state, f"state {state}"))
    try:
        status, body = http(url + "info", timeout=10)
        info = json.loads(body) if status == 200 else {}
        reached = r.check("reached from this computer (GET /info)", status == 200,
                          f"{info.get('firmware')} {info.get('version')}, {info.get('hostname')}.local, "
                          f"{info.get('screen', {}).get('width')}x{info.get('screen', {}).get('height')}")
    except OSError as error:
        reached = r.check("reached from this computer (GET /info)", False,
                          f"{error}: this computer may not be on the same network (a guest Wi-Fi, or a router "
                          "that keeps wireless devices apart)")
    return url if reached else None


def join_missing(screen: Screen, port: str, r: Results) -> None:
    r.note(f'no -Wifi given: giving it a network that isn\'t there ("{MISSING_WIFI}"), up to 40 s...')
    payload = bytes([len(MISSING_WIFI)]) + MISSING_WIFI.encode() + bytes([0])
    packets, log = screen.improv(0x01, payload, until=IMPROV_RESULT, seconds=40)
    more, _ = screen.lines(None, 2)
    text = "\n".join(log + more)
    why = re.search(rf'couldn\'t join "{MISSING_WIFI}": ([^\n]+)', text)
    refused = any(k == IMPROV_ERROR and d[:1] == b"\x03" for k, d in packets)
    r.check("join runs, then fails cleanly", bool(why) and refused and not CRASH.search(text),
            (why.group(1) if why else "no 'couldn't join' line") + ("; Improv: unable to connect" if refused else "; no Improv error"))
    r.check("hotspot stays on after a failed join", "hotspot off" not in text)
    state = improv_state(screen)
    r.check("Improv: ready for new details", state == 2, IMPROV_STATES.get(state, f"state {state}"))

    r.note("restarting with those details saved: it should give up and reopen the hotspot (up to 90 s)...")
    screen.reset()
    lines, reopened = screen.lines(r"can't reach the saved Wi-Fi: opening the setup hotspot", 90)
    more, _ = screen.lines(r"hotspot on:", 5)
    text = "\n".join(lines + more)
    r.check(f'tries the saved Wi-Fi "{MISSING_WIFI}"', f'joining saved Wi-Fi "{MISSING_WIFI}"' in text)
    r.check("gives up and reopens the hotspot", reopened and "hotspot on:" in text,
            "as when you take it away from home" if reopened else "no 'opening the setup hotspot' line in 90 s")
    screen.close()
    esptool(port, "erase-region", hex(NVS_AT), hex(NVS_SIZE))
    r.note("wiped those Wi-Fi details again: fresh")
    screen.open()


def fresh_or_restore(port: str, restore: str | None) -> int:
    """--fresh: backs up the settings and picture, wipes them, restarts the screen as if new and
    checks its hotspot is on the air. --restore DIR: writes back a --fresh (or test run) backup."""
    if restore:
        folder = Path(restore).resolve()
        if not (folder / "nvs-before.bin").exists() or not (folder / "media-before.bin").exists():
            raise SystemExit(f"No nvs-before.bin and media-before.bin in {folder}")
        print(f"Putting back the settings and picture saved in {folder}...")
    else:
        folder = REPO / "test-results" / f"{time.strftime('%Y%m%d-%H%M%S')}-fresh"
        folder.mkdir(parents=True)
        print(f"Backing up the settings and picture to {folder}...")
    r = Results(folder)
    if restore:
        esptool(port, "write-flash", hex(NVS_AT), str(folder / "nvs-before.bin"),
                hex(MEDIA_AT), str(folder / "media-before.bin"))
    else:
        esptool(port, "read-flash", hex(NVS_AT), hex(NVS_SIZE), str(folder / "nvs-before.bin"))
        esptool(port, "read-flash", hex(MEDIA_AT), hex(MEDIA_SIZE), str(folder / "media-before.bin"))
        fresh(port, r)
    screen = Screen(port, r)
    screen.open()
    text = start(screen)
    screen.close()
    hotspot = re.search(r'hotspot on: join "([^"]+)"', text)
    joining = re.search(r'joining saved Wi-Fi "([^"]+)"', text)
    if restore:
        r.check("starts again", "ESPER player" in text and not CRASH.search(text),
                f'joining its saved Wi-Fi "{joining.group(1)}"' if joining else
                f'no Wi-Fi saved: hotspot "{hotspot.group(1)}"' if hotspot else "started")
    else:
        shows = "the QR code that joins it is showing" if setup_qr(text) else "the test card is showing"
        r.check("starts fresh", "no Wi-Fi saved yet" in text and bool(hotspot),
                f'hotspot "{hotspot.group(1)}" is on (no password); {shows}' if hotspot else "no hotspot line")
        if hotspot:
            on_air(r, hotspot.group(1))
        print(f"\nTo put it back afterwards: scripts\\usb-test.cmd -Restore {folder}")
    r.log.close()
    return 0 if all(ok for _, ok, _ in r.checks) else 1


def watch(port: str) -> int:
    """Prints the screen's log as it comes, for testing by hand (Ctrl+C to stop). Opening the port
    this way doesn't restart the screen; it also keeps a copy in test-results/<time>-log.txt."""
    path = REPO / "test-results" / f"{time.strftime('%Y%m%d-%H%M%S')}-log.txt"
    path.parent.mkdir(exist_ok=True)
    print(f"The screen's log on {port} (Ctrl+C to stop); a copy goes to {path}\n", flush=True)
    screen, pending = None, b""
    with path.open("a", encoding="utf-8") as log:
        try:
            while True:
                if screen is None:
                    try:
                        screen = serial.Serial()
                        screen.port, screen.baudrate, screen.timeout = port, 115200, 0.2
                        screen.dtr = screen.rts = False
                        screen.open()
                    except (serial.SerialException, OSError):
                        screen = None
                        time.sleep(0.5)
                        continue
                try:
                    pending += screen.read(4096)
                except (serial.SerialException, OSError):
                    screen.close()
                    screen = None
                    print("(the screen's USB went away: waiting for it)", flush=True)
                    continue
                while b"\n" in pending:
                    raw, pending = pending.split(b"\n", 1)
                    line = f"{time.strftime('%H:%M:%S')} {ANSI.sub('', raw.decode('utf-8', 'replace')).rstrip()}"
                    print(line, flush=True)
                    log.write(line + "\n")
                    log.flush()
        except KeyboardInterrupt:
            return 0


def finish(r: Results) -> int:
    failed = [c for c in r.checks if not c[1]]
    summary = [f"{'ok  ' if ok else 'FAIL'} {name}{': ' + detail if detail else ''}" for name, ok, detail in r.checks]
    (r.folder / "summary.txt").write_text("\n".join(summary) + "\n", encoding="utf-8")
    r.log.close()
    print(f"\nResults: {r.folder}")
    if failed:
        print(f"{len(failed)} of {len(r.checks)} checks failed.")
        return 1
    print(f"All {len(r.checks)} checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
