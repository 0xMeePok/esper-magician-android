# Builds the release APK on Windows (arm64-v8a for phones, x86_64 for emulators), signed with the
# keystore outside the repo, and copies it into builds\ with its SHA-256. The Windows twin of
# build-android.sh.
#
# From the repo folder, in PowerShell or cmd:
#
#   scripts\build-android.cmd
#
# or: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-android.ps1
#
# -SkipTests       skip npm test (for a quick rebuild; release builds should run them)
# -RequireSigning  stop if the signing file is missing, instead of building an unsigned APK
param(
    [switch]$SkipTests,
    [switch]$RequireSigning
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
. (Join-Path $PSScriptRoot 'windows-env.ps1')

# The certificate every Kybernetics/ESPER Magician APK is signed with (README, "Signing").
$expectedCert = 'D3:31:0D:60:F6:4F:F2:48:53:84:88:6F:A5:B4:86:C3:D7:B3:99:75:7C:A9:D6:6C:AD:7F:7A:65:36:90:F0:74'

function Invoke-Step([string]$what, [scriptblock]$run) {
    Write-Host "`n== $what" -ForegroundColor Cyan
    & $run
    if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)." }
}

# Signing: the properties file the Gradle build reads (app/build.gradle.kts).
$signing = if ($env:ESPER_ANDROID_SIGNING) { $env:ESPER_ANDROID_SIGNING } else { Join-Path $env:USERPROFILE '.esper-magician\android-signing.properties' }
$signed = Test-Path $signing
if ($signed) {
    $store = (Get-Content $signing | Where-Object { $_ -match '^\s*storeFile\s*=' } | Select-Object -First 1) -replace '^\s*storeFile\s*=\s*', ''
    if (-not $store -or -not (Test-Path $store)) {
        throw "$signing says storeFile=$store, but there is no file there. Use the keystore's Windows path with forward slashes, e.g. C:/Users/<you>/.esper-magician/android-release.jks"
    }
    Write-Host "Signing with $store"
} elseif ($RequireSigning) {
    throw "No $signing, and -RequireSigning was given. See WINDOWS.md, part 1."
} else {
    Write-Warning "No $signing, so the APK will be unsigned (see README, 'Signing')."
}

Invoke-Step 'npm ci' { npm ci --no-audit --no-fund }
if (-not $SkipTests) { Invoke-Step 'npm test' { npm test } }
Invoke-Step 'tauri android build' { npx tauri android build --apk --target aarch64 --target x86_64 }

$version = (Get-Content src-tauri\tauri.conf.json -Raw | ConvertFrom-Json).version
$apkDir = 'src-tauri\gen\android\app\build\outputs\apk\universal\release'
$apk = Get-ChildItem $apkDir -Filter *.apk | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $apk) { throw "No APK in $apkDir." }
$isUnsigned = $apk.Name -like '*-unsigned.apk'

New-Item -ItemType Directory -Force builds | Out-Null
$name = if ($isUnsigned) { "Kybernetics-$version-android-unsigned.apk" } else { "Kybernetics-$version-android.apk" }
$out = Join-Path builds $name
Copy-Item $apk.FullName $out -Force
$hash = (Get-FileHash $out -Algorithm SHA256).Hash.ToLower()
# Same format as shasum -a 256: "<hash>  <file name>" and a newline.
[IO.File]::WriteAllText((Join-Path (Get-Location) "$out.sha256"), "$hash  $name`n", [Text.Encoding]::ASCII)

Write-Host "`nAPK: $out"
Write-Host "$hash  $name"

# Which certificate signed it, and which native libraries it holds.
$buildTools = Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') -Directory |
    Sort-Object { [version]($_.Name -replace '-.*$', '') } -Descending | Select-Object -First 1
$apksigner = Join-Path $buildTools.FullName 'apksigner.bat'
if ($isUnsigned) {
    Write-Warning 'Unsigned: Android will not install this APK until it is signed.'
} elseif (Test-Path $apksigner) {
    # Windows PowerShell turns a native tool's stderr into errors under 'Stop'; apksigner warns there.
    $ErrorActionPreference = 'Continue'
    $certs = & $apksigner verify --print-certs $out 2>&1 | ForEach-Object { "$_" }
    $verifyExit = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($verifyExit -ne 0) { $certs; throw 'apksigner says the APK signature does not verify.' }
    $certs | Where-Object { $_ -match 'certificate (DN|SHA-256)' } | ForEach-Object { Write-Host $_ }
    $digest = ($certs | Where-Object { $_ -match 'certificate SHA-256 digest:\s*([0-9a-f]+)' } | Select-Object -First 1) -replace '.*digest:\s*', ''
    if ($digest -eq ($expectedCert -replace ':', '').ToLower()) {
        Write-Host 'Certificate matches the Kybernetics release key.' -ForegroundColor Green
    } else {
        Write-Warning "Signed with a DIFFERENT certificate than the release key ($expectedCert). It can't update an installed copy."
    }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path $out))
try { $zip.Entries | Where-Object { $_.FullName -match '^lib/.*\.so$' } | ForEach-Object { '{0,12:N0}  {1}' -f $_.Length, $_.FullName } }
finally { $zip.Dispose() }
