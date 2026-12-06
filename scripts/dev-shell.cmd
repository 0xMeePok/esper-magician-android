@echo off
rem Opens PowerShell in the repo folder with Node 22+, Rust, Java, the Android SDK, adb and the
rem emulator on PATH (see windows-env.ps1). Then npm test, adb, emulator and so on just work.
cd /d "%~dp0.."
powershell -NoExit -NoProfile -ExecutionPolicy Bypass -Command ". '%~dp0windows-env.ps1'"
