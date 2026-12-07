@echo off
rem Tests an ESPER screen plugged in by USB, from a fresh screen each run. See usb-test.ps1
rem (it takes -Wifi "name", -Keep and -Port; and -Fresh, -Watch, -Restore for trying set-up on a phone).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0usb-test.ps1" %*
