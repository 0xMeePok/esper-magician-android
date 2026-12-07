<#
Asks this computer's Wi-Fi adapter for a fresh scan (WinRT, the same scan Windows' Wi-Fi list
uses), then prints what it sees, one network a line: SSID, signal (dBm), channel, tab-separated,
strongest first. usb_test.py uses it to check the screen's ESPER-XXXXXX hotspot is really on the
air. Prints "no-adapter" when there is no Wi-Fi adapter, "no-access <status>" when Windows says no.

    powershell -NoProfile -File tools\usb-test\wifi-scan.ps1 [-Match '^ESPER-']
#>
param([string]$Match = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$methods = [System.WindowsRuntimeSystemExtensions].GetMethods()
$asTask = $methods | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } |
    Select-Object -First 1
$asActionTask = $methods | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } |
    Select-Object -First 1
function Wait-Result($operation, [Type]$type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
    $task.Wait() | Out-Null
    $task.Result
}
[void][Windows.Devices.WiFi.WiFiAdapter, Windows.Devices.WiFi, ContentType = WindowsRuntime]
$access = Wait-Result ([Windows.Devices.WiFi.WiFiAdapter]::RequestAccessAsync()) ([Windows.Devices.WiFi.WiFiAccessStatus])
if ("$access" -ne 'Allowed') { Write-Output "no-access`t$access"; exit 0 }
$adapters = Wait-Result ([Windows.Devices.WiFi.WiFiAdapter]::FindAllAdaptersAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.WiFi.WiFiAdapter]])
if (-not $adapters -or $adapters.Count -eq 0) { Write-Output 'no-adapter'; exit 0 }
foreach ($adapter in $adapters) {
    $asActionTask.Invoke($null, @($adapter.ScanAsync())).Wait() | Out-Null
    $adapter.NetworkReport.AvailableNetworks |
        Where-Object { $_.Ssid -and (-not $Match -or $_.Ssid -match $Match) } |
        Sort-Object NetworkRssiInDecibelMilliwatts -Descending |
        ForEach-Object {
            $mhz = [int]($_.ChannelCenterFrequencyInKilohertz / 1000)
            $channel = if ($mhz -lt 3000) { ($mhz - 2407) / 5 } else { ($mhz - 5000) / 5 }
            "{0}`t{1}`t{2}" -f $_.Ssid, $_.NetworkRssiInDecibelMilliwatts, $channel
        }
}
