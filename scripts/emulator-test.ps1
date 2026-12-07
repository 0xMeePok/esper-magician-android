# Tests the APK in the Android emulator against the mock screens, with no tapping: the Windows
# version of TESTING.md's autotest, in one command. From the repo folder, in PowerShell or cmd:
#
#   scripts\emulator-test.cmd
#
# It:
#   1. picks the newest APK in builds\ (or -Apk), and signs a copy with the debug key if it's
#      unsigned, since Android won't install an unsigned APK;
#   2. starts the three mock screens on this PC, listening on 127.0.0.1 only: a screen on Wi-Fi
#      (port 80), one in set-up mode (8081) and one with the old 1.4.0 player (8082);
#   3. starts the emulator phone (made by setup-emulator.cmd) unless one is running, and waits for
#      Android to finish starting and then to calm down (a just-started emulator is busy for
#      several minutes, and apps can stall then);
#   4. installs the APK with every permission granted (on Android 17 that includes Nearby devices,
#      which the app needs for the local network; TESTING.md has the by-hand check of the dialog);
#   5. runs the autotest twice. The full run sends all seven kinds of screen to the Wi-Fi mock,
#      sets the brightness, does the Wi-Fi set-up with a wrong and then the right password, and
#      exports the log: it must end with 0 problems. Then against the 1.4.0 player, where text,
#      shots, forehead and bottle must each be refused as "too old" and the rest must arrive.
#
# Everything lands in test-results\<time>-<phone>\: the autotest lines, the whole logcat, a
# screenshot after each run, the mocks' logs, every send whole (media\, for scripts\usb-test.cmd)
# and summary.txt. If Android reports the app (or the
# phone's System UI) "not responding" or crashing during a run, it says so as a warning. The
# emulator stays open afterwards; the mocks are stopped. Exit code 0 when both runs came out as
# they should.
#
# -Apk            the APK to test (default: the newest builds\Kybernetics-*-android*.apk)
# -Avd            the emulator phone to start if none is running (default Kybernetics_API_36, the
#                 Android 16 phone, about 3.3 GB of the PC's memory; Kybernetics_API_37, Android
#                 17, takes about 5 GB but is the one with the Nearby devices permission)
# -Port           the Wi-Fi mock's port, if something else has 80 (default 80)
# -Headless       start the emulator without its window
# -KeepMocks      leave the mock screens running afterwards, for trying things by hand (until
#                 the window this ran in is closed)
# -StopEmulator   close the emulator at the end
param(
    [string]$Apk,
    [string]$Avd = 'Kybernetics_API_36',
    [ValidateRange(1, 65535)][int]$Port = 80,
    [switch]$Headless,
    [switch]$KeepMocks,
    [switch]$StopEmulator,
    [int]$BootTimeoutSeconds = 420,
    [int]$SettleTimeoutSeconds = 600,
    [double]$SettleLoad = 4,
    [int]$RunTimeoutSeconds = 300
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
Set-Location $repo
. (Join-Path $PSScriptRoot 'windows-env.ps1') -AndroidOnly

$package = 'io.github.espermagician'
$activity = "$package/.MainActivity"

function Write-Step([string]$what) { Write-Host "`n== $what" -ForegroundColor Cyan }

# Runs a native tool and returns its output (stdout and stderr) as strings. Windows PowerShell
# turns a native tool's stderr into errors under 'Stop', and adb and apksigner both write there.
function Invoke-Tool([string]$exe, [string[]]$arguments) {
    $eap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { $out = & $exe @arguments 2>&1 | ForEach-Object { "$_" } }
    finally { $ErrorActionPreference = $eap }
    $script:toolExit = $LASTEXITCODE
    return $out
}
$adbExe = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
function Invoke-Adb([string[]]$arguments) {
    if ($script:serial) { $arguments = @('-s', $script:serial) + $arguments }
    # adb passes on the phone's UTF-8 (the app writes "170×320"); Windows PowerShell would read it
    # in the console's code page and print "170├ù320".
    $encoding = [Console]::OutputEncoding
    try { [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false } catch { }
    try { Invoke-Tool $adbExe $arguments }
    finally { try { [Console]::OutputEncoding = $encoding } catch { } }
}

# 1. The APK -------------------------------------------------------------------------------------
if (-not $Apk) {
    $newest = Get-ChildItem builds -Filter 'Kybernetics-*-android*.apk' -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $newest) { throw 'No APK in builds\. Build one with scripts\build-android.cmd, or give -Apk.' }
    $Apk = $newest.FullName
}
$Apk = (Resolve-Path $Apk).Path
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$results = Join-Path $repo "test-results\$stamp-$Avd"
New-Item -ItemType Directory -Force $results | Out-Null
$summary = [Collections.Generic.List[string]]::new()
$summary.Add("Kybernetics emulator test, $(Get-Date -Format 'yyyy-MM-dd HH:mm')")
$summary.Add("APK: $Apk")
$summary.Add("SHA-256: $((Get-FileHash $Apk -Algorithm SHA256).Hash.ToLower())")

$buildTools = Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') -Directory |
    Sort-Object { [version]($_.Name -replace '-.*$', '') } -Descending | Select-Object -First 1
$apksigner = Join-Path $buildTools.FullName 'apksigner.bat'
$zipalign = Join-Path $buildTools.FullName 'zipalign.exe'

Write-Step "APK: $(Split-Path $Apk -Leaf)"
$certs = Invoke-Tool $apksigner @('verify', '--print-certs', $Apk)
if ($script:toolExit -eq 0) {
    $digest = ($certs | Where-Object { $_ -match 'certificate SHA-256 digest:' } | Select-Object -First 1) -replace '.*digest:\s*', ''
    Write-Host "Signed, certificate SHA-256 $digest"
    $summary.Add("Signed by certificate SHA-256 $digest")
    $installApk = $Apk
} else {
    # Unsigned (a build without the release key): sign a copy with the debug key, as Android
    # Studio does. A debug-signed app can't update a release-signed one, so the install below
    # uninstalls the old one first when it has to.
    $userHome = if ($env:ANDROID_USER_HOME) { $env:ANDROID_USER_HOME } else { Join-Path $env:USERPROFILE '.android' }
    $debugKey = Join-Path $userHome 'debug.keystore'
    if (-not (Test-Path $debugKey)) {
        Write-Host "Making the debug key $debugKey"
        $keytool = Join-Path $env:JAVA_HOME 'bin\keytool.exe'
        Invoke-Tool $keytool @('-genkeypair', '-keystore', $debugKey, '-storepass', 'android', '-alias', 'androiddebugkey',
            '-keypass', 'android', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
            '-dname', 'CN=Android Debug,O=Android,C=US') | Out-Null
        if ($script:toolExit -ne 0) { throw "keytool couldn't make $debugKey." }
    }
    $name = (Split-Path $Apk -Leaf) -replace '(-unsigned)?\.apk$', '-debugsigned.apk'
    $aligned = Join-Path $results ($name -replace '\.apk$', '-aligned.apk')
    $installApk = Join-Path $results $name
    Invoke-Tool $zipalign @('-p', '-f', '4', $Apk, $aligned) | Out-Null
    if ($script:toolExit -ne 0) { throw 'zipalign failed.' }
    $out = Invoke-Tool $apksigner @('sign', '--ks', $debugKey, '--ks-pass', 'pass:android', '--ks-key-alias', 'androiddebugkey',
        '--key-pass', 'pass:android', '--out', $installApk, $aligned)
    if ($script:toolExit -ne 0) { $out; throw 'apksigner failed.' }
    Remove-Item $aligned, "$installApk.idsig" -ErrorAction SilentlyContinue
    Write-Host "Unsigned, so testing a copy signed with the debug key: $installApk"
    $summary.Add("Unsigned; tested a copy signed with the debug key ($debugKey)")
}

# 2. The mock screens ----------------------------------------------------------------------------
$python = Get-Command python, python3, py -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -notlike '*\WindowsApps\*' } | Select-Object -First 1
if (-not $python) { throw 'Python 3 not found. Install it (WINDOWS.md, part 2) and make sure python is on PATH.' }

$mocks = @(
    # The Wi-Fi mock keeps every send whole in media\, which scripts\usb-test.cmd writes to a real
    # screen over USB.
    @{ Name = 'wifi'; Port = $Port; Args = @('--save-media', (Join-Path $results 'media')) },
    @{ Name = 'setup'; Port = 8081; Args = @('--mode', 'hotspot', '--code', '5e7a90') },
    @{ Name = 'old-player'; Port = 8082; Args = @('--player', '1.4.0', '--code', 'c0ffee') }
)
Write-Step 'Starting the mock screens'
$mockProcesses = @()
try {
    foreach ($mock in $mocks) {
        # A mock left over from an earlier run is stopped, so set-up mode starts fresh; anything
        # else on the port is a clash.
        $owner = Get-NetTCPConnection -LocalPort $mock.Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($owner) {
            $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId = $($owner.OwningProcess)").CommandLine
            if ($cmd -match 'mock_screen\.py') {
                Stop-Process -Id $owner.OwningProcess -Force
                Start-Sleep -Milliseconds 500
            } else {
                throw "Port $($mock.Port) is in use by another program (process $($owner.OwningProcess)). For the Wi-Fi mock, pick another with -Port 8080."
            }
        }
        $arguments = @('-u', 'tools\mock-screen\mock_screen.py', '--port', $mock.Port, '--bind', '127.0.0.1',
            '--advertise-ip', '10.0.2.2', '--no-mdns') + $mock.Args
        $mockProcesses += Start-Process -FilePath $python.Source -ArgumentList $arguments -WorkingDirectory $repo -PassThru `
            -NoNewWindow -RedirectStandardOutput (Join-Path $results "mock-$($mock.Name).log") `
            -RedirectStandardError (Join-Path $results "mock-$($mock.Name).err.log")
    }
    foreach ($mock in $mocks) {
        $deadline = (Get-Date).AddSeconds(15)
        while ($true) {
            $client = New-Object Net.Sockets.TcpClient
            try { $client.Connect('127.0.0.1', $mock.Port); break } catch { } finally { $client.Dispose() }
            if ((Get-Date) -gt $deadline) {
                Get-Content (Join-Path $results "mock-$($mock.Name).err.log") -ErrorAction SilentlyContinue
                throw "The $($mock.Name) mock didn't start on port $($mock.Port)."
            }
            Start-Sleep -Milliseconds 300
        }
        Write-Host ("{0,-11} 127.0.0.1:{1}, which the emulator reaches as 10.0.2.2:{1}" -f $mock.Name, $mock.Port)
    }

    # 3. The emulator ----------------------------------------------------------------------------
    Write-Step 'The emulator'
    $script:serial = $null
    Invoke-Adb @('start-server') | Out-Null
    $devices = Invoke-Adb @('devices') | Where-Object { $_ -match '^(emulator-\d+)\s+device$' } | ForEach-Object { ($_ -split '\s+')[0] }
    if ($devices) {
        $script:serial = @($devices)[0]
        $running = (Invoke-Adb @('emu', 'avd', 'name') | Select-Object -First 1).Trim()
        Write-Host "Using the emulator that's running: $running ($script:serial)"
        $Avd = $running
    } else {
        $emulator = Join-Path $env:ANDROID_HOME 'emulator\emulator.exe'
        $emuArgs = @('-avd', $Avd, '-no-boot-anim')
        if ($Headless) { $emuArgs += '-no-window' }
        $known = Invoke-Tool $emulator @('-list-avds')
        if ($known -notcontains $Avd) { throw "There's no emulator phone called $Avd. Make it with scripts\setup-emulator.cmd." }
        Write-Host "Starting $Avd (the first start takes a few minutes; its log is in a minimized window)"
        # In a window of its own, so it stays open after this script and its window have gone.
        Start-Process -FilePath $emulator -ArgumentList $emuArgs -WindowStyle $(if ($Headless) { 'Hidden' } else { 'Minimized' })
    }
    $deadline = (Get-Date).AddSeconds($BootTimeoutSeconds)
    while ($true) {
        if (-not $script:serial) {
            $script:serial = Invoke-Adb @('devices') | Where-Object { $_ -match '^(emulator-\d+)\s+device$' } |
                ForEach-Object { ($_ -split '\s+')[0] } | Select-Object -First 1
        }
        if ($script:serial -and ((Invoke-Adb @('shell', 'getprop', 'sys.boot_completed')) -join '').Trim() -eq '1') { break }
        if ((Get-Date) -gt $deadline) { throw "The emulator didn't finish starting in $BootTimeoutSeconds seconds (its log is in its own window)." }
        Start-Sleep -Seconds 3
    }
    # Just after starting, the emulator is very busy for a few minutes (Google Play services sets
    # itself up), and an app started then can stall long enough for Android to call it "not
    # responding". Wait for the 1-minute load average to come down first.
    $settleBy = (Get-Date).AddSeconds($SettleTimeoutSeconds)
    $shown = $false
    while ($true) {
        $load = [double]((((Invoke-Adb @('shell', 'cat', '/proc/loadavg')) -join ' ').Trim() -split '\s+')[0])
        if ($load -lt $SettleLoad) { break }
        if ((Get-Date) -gt $settleBy) { Write-Warning "The emulator is still busy (load $load); going ahead anyway."; break }
        if (-not $shown) { Write-Host "Waiting for the emulator to settle (load $load, waiting for under $SettleLoad)"; $shown = $true }
        Start-Sleep -Seconds 10
    }
    $release = ((Invoke-Adb @('shell', 'getprop', 'ro.build.version.release')) -join '').Trim()
    $sdkLevel = [int](((Invoke-Adb @('shell', 'getprop', 'ro.build.version.sdk')) -join '').Trim())
    Write-Host "Android $release (API $sdkLevel) on $script:serial is up."
    $summary.Add("Emulator: $Avd, Android $release (API $sdkLevel)")
    Invoke-Adb @('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP') | Out-Null
    Invoke-Adb @('shell', 'wm', 'dismiss-keyguard') | Out-Null

    # 4. Install -----------------------------------------------------------------------------------
    Write-Step 'Installing'
    $out = Invoke-Adb @('install', '-r', '-g', $installApk)
    if (($out -join ' ') -match 'INSTALL_FAILED_UPDATE_INCOMPATIBLE') {
        Write-Warning 'The installed app is signed with another key; uninstalling it first (its saved screens and settings go too).'
        Invoke-Adb @('uninstall', $package) | Out-Null
        $out = Invoke-Adb @('install', '-r', '-g', $installApk)
    }
    if (($out -join ' ') -notmatch 'Success') { $out; throw 'adb install failed.' }
    $version = ((Invoke-Adb @('shell', 'dumpsys', 'package', $package)) | Where-Object { $_ -match 'versionName=' } |
        Select-Object -First 1) -replace '.*versionName=', ''
    Write-Host "Installed $package $version"
    $summary.Add("Installed: $package $version")
    if ($sdkLevel -ge 37) {
        $granted = (Invoke-Adb @('shell', 'dumpsys', 'package', $package)) -match 'ACCESS_LOCAL_NETWORK: granted=true'
        Write-Host "Nearby devices (ACCESS_LOCAL_NETWORK) granted: $([bool]$granted)"
        $summary.Add("ACCESS_LOCAL_NETWORK granted: $([bool]$granted)")
    } else {
        $summary.Add("Android $release has no ACCESS_LOCAL_NETWORK permission; the app shouldn't ask for it")
    }

    # 5. The autotest runs -------------------------------------------------------------------------
    $all = @('callout', 'upload', 'gif', 'text', 'shots', 'forehead', 'bottle')
    $screen = if ($Port -eq 80) { '10.0.2.2' } else { "10.0.2.2:$Port" }
    $runs = @(
        @{ Name = 'full'; Plan = [ordered]@{ screen = $screen; send = $all; brightness = 60; setup = '10.0.2.2:8081'; exportLogs = $true }
           TooOld = @() },
        @{ Name = 'old-player'; Plan = [ordered]@{ screen = '10.0.2.2:8082'; send = $all }
           TooOld = @('text', 'shots', 'forehead', 'bottle') }
    )
    $passed = $true
    foreach ($run in $runs) {
        Write-Step "Autotest, $($run.Name) run"
        $json = $run.Plan | ConvertTo-Json -Compress
        # The plan goes to the phone in a little shell script, so no quoting is lost on the way.
        $sh = Join-Path $results "autotest-$($run.Name).sh"
        [IO.File]::WriteAllText($sh, "am start -S -W -n $activity --es autotest '$json'`n", (New-Object Text.UTF8Encoding $false))
        Invoke-Adb @('push', $sh, '/data/local/tmp/kyb-autotest.sh') | Out-Null
        Invoke-Adb @('logcat', '-c') | Out-Null
        Write-Host $json
        Invoke-Adb @('shell', 'sh', '/data/local/tmp/kyb-autotest.sh') | Out-Null

        $deadline = (Get-Date).AddSeconds($RunTimeoutSeconds)
        $problems = $null
        do {
            Start-Sleep -Seconds 3
            $log = Invoke-Adb @('logcat', '-d')
            $finished = $log | Where-Object { $_ -match 'autotest: finished with (\d+) problem' } | Select-Object -Last 1
            if ($finished -match 'finished with (\d+) problem') { $problems = [int]$Matches[1] }
        } while ($null -eq $problems -and (Get-Date) -lt $deadline)

        $log | Set-Content (Join-Path $results "logcat-$($run.Name).txt") -Encoding utf8
        $lines = @($log | Where-Object { $_ -match 'autotest: ' } | ForEach-Object { $_ -replace '^.*?autotest: ', '' } | Select-Object -Unique)
        $lines | Set-Content (Join-Path $results "autotest-$($run.Name).txt") -Encoding utf8
        $lines | ForEach-Object { Write-Host "  $_" }
        Invoke-Adb @('shell', 'screencap', '-p', '/sdcard/kyb-autotest.png') | Out-Null
        Invoke-Adb @('pull', '/sdcard/kyb-autotest.png', (Join-Path $results "screen-$($run.Name).png")) | Out-Null

        # Android's own reports of the app stalling or crashing during the run. On a busy emulator
        # a stall can be the emulator's fault, so they're warnings, not failures; look at them.
        $trouble = @($log | Where-Object {
            $_ -match "ANR in $([regex]::Escape($package))" -or $_ -match "Process: $([regex]::Escape($package))\b" -or
            $_ -match 'ANR in com\.android\.systemui'
        } | ForEach-Object { $_ -replace '^.*?(ANR in|Process:)', '$1' } | Select-Object -Unique)
        foreach ($t in $trouble) {
            Write-Warning "Android reported: $t"
            $summary.Add("$($run.Name) run: warning: Android reported: $t")
        }

        $why = @()
        if ($null -eq $problems) {
            $why += "it didn't finish in $RunTimeoutSeconds seconds"
        } else {
            foreach ($what in $all) {
                $line = $lines | Where-Object { $_ -like "${what}:*" } | Select-Object -First 1
                if ($run.TooOld -contains $what) {
                    if ($line -notmatch 'not sent: .*too old') { $why += "$what should be refused as too old: $line" }
                } elseif ($line -notmatch 'reports the same CRC') {
                    $why += "${what}: $(if ($line) { $line } else { 'no result' })"
                }
            }
            if ($problems -ne $run.TooOld.Count) { $why += "$problems problems, expected $($run.TooOld.Count)" }
            if ($run.Plan.Contains('setup')) {
                foreach ($want in 'set-up mode: .* is in set-up mode', 'a wrong password: failed', 'the right password: joined') {
                    if (-not ($lines -match $want)) { $why += "set-up: no line matching '$want'" }
                }
            }
        }
        if ($why) {
            $passed = $false
            Write-Host "FAILED: $($why -join '; ')" -ForegroundColor Red
            $summary.Add("$($run.Name) run: FAILED: $($why -join '; ')")
        } else {
            $expect = if ($run.TooOld) { "$problems problems, all 'too old' for the 1.4.0 player, as they should be" } else { '0 problems' }
            Write-Host "Passed: $expect" -ForegroundColor Green
            $summary.Add("$($run.Name) run: passed ($expect)")
        }
    }
} finally {
    if ($KeepMocks) {
        Write-Host "`nThe mock screens are still running (processes $(($mockProcesses | ForEach-Object Id) -join ', ')); closing this window stops them."
    } else {
        $mockProcesses | Where-Object { -not $_.HasExited } | ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
    }
    if ($StopEmulator -and $script:serial) { Invoke-Adb @('emu', 'kill') | Out-Null }
    if ($summary.Count) { $summary | Set-Content (Join-Path $results 'summary.txt') -Encoding utf8 }
}

Write-Host "`nResults: $results"
if ($passed) { Write-Host 'Both runs came out as they should.' -ForegroundColor Green; exit 0 }
Write-Host 'Something went wrong; see above and the files in the results folder.' -ForegroundColor Red
exit 1
