# Sets up this PowerShell session for building and testing on Windows: Node 22 or newer, rustup's
# cargo, a JDK 17 or newer, the Android SDK, NDK, adb and the emulator. Nothing is installed or
# saved; it only changes this session's environment. Used by build-android.ps1,
# setup-emulator.ps1 and emulator-test.ps1.
#
# Dot-source it from the repo folder (Windows may block scripts; the first line allows them for
# this window only):
#
#   Set-ExecutionPolicy -Scope Process Bypass
#   . .\scripts\windows-env.ps1
#
# Or open scripts\dev-shell.cmd, which does both.
#
# Where it looks, first match wins (set the environment variable to choose):
#   Node      node on PATH if 22+, NODE_HOME, nvm-windows' versions, Program Files\nodejs
#   Rust      CARGO_HOME\bin, then %USERPROFILE%\.cargo\bin (rustup reads rust-toolchain.toml)
#   Java      JAVA_HOME if 17+, Android Studio's jbr, then the newest JDK 17+ in Program Files
#   SDK       ANDROID_HOME, ANDROID_SDK_ROOT, then %LOCALAPPDATA%\Android\Sdk
#   NDK       NDK_HOME, then the newest folder in <SDK>\ndk
#
# -AndroidOnly sets up only Java, the SDK, adb and the emulator (no Node, Rust or NDK), which is
# all setup-emulator.ps1 and emulator-test.ps1 need.
param(
    [switch]$AndroidOnly
)

function Get-KybNodeMajor([string]$nodeExe) {
    $ErrorActionPreference = 'Continue'
    try { return [int](& $nodeExe -p "process.versions.node.split('.')[0]" 2>$null) } catch { return 0 }
}

function Get-KybJavaMajor([string]$javaHome) {
    $release = Join-Path $javaHome 'release'
    if (-not (Test-Path $release)) { return 0 }
    $line = Get-Content $release | Where-Object { $_ -match '^JAVA_VERSION=' } | Select-Object -First 1
    if ($line -match '"(1\.)?(\d+)') { return [int]$Matches[2] }
    return 0
}

function Add-KybPath([string]$dir) {
    if ($dir -and (Test-Path $dir)) {
        $parts = $env:Path -split ';' | Where-Object { $_ -and ($_.TrimEnd('\') -ne $dir.TrimEnd('\')) }
        $env:Path = (@($dir) + $parts) -join ';'
    }
}

# Git (Git for Windows puts git in Program Files\Git\cmd)
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Add-KybPath (Join-Path $env:ProgramFiles 'Git\cmd')
}

if (-not $AndroidOnly) {
    # Node 22+
    $kybNode = $null
    $onPath = Get-Command node -ErrorAction SilentlyContinue
    if ($onPath -and (Get-KybNodeMajor $onPath.Source) -ge 22) {
        $kybNode = Split-Path $onPath.Source
    } else {
        $candidates = @()
        if ($env:NODE_HOME) { $candidates += $env:NODE_HOME }
        if ($env:NVM_HOME -and (Test-Path $env:NVM_HOME)) {
            $candidates += Get-ChildItem $env:NVM_HOME -Directory -Filter 'v*' |
                Sort-Object { [version]($_.Name.TrimStart('v')) } -Descending | ForEach-Object { $_.FullName }
        }
        $candidates += (Join-Path $env:ProgramFiles 'nodejs')
        foreach ($c in $candidates) {
            $exe = Join-Path $c 'node.exe'
            if ((Test-Path $exe) -and (Get-KybNodeMajor $exe) -ge 22) { $kybNode = $c; break }
        }
    }
    if (-not $kybNode) { throw 'Node.js 22 or newer not found. Install it, or set NODE_HOME to its folder.' }
    Add-KybPath $kybNode

    # Rust (rustup's cargo, which reads rust-toolchain.toml)
    $kybCargoBin = if ($env:CARGO_HOME) { Join-Path $env:CARGO_HOME 'bin' } else { Join-Path $env:USERPROFILE '.cargo\bin' }
    if (-not (Test-Path (Join-Path $kybCargoBin 'rustup.exe'))) {
        throw "rustup not found in $kybCargoBin. Install it from https://rustup.rs (or set CARGO_HOME)."
    }
    Add-KybPath $kybCargoBin

    # With the GNU Rust host (x86_64-pc-windows-gnu, which needs no Visual Studio Build Tools), rustc
    # builds some Windows-side crates of the build tools (parking_lot_core and others) with dlltool,
    # and dlltool needs the GNU assembler (as). rustup's own dlltool comes without one, so use
    # MinGW's binutils: MINGW_BIN (a folder with as.exe and dlltool.exe), or MSYS2's in C:\msys64.
    # It goes at the end of PATH, after everything else. The usual MSVC host needs none of this.
    $kybEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'   # rustup may print "info: ..." on stderr; Windows PowerShell treats that as an error under 'Stop'
    $kybToolchain = ((& rustup show active-toolchain 2>$null) -split '\s+')[0]
    $ErrorActionPreference = $kybEap
    if ($kybToolchain -like '*-windows-gnu') {
        $kybMingw = @($env:MINGW_BIN, 'C:\msys64\mingw64\bin', 'C:\msys64\ucrt64\bin') |
            Where-Object { $_ -and (Test-Path (Join-Path $_ 'as.exe')) -and (Test-Path (Join-Path $_ 'dlltool.exe')) } |
            Select-Object -First 1
        if ($kybMingw) {
            if (($env:Path -split ';') -notcontains $kybMingw) { $env:Path = "$env:Path;$kybMingw" }
        } else {
            Write-Warning ("Rust is the GNU toolchain ($kybToolchain) but no MinGW binutils (as.exe, dlltool.exe) were found. " +
                'Install MSYS2, run "pacman -S mingw-w64-x86_64-binutils", and set MINGW_BIN to its mingw64\bin.')
        }
    }
}

# Java 17+
$kybJava = $null
if ($env:JAVA_HOME -and (Get-KybJavaMajor $env:JAVA_HOME) -ge 17) {
    $kybJava = $env:JAVA_HOME
} else {
    $candidates = @(Join-Path $env:ProgramFiles 'Android\Android Studio\jbr')
    foreach ($root in @('Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu')) {
        $dir = Join-Path $env:ProgramFiles $root
        if (Test-Path $dir) { $candidates += Get-ChildItem $dir -Directory | ForEach-Object { $_.FullName } }
    }
    $kybJava = $candidates | Where-Object { (Get-KybJavaMajor $_) -ge 17 } |
        Sort-Object { Get-KybJavaMajor $_ } -Descending | Select-Object -First 1
}
if (-not $kybJava) { throw 'No JDK 17 or newer found. Install one, or set JAVA_HOME.' }
$env:JAVA_HOME = $kybJava
Add-KybPath (Join-Path $kybJava 'bin')

# Android SDK and NDK
$kybSdk = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android\Sdk')) |
    Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $kybSdk) { throw 'Android SDK not found. Set ANDROID_HOME to its folder.' }
$env:ANDROID_HOME = $kybSdk
if (-not $AndroidOnly -and -not ($env:NDK_HOME -and (Test-Path $env:NDK_HOME))) {
    $ndk = Get-ChildItem (Join-Path $kybSdk 'ndk') -Directory -ErrorAction SilentlyContinue |
        Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
    if (-not $ndk) { throw "No NDK in $kybSdk\ndk. Install one (sdkmanager `"ndk;29.0.14206865`")." }
    $env:NDK_HOME = $ndk.FullName
}
# The emulator keeps some files in ANDROID_EMULATOR_HOME, not ANDROID_USER_HOME, and fails over
# and over if that falls back to a %USERPROFILE%\.android that doesn't exist. Keep them together.
if ($env:ANDROID_USER_HOME -and -not $env:ANDROID_EMULATOR_HOME) { $env:ANDROID_EMULATOR_HOME = $env:ANDROID_USER_HOME }
Add-KybPath (Join-Path $kybSdk 'cmdline-tools\latest\bin')
Add-KybPath (Join-Path $kybSdk 'emulator')
Add-KybPath (Join-Path $kybSdk 'platform-tools')

if (-not $AndroidOnly) {
    Write-Host ("Node {0} ({1})" -f (& node -v), $kybNode)
    Write-Host ("Rust: rustup in {0} (rust-toolchain.toml picks the version)" -f $kybCargoBin)
}
Write-Host ("Java {0} ({1})" -f (Get-KybJavaMajor $kybJava), $kybJava)
if ($AndroidOnly) { Write-Host ("Android SDK {0}" -f $env:ANDROID_HOME) }
else { Write-Host ("Android SDK {0}, NDK {1}" -f $env:ANDROID_HOME, (Split-Path $env:NDK_HOME -Leaf)) }
