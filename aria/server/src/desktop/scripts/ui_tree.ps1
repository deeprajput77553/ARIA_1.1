# server/src/desktop/scripts/ui_tree.ps1
# Inspects interactive UI controls of the active foreground window using Windows UI Automation.
# For browsers, separates browser chrome controls (scope="chrome") from in-page webpage
# controls (scope="page") inside the active Document so search bars, buttons, and links
# are never crowded out by toolbar/tab elements.
# Returns UTF-8 base64 JSON prefixed with ARIA_UIA_B64:.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class AriaFocusWin {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
}
"@

function Read-ElementInfo($el, [string]$scope) {
    try {
        $c = $el.Current
        if ($c.IsOffscreen) { return $null }
        $r = $c.BoundingRectangle
        if ($r.Width -le 2 -or $r.Height -le 2 -or [double]::IsInfinity($r.Width) -or [double]::IsInfinity($r.Left) -or [double]::IsNaN($r.Left)) { return $null }
        $typeName = ($c.ControlType.ProgrammaticName -replace '^ControlType\.', '')
        $name = ($c.Name | Out-String).Trim()
        if ($name.Length -gt 220) { $name = $name.Substring(0, 220) }

        $val = ''
        if ($typeName -in @('Edit', 'ComboBox')) {
            $vp = $null
            if ($el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
                $val = ($vp.Current.Value | Out-String).Trim()
                if ($val.Length -gt 220) { $val = $val.Substring(0, 220) }
            }
        }

        $isSelected = $false
        $isChecked = $false
        $sp = $null
        if ($el.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$sp)) {
            $isSelected = [bool]$sp.Current.IsSelected
        }
        $tp = $null
        if ($el.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$tp)) {
            $isChecked = ($tp.Current.ToggleState -eq [System.Windows.Automation.ToggleState]::On)
        }

        if (-not $name -and -not $val -and $typeName -notin @('Edit', 'ComboBox')) { return $null }

        $x = [int][Math]::Round($r.Left)
        $y = [int][Math]::Round($r.Top)
        $w = [int][Math]::Round($r.Width)
        $h = [int][Math]::Round($r.Height)
        return @{
            name = $name
            value = $val
            scope = $scope
            controlType = $typeName
            automationId = ($c.AutomationId | Out-String).Trim()
            x = $x
            y = $y
            width = $w
            height = $h
            centerX = [int][Math]::Round($x + $w / 2.0)
            centerY = [int][Math]::Round($y + $h / 2.0)
            isEnabled = [bool]$c.IsEnabled
            isSelected = $isSelected
            isChecked = $isChecked
        }
    } catch {
        return $null
    }
}

$hwnd = [AriaFocusWin]::GetForegroundWindow()
if ($hwnd -eq [IntPtr]::Zero) {
    $out = @{ ok = $false; error = "No foreground window"; elements = @() } | ConvertTo-Json -Compress
    Write-Output ("ARIA_UIA_B64:" + [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($out)))
    exit 0
}

$winEl = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
$winTitle = ($winEl.Current.Name | Out-String).Trim()
$processId = [uint32]0
[void][AriaFocusWin]::GetWindowThreadProcessId($hwnd, [ref]$processId)
$elements = @()
$pageUrl = ''

# 1. Check if the window contains a web Document (Brave, Chrome, Edge, Firefox, Electron)
$docCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Document
)
$docEl = $null
try {
    $docs = $winEl.FindAll([System.Windows.Automation.TreeScope]::Descendants, $docCond)
    foreach ($d in $docs) {
        try {
            $dr = $d.Current.BoundingRectangle
            if (-not $d.Current.IsOffscreen -and $dr.Width -gt 200 -and $dr.Height -gt 150) {
                $docEl = $d
                break
            }
        } catch {}
    }
} catch {}

if ($docEl) {
    # 1a. Grab browser address bar (Edit) FIRST so toolbar buttons never crowd out $pageUrl
    $docBounds = $docEl.Current.BoundingRectangle
    $editCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Edit
    )
    $editsFound = $winEl.FindAll([System.Windows.Automation.TreeScope]::Descendants, $editCond)
    $chromeCount = 0
    foreach ($el in $editsFound) {
        if ($chromeCount -ge 6) { break }
        try {
            $er = $el.Current.BoundingRectangle
            if ($er.Top -ge $docBounds.Top) { continue }
            $info = Read-ElementInfo $el 'chrome'
            if ($info) {
                if ($info.value -and (-not $pageUrl) -and ($info.name -match 'address|search|url' -or $info.value -match '^(https?://|localhost|[\w.-]+\.[a-z]{2,})')) {
                    $pageUrl = $info.value
                }
                $elements += $info
                $chromeCount++
            }
        } catch {}
    }

    # Grab key browser chrome Buttons above the document
    $btnCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Button
    )
    $btnsFound = $winEl.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)
    foreach ($el in $btnsFound) {
        if ($chromeCount -ge 15) { break }
        try {
            $er = $el.Current.BoundingRectangle
            if ($er.Top -ge $docBounds.Top) { continue }
            $info = Read-ElementInfo $el 'chrome'
            if ($info -and $info.name -match 'back|forward|reload|refresh|new tab|incognito|address|search') {
                $elements += $info
                $chromeCount++
            }
        } catch {}
    }

    # 1b. Grab in-page interactive controls scoped inside Document!
    # Prioritize Edit/ComboBox/CheckBox first so search bars are always included.
    $pagePriorityTypes = @(
        [System.Windows.Automation.ControlType]::Edit,
        [System.Windows.Automation.ControlType]::ComboBox,
        [System.Windows.Automation.ControlType]::CheckBox,
        [System.Windows.Automation.ControlType]::RadioButton
    )
    $pageLinkTypes = @(
        [System.Windows.Automation.ControlType]::Hyperlink
    )
    $pageSecondaryTypes = @(
        [System.Windows.Automation.ControlType]::Button,
        [System.Windows.Automation.ControlType]::MenuItem,
        [System.Windows.Automation.ControlType]::ListItem
    )

    $pageLimit = 100
    $pageCount = 0
    foreach ($group in @($pagePriorityTypes, $pageLinkTypes, $pageSecondaryTypes)) {
        if ($pageCount -ge $pageLimit) { break }
        $gConds = @($group | ForEach-Object { New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, $_) })
        # OrCondition throws if given fewer than 2 conditions!
        $gCond = if ($gConds.Count -eq 1) { $gConds[0] } else { New-Object System.Windows.Automation.OrCondition($gConds) }
        try {
            $found = $docEl.FindAll([System.Windows.Automation.TreeScope]::Descendants, $gCond)
            foreach ($el in $found) {
                if ($pageCount -ge $pageLimit) { break }
                $info = Read-ElementInfo $el 'page'
                if ($info) {
                    $elements += $info
                    $pageCount++
                }
            }
        } catch {}
    }
} else {
    # Non-browser native desktop window
    $allowedTypes = @(
        [System.Windows.Automation.ControlType]::Edit,
        [System.Windows.Automation.ControlType]::ComboBox,
        [System.Windows.Automation.ControlType]::Button,
        [System.Windows.Automation.ControlType]::MenuItem,
        [System.Windows.Automation.ControlType]::TabItem,
        [System.Windows.Automation.ControlType]::Hyperlink,
        [System.Windows.Automation.ControlType]::CheckBox,
        [System.Windows.Automation.ControlType]::ListItem
    )
    $orCond = New-Object System.Windows.Automation.OrCondition(
        ($allowedTypes | ForEach-Object { New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, $_) })
    )
    $found = $winEl.FindAll([System.Windows.Automation.TreeScope]::Descendants, $orCond)
    foreach ($el in $found) {
        if ($elements.Count -ge 80) { break }
        $info = Read-ElementInfo $el 'window'
        if ($info) { $elements += $info }
    }
}

$json = @{
    ok = $true
    windowTitle = $winTitle
    windowHandle = $hwnd.ToInt64().ToString()
    processId = [int]$processId
    hasDocument = [bool]($null -ne $docEl)
    pageUrl = $pageUrl
    elementCount = $elements.Count
    elements = $elements
} | ConvertTo-Json -Depth 5 -Compress

$b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($json))
Write-Output ("ARIA_UIA_B64:" + $b64)
