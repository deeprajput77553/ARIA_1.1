# server/src/desktop/scripts/browser_tabs.ps1
# Enumerates and optionally switches tabs across open Chromium/Firefox browser windows
# using Windows UI Automation (no extensions or hardcoded paths needed).
# Inputs via env vars (safe against quoting/injection):
#   ARIA_TAB_MODE    = "list" (default) | "switch"
#   ARIA_TAB_QUERY   = substring to match tab title when switching
#   ARIA_TAB_BROWSER    = optional browser filter ("brave", "chrome", "edge", "firefox")
#   ARIA_TAB_BACKGROUND = "1" to select tab without bringing the window to foreground
# Outputs UTF-8 base64 JSON prefixed with ARIA_TABS_B64:.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class AriaWinTab {
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@

function Emit-Json($obj) {
    $json = $obj | ConvertTo-Json -Depth 6 -Compress
    Write-Output ("ARIA_TABS_B64:" + [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($json)))
}

function Normalize-Browser([string]$procName) {
    $n = ($procName | Out-String).Trim().ToLower()
    if ($n -eq 'brave') { return 'brave' }
    if ($n -eq 'chrome') { return 'chrome' }
    if ($n -eq 'msedge') { return 'edge' }
    if ($n -eq 'firefox') { return 'firefox' }
    if ($n -eq 'opera') { return 'opera' }
    if ($n -eq 'vivaldi') { return 'vivaldi' }
    return $null
}

$mode = if ($env:ARIA_TAB_MODE) { $env:ARIA_TAB_MODE.Trim().ToLower() } else { 'list' }
$query = if ($env:ARIA_TAB_QUERY) { $env:ARIA_TAB_QUERY.Trim().ToLower() } else { '' }
$browserFilter = if ($env:ARIA_TAB_BROWSER) { $env:ARIA_TAB_BROWSER.Trim().ToLower() } else { '' }
$background = ($env:ARIA_TAB_BACKGROUND -eq '1' -or $env:ARIA_TAB_BACKGROUND -eq 'true')
if ($browserFilter -eq 'msedge') { $browserFilter = 'edge' }
$prevFg = [AriaWinTab]::GetForegroundWindow()

$root = [System.Windows.Automation.AutomationElement]::RootElement
$winCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Window
)
$tabCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::TabItem
)
$editCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Edit
)

function Get-WindowAddressUrl($win) {
    try {
        $edits = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $editCond)
        foreach ($ed in $edits) {
            try {
                $vp = $null
                if ($ed.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
                    $v = ($vp.Current.Value | Out-String).Trim()
                    if ($v -and ($v -match '^(https?://|localhost|[\w.-]+\.[a-z]{2,})' -or ($ed.Current.Name -match 'address|search|url'))) {
                        return $v
                    }
                }
            } catch {}
        }
    } catch {}
    return ''
}

function Select-TabAndActivate($hwnd, $selPat, $hasBounds, $background, $prevFg) {
    if (-not $background) {
        if ([AriaWinTab]::IsIconic($hwnd)) {
            [void][AriaWinTab]::ShowWindow($hwnd, 9) # SW_RESTORE
            Start-Sleep -Milliseconds 150
        }
        [void][AriaWinTab]::BringWindowToTop($hwnd)
        [void][AriaWinTab]::SetForegroundWindow($hwnd)
        Start-Sleep -Milliseconds 150
    }
    $used = 'none'
    if ($selPat) {
        $selPat.Select()
        $used = 'SelectionItemPattern'
    } elseif ($hasBounds -and -not $background) {
        $used = 'bounds'
    }
    if ($background -and $prevFg -ne [IntPtr]::Zero -and $prevFg -ne $hwnd) {
        [void][AriaWinTab]::SetForegroundWindow($prevFg)
    }
    return $used
}

$tabs = @()
$switched = $null
$normQuery = ($query -replace '^https?://', '' -replace '/+$', '')
$looksLikeUrlQuery = ($normQuery -match '[\w.-]+\.[a-z]{2,}(/|\?|$)')
$windowProbeRecords = @()

$topWindows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $winCond)
foreach ($win in $topWindows) {
    try {
        $hwnd = [IntPtr]$win.Current.NativeWindowHandle
        if ($hwnd -eq [IntPtr]::Zero) { continue }
        if (-not [AriaWinTab]::IsWindowVisible($hwnd)) { continue }

        [uint32]$procId = 0
        [void][AriaWinTab]::GetWindowThreadProcessId($hwnd, [ref]$procId)
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if (-not $proc) { continue }

        $browser = Normalize-Browser $proc.ProcessName
        if (-not $browser) { continue }
        if ($browserFilter -and $browser -ne $browserFilter) { continue }

        $winTitle = ($win.Current.Name | Out-String).Trim()
        $isMinimized = [bool][AriaWinTab]::IsIconic($hwnd)
        $isPrivate = ($winTitle -match 'incognito|inprivate|\bprivate\b')
        if (-not $isPrivate -and ($browser -eq 'brave' -or $browser -eq 'chrome' -or $browser -eq 'edge')) {
            try {
                $privCond = New-Object System.Windows.Automation.OrCondition(
                    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, 'Private')),
                    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, 'Incognito')),
                    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, 'InPrivate'))
                )
                $privBadge = $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $privCond)
                if ($privBadge) { $isPrivate = $true }
            } catch {}
        }

        $winUrl = Get-WindowAddressUrl $win
        $origSelectedPat = $null
        $unselectedTabPats = @()
        $tabItems = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCond)
        foreach ($ti in $tabItems) {
            try {
                $name = ($ti.Current.Name | Out-String).Trim()
                if (-not $name) { continue }

                $isSelected = $false
                $selPat = $null
                if ($ti.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selPat)) {
                    $isSelected = [bool]$selPat.Current.IsSelected
                    if ($isSelected -and -not $origSelectedPat) { $origSelectedPat = $selPat }
                }

                $r = $ti.Current.BoundingRectangle
                $hasBounds = -not ([double]::IsInfinity($r.Left) -or [double]::IsNaN($r.Left) -or $r.Width -le 2 -or $r.Height -le 2)
                $cx = if ($hasBounds) { [int][Math]::Round($r.Left + $r.Width / 2.0) } else { $null }
                $cy = if ($hasBounds) { [int][Math]::Round($r.Top + $r.Height / 2.0) } else { $null }
                $tabUrl = if ($isSelected -and $winUrl) { $winUrl } else { '' }

                $entry = @{
                    browser = $browser
                    windowTitle = $winTitle
                    hwnd = $hwnd.ToInt64()
                    minimized = $isMinimized
                    isPrivate = $isPrivate
                    name = $name
                    url = $tabUrl
                    isSelected = $isSelected
                    centerX = $cx
                    centerY = $cy
                }
                $tabs += $entry

                $urlMatchedSelected = ($isSelected -and $winUrl -and $normQuery -and (($winUrl.ToLower() -replace '^https?://', '').Contains($normQuery)))
                $titleMatched = ($normQuery -and $name.ToLower().Contains($normQuery)) -or ($query -and $name.ToLower().Contains($query))

                if ($mode -eq 'switch' -and -not $switched -and ($titleMatched -or $urlMatchedSelected)) {
                    $used = Select-TabAndActivate $hwnd $selPat $hasBounds $background $prevFg
                    $switched = @{
                        ok = ($used -ne 'none')
                        method = $used
                        background = $background
                        browser = $browser
                        windowTitle = $winTitle
                        name = $name
                        url = $tabUrl
                        centerX = $cx
                        centerY = $cy
                    }
                    break
                }

                if (-not $isSelected -and $selPat) {
                    $unselectedTabPats += @{ selPat = $selPat; name = $name; hasBounds = $hasBounds; cx = $cx; cy = $cy }
                }
            } catch {}
        }
        if (-not $switched -and $mode -eq 'switch' -and $looksLikeUrlQuery -and $unselectedTabPats.Count -gt 0) {
            $windowProbeRecords += @{ win = $win; hwnd = $hwnd; browser = $browser; winTitle = $winTitle; origSelectedPat = $origSelectedPat; candidates = $unselectedTabPats }
        }
        if ($switched) { break }
    } catch {}
}

# Pass 2: For URL queries when the target tab shows a page title (not raw URL), briefly probe tabs by URL
if ($mode -eq 'switch' -and -not $switched -and $looksLikeUrlQuery -and -not $background -and $windowProbeRecords.Count -gt 0) {
    foreach ($rec in $windowProbeRecords) {
        if ($switched) { break }
        $hwnd = $rec.hwnd
        if ([AriaWinTab]::IsIconic($hwnd)) {
            [void][AriaWinTab]::ShowWindow($hwnd, 9)
            Start-Sleep -Milliseconds 120
        }
        [void][AriaWinTab]::BringWindowToTop($hwnd)
        [void][AriaWinTab]::SetForegroundWindow($hwnd)
        Start-Sleep -Milliseconds 100
        foreach ($cand in $rec.candidates) {
            try {
                $cand.selPat.Select()
                Start-Sleep -Milliseconds 70
                $curUrl = Get-WindowAddressUrl $rec.win
                $normCurUrl = ($curUrl.ToLower() -replace '^https?://', '' -replace '/+$', '')
                if ($normCurUrl -and ($normCurUrl.Contains($normQuery) -or $normQuery.Contains($normCurUrl))) {
                    $switched = @{
                        ok = $true
                        method = 'SelectionItemPatternUrlProbe'
                        background = $false
                        browser = $rec.browser
                        windowTitle = ($rec.win.Current.Name | Out-String).Trim()
                        name = $cand.name
                        url = $curUrl
                        centerX = $cand.cx
                        centerY = $cand.cy
                    }
                    break
                }
            } catch {}
        }
        if (-not $switched -and $rec.origSelectedPat) {
            try { $rec.origSelectedPat.Select() } catch {}
        }
    }
}

if ($mode -eq 'switch') {
    if ($switched) {
        Emit-Json @{ ok = $switched.ok; switched = $switched; tabCount = $tabs.Count; tabs = $tabs }
    } else {
        Emit-Json @{ ok = $false; error = "No open tab matching '$query'" + $(if ($browserFilter) { " in $browserFilter" } else { "" }); tabCount = $tabs.Count; tabs = $tabs }
    }
} else {
    Emit-Json @{ ok = $true; tabCount = $tabs.Count; tabs = $tabs }
}
