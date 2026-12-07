# Makes (or tunes) the Android emulator phone the tests use, with Google's own tools: the SDK's
# sdkmanager, avdmanager and emulator, the same ones Android Studio's Device Manager runs.
#
# From the repo folder, in PowerShell or cmd:
#
#   scripts\setup-emulator.cmd              Android 16 (API 36), the everyday test phone: 2.5 GB,
#                                           which keeps the whole emulator under 4 GB of the PC's
#                                           memory
#   scripts\setup-emulator.cmd -Api 37      Android 17, for the Nearby devices permission for the
#                                           local network. The emulator gives it at least 4 GB, so
#                                           it takes about 5 GB of the PC's memory in all
#
# It installs the emulator and the system image if they're missing (about 1.5 GB each image,
# into the SDK folder), makes the phone Kybernetics_API_<api> if there isn't one, and sets it up
# to run well: as little memory as works, the PC's graphics card, and the PC's keyboard for
# typing. Run it again at any time; it only changes what isn't so yet. The phone shows up in
# Android Studio's Device Manager too, and `emulator -avd <name>` starts it.
#
# The emulator itself (graphics, the emulated hardware) takes about 1 GB of the PC's memory on
# top of the phone's. Measured here over a whole test run: Android 16 with 2.5 GB peaked
# at 3.3 GB, with 3 GB at 4.2 GB; Android 17 (4 GB) at 5 GB.
#
# -Api        36 or 37 (default 36)
# -Name       the phone's name (default Kybernetics_API_<api>)
# -RamMB      its memory in MB, 2048 to 4096 (default: 2560 for Android 16, 4096 for 17). The
#             emulator (37.3) runs Android 17 with at least 4096 MB whatever this says, because
#             of the memory it reserves for each app; Android 16 takes what it's given.
# -Recreate   delete the phone and make it again, wiping its apps and data
param(
    [ValidateSet(36, 37)][int]$Api = 36,
    [string]$Name,
    [ValidateRange(2048, 4096)][int]$RamMB,
    [switch]$Recreate
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
. (Join-Path $PSScriptRoot 'windows-env.ps1') -AndroidOnly

if (-not $Name) { $Name = "Kybernetics_API_$Api" }
# Android 17 images get at least 4096 MB from the emulator anyway (it raises hw.ramSize when it
# starts them), so asking for less would only make config.ini disagree with the phone.
$minRam = if ($Api -ge 37) { 4096 } else { 2048 }
if (-not $RamMB) { $RamMB = if ($Api -ge 37) { 4096 } else { 2560 } }
if ($RamMB -lt $minRam) {
    Write-Warning "The emulator runs Android 17 with at least $minRam MB, so $Name gets $minRam MB, not $RamMB."
    $RamMB = $minRam
}
# The system image for each Android version (Google APIs, x86_64: right for Intel and AMD PCs).
$platform = @{ 36 = 'android-36'; 37 = 'android-37.0' }[$Api]
$image = "system-images;$platform;google_apis;x86_64"
$imageDir = Join-Path $env:ANDROID_HOME "system-images\$platform\google_apis\x86_64"

$sdkmanager = Join-Path $env:ANDROID_HOME 'cmdline-tools\latest\bin\sdkmanager.bat'
$avdmanager = Join-Path $env:ANDROID_HOME 'cmdline-tools\latest\bin\avdmanager.bat'
if (-not (Test-Path $sdkmanager)) {
    throw "No sdkmanager in $env:ANDROID_HOME\cmdline-tools\latest\bin. Install the SDK command-line tools (WINDOWS.md, part 2)."
}

# 1. The emulator, adb and the system image.
$missing = @()
if (-not (Test-Path (Join-Path $env:ANDROID_HOME 'emulator\emulator.exe'))) { $missing += 'emulator' }
if (-not (Test-Path (Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'))) { $missing += 'platform-tools' }
if (-not (Test-Path (Join-Path $imageDir 'system.img'))) { $missing += $image }
if ($missing) {
    Write-Host "`n== Installing $($missing -join ', ')" -ForegroundColor Cyan
    # The inner quotes stop cmd splitting the package names at the ';'. sdkmanager asks you to
    # accept a licence the first time; answer it in this window.
    & $sdkmanager ($missing | ForEach-Object { "`"$_`"" })
    if ($LASTEXITCODE -ne 0) { throw "sdkmanager failed (exit code $LASTEXITCODE)." }
} else {
    Write-Host "The emulator and $image are installed."
}

# 2. The phone.
$avdHome = if ($env:ANDROID_AVD_HOME) { $env:ANDROID_AVD_HOME }
           elseif ($env:ANDROID_USER_HOME) { Join-Path $env:ANDROID_USER_HOME 'avd' }
           else { Join-Path $env:USERPROFILE '.android\avd' }
$avdDir = Join-Path $avdHome "$Name.avd"
$config = Join-Path $avdDir 'config.ini'
$running = Get-CimInstance Win32_Process -Filter "Name LIKE 'qemu-system-%'" |
    Where-Object { $_.CommandLine -match "-avd\s+`"?$([regex]::Escape($Name))\b" }
if ($running -and $Recreate) { throw "$Name is running. Close it first (or: adb emu kill)." }
if ($Recreate -and (Test-Path $config)) {
    Write-Host "`n== Deleting $Name" -ForegroundColor Cyan
    & $avdmanager delete avd -n $Name
    if ($LASTEXITCODE -ne 0) { throw "avdmanager couldn't delete $Name." }
}
if (-not (Test-Path $config)) {
    Write-Host "`n== Making $Name ($image, a medium phone)" -ForegroundColor Cyan
    # avdmanager asks whether to make a custom hardware profile: no.
    'no' | & $avdmanager create avd -n $Name -k $image -d medium_phone
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $config)) { throw "avdmanager couldn't make $Name." }
}

# 3. Settings that make it usable: enough memory that Android's System UI doesn't stall, the
# graphics card instead of drawing in software, and the PC's keyboard for typing in the app.
$want = [ordered]@{
    'hw.ramSize'      = "$RamMB"
    'hw.gpu.enabled'  = 'yes'
    'hw.gpu.mode'     = 'auto'
    'hw.keyboard'     = 'yes'
    'hw.cpu.ncore'    = "$([math]::Min(4, [math]::Max(2, [int]([Environment]::ProcessorCount / 2))))"
}
$lines = [Collections.Generic.List[string]](Get-Content $config)
$changed = @()
foreach ($key in $want.Keys) {
    $at = -1
    for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match "^$([regex]::Escape($key))\s*=") { $at = $i; break } }
    $line = "$key=$($want[$key])"
    if ($at -ge 0) {
        if ($lines[$at] -ne $line) { $changed += "$($lines[$at]) -> $line"; $lines[$at] = $line }
    } else {
        $changed += "(new) $line"; $lines.Add($line)
    }
}
if ($changed) {
    if ($running) {
        Write-Warning "$Name is running, so $config was left alone. Close it and run this again to change: $($changed -join '; ')"
    } else {
        [IO.File]::WriteAllLines($config, $lines, (New-Object Text.UTF8Encoding $false))
        Write-Host "`n== Changed in $config" -ForegroundColor Cyan
        $changed | ForEach-Object { Write-Host "  $_" }
    }
} else {
    Write-Host "$Name already has $(($want.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ', ')."
}

# The emulator resumes from its Quick Boot snapshot, which keeps the memory size and graphics it
# was saved with, whatever config.ini now says. Delete a snapshot that doesn't match, so the next
# start is a cold boot (a few minutes) with these settings. The phone's apps and data stay.
$snapshot = Join-Path $avdDir 'snapshots\default_boot'
$snapshotHw = Join-Path $snapshot 'hardware.ini'
if (Test-Path $snapshotHw) {
    $snapshotRam = (Get-Content $snapshotHw | Where-Object { $_ -match '^hw\.ramSize\s*=' } | Select-Object -First 1) -replace '^.*=\s*', ''
    $snapshotGpu = (Get-Content $snapshotHw | Where-Object { $_ -match '^hw\.gpu\.enabled\s*=' } | Select-Object -First 1) -replace '^.*=\s*', ''
    if ($snapshotRam -ne "$RamMB" -or $snapshotGpu -notin @('true', 'yes')) {
        if ($running) {
            Write-Warning "$Name is running from a snapshot with $snapshotRam MB. Close it and run this again to make it start with $RamMB MB."
        } else {
            Remove-Item -Recurse -Force $snapshot
            Write-Host "Deleted the Quick Boot snapshot (it was saved with $snapshotRam MB); the next start is a cold boot with $RamMB MB."
        }
    }
}

Write-Host "`n$Name is ready ($avdDir)." -ForegroundColor Green
Write-Host 'It can show the app, but not set it up: it has no Wi-Fi radio of its own to find a screen''s hotspot (WINDOWS.md part 4).'
Write-Host "Start it with:   emulator -avd $Name   (in scripts\dev-shell.cmd), or Android Studio's Device Manager"
