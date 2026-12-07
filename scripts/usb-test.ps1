<#
Tests a real ESPER screen plugged into this computer by USB, starting from a fresh screen each run.
Nothing is made up: the real screen, its real hotspot and your real Wi-Fi.

    scripts\usb-test.cmd -Wifi "Home WiFi"   fresh screen, its hotspot on the air, joins your Wi-Fi,
                                             reached from this computer (GET /info)
    scripts\usb-test.cmd                     the same with a network that isn't there: checks it
                                             fails cleanly and reopens its hotspot (away from home)
    scripts\usb-test.cmd -Keep               leave the screen as the test left it, don't restore
    (also -Port COM3)

For trying the app's set-up on your phone:
    scripts\usb-test.cmd -Fresh              back up, wipe and restart the screen as if new, then
                                             check its ESPER-XXXXXX hotspot is on the air
    scripts\usb-test.cmd -Watch              show the screen's log live (doesn't restart it)
    scripts\usb-test.cmd -Restore <folder>   put back what -Fresh (or a test run) backed up

Each run wipes the screen's saved settings (its Wi-Fi) and picture, checks it starts like a new
screen (setup hotspot ESPER-XXXXXX, test card), scans with this computer's Wi-Fi to check the
hotspot is really on the air (skipped without a Wi-Fi adapter), gives it Wi-Fi details over USB,
asks its gyro, then puts its settings and picture back (unless -Keep). With -Wifi it asks for the
password here; it goes to the screen over USB and is not saved in any file or log.
Results: test-results\<time>-usb\ (summary.txt, serial.log). See tools\usb-test\usb_test.py.

It needs a Python with esptool 5 and pyserial. It uses ESP-IDF's (E:\dev\.espressif) when there is
one, else the first python on PATH that has them (python -m pip install esptool).
#>
param(
    [string]$Port,
    [string]$Wifi,
    [switch]$Keep,
    [switch]$Fresh,
    [switch]$Watch,
    [string]$Restore
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent

function Test-Python([string]$exe) {
    if (-not $exe) { return $false }
    & $exe -c 'import esptool, serial' 2>$null
    return $LASTEXITCODE -eq 0
}

$candidates = @()
$toolsRoot = [Environment]::GetEnvironmentVariable('IDF_TOOLS_PATH', 'User')
if (-not $toolsRoot) { $toolsRoot = 'E:\dev\.espressif' }
if (Test-Path (Join-Path $toolsRoot 'python_env')) {
    $candidates += Get-ChildItem (Join-Path $toolsRoot 'python_env') -Directory |
        Sort-Object Name -Descending |
        ForEach-Object { Join-Path $_.FullName 'Scripts\python.exe' } |
        Where-Object { Test-Path $_ }
}
foreach ($name in 'python', 'py') {
    $command = Get-Command $name -ErrorAction SilentlyContinue
    if ($command) { $candidates += $command.Source }
}
$python = $candidates | Where-Object { Test-Python $_ } | Select-Object -First 1
if (-not $python) {
    throw 'No Python with esptool and pyserial found. Install ESP-IDF, or run: python -m pip install esptool'
}

$arguments = @((Join-Path $repo 'tools\usb-test\usb_test.py'))
if ($Port) { $arguments += '--port', $Port }
if ($Keep) { $arguments += '--keep' }
if ($Fresh) { $arguments += '--fresh' }
if ($Watch) { $arguments += '--watch' }
if ($Restore) { $arguments += '--restore', (Resolve-Path $Restore).Path }
$hadPassword = Test-Path env:ESPER_WIFI_PASSWORD
if ($Wifi) {
    $arguments += '--wifi', $Wifi
    if (-not $hadPassword) {
        $secure = Read-Host "Password for $Wifi (blank for an open network)" -AsSecureString
        $env:ESPER_WIFI_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
            [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
    }
}
$env:PYTHONIOENCODING = 'utf-8'
Push-Location $repo
try { & $python @arguments; $code = $LASTEXITCODE }
finally {
    Pop-Location
    if (-not $hadPassword) { Remove-Item env:ESPER_WIFI_PASSWORD -ErrorAction SilentlyContinue }
}
exit $code
