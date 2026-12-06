@echo off
rem Builds the release APK on Windows. See build-android.ps1 (it takes -SkipTests and -RequireSigning).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-android.ps1" %*
