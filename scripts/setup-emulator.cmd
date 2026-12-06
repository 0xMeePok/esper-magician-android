@echo off
rem Makes or tunes the emulator phone the tests use. See setup-emulator.ps1 (it takes -Api 36 or 37, -RamMB, -Recreate).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-emulator.ps1" %*
