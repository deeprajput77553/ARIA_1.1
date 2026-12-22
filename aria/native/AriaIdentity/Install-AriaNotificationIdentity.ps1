<#
Registers Windows Package Identity directly onto the installed Aria Desktop folder
using Microsoft's Sparse MSIX (External Location) model so Aria.exe + AriaWinSdk.exe
can read Windows Action Center notifications inside the SINGLE Aria app (no companion app).
Run from an elevated PowerShell prompt when enabling Windows Notification Reader.
#>
param(
    [string]$AriaInstallDir = "$env:LOCALAPPDATA\Aria"
)

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ariaExe = Join-Path $AriaInstallDir 'aria-desktop.exe'
if (-not (Test-Path $ariaExe)) {
    $progFilesExe = "$env:ProgramFiles\Aria\aria-desktop.exe"
    if (Test-Path $progFilesExe) {
        $AriaInstallDir = "$env:ProgramFiles\Aria"
        $ariaExe = $progFilesExe
    } else {
        throw "Could not find aria-desktop.exe in $AriaInstallDir or $env:ProgramFiles\Aria. Install Aria first."
    }
}

$makeappx = Get-ChildItem "$env:USERPROFILE\.nuget\packages" -Recurse -Filter 'makeappx.exe' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -like '*\x64\*' } | Select-Object -First 1 -ExpandProperty FullName
$signtool = Get-ChildItem "$env:USERPROFILE\.nuget\packages" -Recurse -Filter 'signtool.exe' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -like '*\x64\*' } | Select-Object -First 1 -ExpandProperty FullName
if (-not $makeappx -or -not $signtool) {
    throw 'makeappx.exe / signtool.exe not found in NuGet cache. Install Windows SDK or run dotnet build on AriaNotificationCompanion once.'
}

$stageDir = Join-Path $env:TEMP 'AriaSparseMsixStage'
$assetsDir = Join-Path $stageDir 'Assets'
Remove-Item $stageDir -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $assetsDir -Force | Out-Null

Copy-Item (Join-Path $scriptDir 'AppxManifest.xml') (Join-Path $stageDir 'AppxManifest.xml') -Force
$iconSource = Resolve-Path (Join-Path $scriptDir '..\..\src-tauri\icons')
Copy-Item (Join-Path $iconSource 'StoreLogo.png') (Join-Path $assetsDir 'StoreLogo.png') -Force
Copy-Item (Join-Path $iconSource 'Square150x150Logo.png') (Join-Path $assetsDir 'Square150x150Logo.png') -Force
Copy-Item (Join-Path $iconSource 'Square44x44Logo.png') (Join-Path $assetsDir 'Square44x44Logo.png') -Force

$msixPath = Join-Path $scriptDir 'Aria.Identity.msix'
& $makeappx pack /d $stageDir /p $msixPath /nv /o | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'makeappx pack failed.' }

$cert = Get-ChildItem Cert:\LocalMachine\Root | Where-Object { $_.Subject -eq 'CN=AriaLocalDev' } | Select-Object -First 1
if (-not $cert) {
    $cert = New-SelfSignedCertificate -Type Custom -Subject 'CN=AriaLocalDev' -KeyUsage DigitalSignature -FriendlyName 'Aria Local Dev' -CertStoreLocation 'Cert:\CurrentUser\My' -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
    $cerFile = Join-Path $stageDir 'AriaLocalDev.cer'
    Export-Certificate -Cert $cert -FilePath $cerFile | Out-Null
    Import-Certificate -FilePath $cerFile -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null
} else {
    $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq 'CN=AriaLocalDev' } | Select-Object -First 1
}

if ($cert) {
    & $signtool sign /fd SHA256 /sha1 $cert.Thumbprint $msixPath | Out-Null
}

Add-AppxPackage -Path $msixPath -ExternalLocation $AriaInstallDir -ForceApplicationShutdown
Write-Host "Registered Aria single-app notification identity on $AriaInstallDir. Launch 'Aria' from Start Menu."
