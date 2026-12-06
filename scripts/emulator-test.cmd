@echo off
rem Installs the APK in the emulator and runs the autotest against the mock screens. See emulator-test.ps1
rem (it takes -Apk, -Avd, -Port, -Headless, -KeepMocks and -StopEmulator).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0emulator-test.ps1" %*
