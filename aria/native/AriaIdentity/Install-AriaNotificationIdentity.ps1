<#
Registers Windows Package Identity directly onto the installed Aria Desktop folder
using Microsoft's Sparse MSIX (External Location) model so Aria.exe + AriaWinSdk.exe
can read Windows Action Center notifications inside the SINGLE Aria app (no companion app).
Run from an elevated PowerShell prompt when enabling Windows Notification Reader.
#>
param(
    [string]$AriaInstallDir = "$env:LOCALAPPDATA\Aria",
    [switch]$RestartExplorer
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

$makeappx = Get-ChildItem "$env:USERPROFILE\.nuget\packages","C:\Program Files (x86)\Windows Kits" -Recurse -Filter 'makeappx.exe' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -like '*\x64\*' } | Select-Object -First 1 -ExpandProperty FullName
$makepri = Get-ChildItem "$env:USERPROFILE\.nuget\packages","C:\Program Files (x86)\Windows Kits" -Recurse -Filter 'makepri.exe' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -like '*\x64\*' } | Select-Object -First 1 -ExpandProperty FullName
$signtool = Get-ChildItem "$env:USERPROFILE\.nuget\packages","C:\Program Files (x86)\Windows Kits" -Recurse -Filter 'signtool.exe' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -like '*\x64\*' } | Select-Object -First 1 -ExpandProperty FullName
if (-not $makeappx -or -not $signtool) {
    throw 'makeappx.exe / signtool.exe not found in NuGet cache or Windows Kits. Install Windows SDK or run dotnet build on AriaWinSdk once.'
}

$stageDir = Join-Path $env:TEMP 'AriaSparseMsixStage'
$assetsDir = Join-Path $stageDir 'Assets'
Remove-Item $stageDir -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $assetsDir -Force | Out-Null

$manifestSrc = Join-Path $scriptDir 'AppxManifest.xml'
Copy-Item $manifestSrc (Join-Path $stageDir 'AppxManifest.xml') -Force

# Prefer prebuilt Assets bundled alongside this script; otherwise generate from src-tauri\icons
$prebuiltAssets = Join-Path $scriptDir 'Assets'
$repoIconDir = Join-Path $scriptDir '..\..\src-tauri\icons'
if (Test-Path (Join-Path $prebuiltAssets 'Square44x44Logo.altform-unplated_targetsize-36.png')) {
    Copy-Item (Join-Path $prebuiltAssets '*.png') $assetsDir -Force
} elseif (Test-Path $repoIconDir) {
    $iconSource = Resolve-Path $repoIconDir
    Add-Type -AssemblyName System.Drawing
    $masterIconPath = Join-Path $iconSource 'icon.png'
    if (-not (Test-Path $masterIconPath)) {
        $masterIconPath = Join-Path $iconSource '128x128@2x.png'
    }
    function Save-ResizedPng($img, [int]$sz, [string]$outPath) {
        $bmp = New-Object System.Drawing.Bitmap($sz, $sz, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceOver
        $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.Clear([System.Drawing.Color]::Transparent)
        $g.DrawImage($img, 0, 0, $sz, $sz)
        $g.Dispose()
        $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
    }
    $masterImg = [System.Drawing.Image]::FromFile($masterIconPath)
    try {
        # Base un-qualified logos
        Save-ResizedPng $masterImg 50  (Join-Path $assetsDir 'StoreLogo.png')
        Save-ResizedPng $masterImg 150 (Join-Path $assetsDir 'Square150x150Logo.png')
        Save-ResizedPng $masterImg 44  (Join-Path $assetsDir 'Square44x44Logo.png')

        # DPI scale assets (100/125/150/200/400) for Windows 11 scaling (including 150% / 144 DPI)
        foreach ($pair in @(@(100, 50), @(125, 63), @(150, 75), @(200, 100), @(400, 200))) {
            Save-ResizedPng $masterImg $pair[1] (Join-Path $assetsDir "StoreLogo.scale-$($pair[0]).png")
        }
        foreach ($pair in @(@(100, 150), @(125, 188), @(150, 225), @(200, 300))) {
            Save-ResizedPng $masterImg $pair[1] (Join-Path $assetsDir "Square150x150Logo.scale-$($pair[0]).png")
        }
        foreach ($pair in @(@(100, 44), @(125, 55), @(150, 66), @(200, 88), @(400, 176))) {
            Save-ResizedPng $masterImg $pair[1] (Join-Path $assetsDir "Square44x44Logo.scale-$($pair[0]).png")
        }

        # Complete Windows 11 Taskbar & Start Menu targetsize + unplated + lightunplated set
        foreach ($sz in @(16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256)) {
            Save-ResizedPng $masterImg $sz (Join-Path $assetsDir "Square44x44Logo.targetsize-$sz.png")
            Save-ResizedPng $masterImg $sz (Join-Path $assetsDir "Square44x44Logo.altform-unplated_targetsize-$sz.png")
            Save-ResizedPng $masterImg $sz (Join-Path $assetsDir "Square44x44Logo.altform-lightunplated_targetsize-$sz.png")
        }
    } finally {
        $masterImg.Dispose()
    }
} else {
    throw "Could not find icon assets in $prebuiltAssets or $repoIconDir."
}

if ($makepri) {
    $priConfig = Join-Path $env:TEMP 'AriaPriConfig.xml'
    @"
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<resources targetOsVersion="10.0.0" majorVersion="1">
  <index root="\" startIndexAt="\">
    <default>
      <qualifier name="Language" value="en-US"/>
      <qualifier name="Contrast" value="standard"/>
      <qualifier name="Scale" value="200"/>
      <qualifier name="HomeRegion" value="001"/>
      <qualifier name="TargetSize" value="256"/>
      <qualifier name="LayoutDirection" value="LTR"/>
      <qualifier name="Theme" value="dark"/>
      <qualifier name="AlternateForm" value=""/>
      <qualifier name="DXFeatureLevel" value="DX9"/>
      <qualifier name="Configuration" value=""/>
      <qualifier name="DeviceFamily" value="Universal"/>
      <qualifier name="Custom" value=""/>
    </default>
    <indexer-config type="folder" foldernameAsQualifier="true" filenameAsQualifier="true" qualifierDelimiter="."/>
  </index>
</resources>
"@ | Set-Content -Path $priConfig -Encoding UTF8
    & $makepri new /pr $stageDir /cf $priConfig /mn (Join-Path $stageDir 'AppxManifest.xml') /in Aria.DesktopApp /of (Join-Path $stageDir 'resources.pri') /o | Out-Null
    Remove-Item $priConfig -Force -ErrorAction SilentlyContinue
}

# Mirror Assets, resources.pri, and AppxManifest.xml into ExternalLocation so Windows 11 resolves
# Sparse MSIX taskbar icons whether reading from WindowsApps or ExternalLocation.
$externalAssets = Join-Path $AriaInstallDir 'Assets'
New-Item -ItemType Directory -Path $externalAssets -Force | Out-Null
Copy-Item (Join-Path $assetsDir '*.png') $externalAssets -Force
if (Test-Path (Join-Path $stageDir 'resources.pri')) {
    Copy-Item (Join-Path $stageDir 'resources.pri') (Join-Path $AriaInstallDir 'resources.pri') -Force
}
Copy-Item (Join-Path $stageDir 'AppxManifest.xml') (Join-Path $AriaInstallDir 'AppxManifest.xml') -Force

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

Get-AppxPackage Aria.DesktopApp -ErrorAction SilentlyContinue | Remove-AppxPackage -ErrorAction SilentlyContinue
Add-AppxPackage -Path $msixPath -ExternalLocation $AriaInstallDir -ForceApplicationShutdown

# Repoint standard Desktop & Start Menu shortcuts so clicking any Aria icon launches with Package Identity
$shell = New-Object -ComObject WScript.Shell
$shortcutPaths = @(
    "$env:PUBLIC\Desktop\Aria.lnk",
    "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Aria\Aria.lnk"
)
foreach ($lnkPath in $shortcutPaths) {
    if (Test-Path $lnkPath) {
        try {
            $sc = $shell.CreateShortcut($lnkPath)
            $sc.TargetPath = "$env:WINDIR\explorer.exe"
            $sc.Arguments = "shell:AppsFolder\Aria.DesktopApp_a51mam56chz96!AriaApp"
            $sc.IconLocation = "$ariaExe,0"
            $sc.Save()
        } catch {
            Write-Warning "Could not update shortcut ${lnkPath}: $_"
        }
    }
}

# Refresh Windows shell icon cache
& "$env:WINDIR\System32\ie4uinit.exe" -show 2>$null | Out-Null
if ($RestartExplorer) {
    Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
    Remove-Item "$env:LOCALAPPDATA\Microsoft\Windows\Explorer\iconcache_*.db" -Force -ErrorAction SilentlyContinue
    Start-Process explorer.exe
}

Write-Host "Registered Aria single-app notification identity on $AriaInstallDir. Launch 'Aria' from Start Menu."
if (-not $RestartExplorer) {
    Write-Host "Tip: if Windows still shows a cached blank taskbar tile, re-run with -RestartExplorer to clear iconcache."
}
