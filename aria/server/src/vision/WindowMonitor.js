// server/src/vision/WindowMonitor.js
// Detects the active foreground application on Windows using Win32 APIs via PowerShell.
// Tracks application changes cleanly with zero external native-addon compilation.

import { execFile } from 'child_process';
import { promisify } from 'util';
import { winSdkClient } from '../native/WinSdkClient.js';

const execFileAsync = promisify(execFile);

const WIN32_SCRIPT = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public class AriaWin32 {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
}
"@

$hwnd = [AriaWin32]::GetForegroundWindow()
if ($hwnd -eq [IntPtr]::Zero) {
    @{ ok = $false; error = "No foreground window" } | ConvertTo-Json -Compress
    exit 0
}

$sb = New-Object System.Text.StringBuilder 512
[void][AriaWin32]::GetWindowText($hwnd, $sb, $sb.Capacity)
$title = ($sb.ToString() -replace '[\\x00-\\x1F\\x7F]+', ' ').Trim()

$procId = 0
[void][AriaWin32]::GetWindowThreadProcessId($hwnd, [ref]$procId)
$procName = "unknown"
try {
    $p = Get-Process -Id $procId -ErrorAction Stop
    $procName = $p.ProcessName + ".exe"
} catch {}

$rect = New-Object AriaWin32+RECT
[void][AriaWin32]::GetWindowRect($hwnd, [ref]$rect)

$winJson = @{
    ok = $true
    application = $procName
    title = $title
    pid = [int]$procId
    handle = $hwnd.ToString()
    bounds = @{
        x = [int]$rect.Left
        y = [int]$rect.Top
        width = [int]($rect.Right - $rect.Left)
        height = [int]($rect.Bottom - $rect.Top)
    }
    timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
} | ConvertTo-Json -Compress
Write-Output ("ARIA_WIN_B64:" + [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($winJson)))
`;

export class WindowMonitor {
    constructor() {
        this._lastWindow = null;
        this._history = [];
        this._maxHistory = 20;
    }

    async getActiveWindow({ forceRefresh = false } = {}) {
        if (process.platform !== 'win32') {
            return {
                application: 'unsupported',
                title: 'Window monitoring currently implemented for Windows',
                pid: null,
                bounds: { x: 0, y: 0, width: 0, height: 0 },
                timestamp: Date.now(),
            };
        }

        // Reuse very recent window query (1.5s) to avoid repeated PowerShell + Add-Type compile cost
        if (!forceRefresh && this._lastWindow && (Date.now() - (this._lastWindow.timestamp || 0) < 1500)) {
            return this._lastWindow;
        }

        // Fast path: persistent C# / .NET 8 Windows SDK helper (AriaWinSdk.exe)
        if (winSdkClient.isAvailable()) {
            try {
                const sdkWin = await winSdkClient.getActiveWindow(2000);
                if (sdkWin && sdkWin.hwnd && sdkWin.hwnd !== '0') {
                    const procName = sdkWin.processName
                        ? (sdkWin.processName.endsWith('.exe') ? sdkWin.processName : `${sdkWin.processName}.exe`)
                        : 'unknown';
                    const info = {
                        application: procName,
                        title: sdkWin.title || '',
                        pid: sdkWin.pid ?? null,
                        handle: sdkWin.hwnd,
                        bounds: sdkWin.bounds || { x: 0, y: 0, width: 0, height: 0 },
                        timestamp: Date.now(),
                        changed: this._hasChanged({ application: procName, title: sdkWin.title || '' }),
                        source: 'AriaWinSdk',
                    };
                    if (info.changed) {
                        this._history.push({ application: info.application, title: info.title, timestamp: info.timestamp });
                        if (this._history.length > this._maxHistory) this._history.shift();
                    }
                    this._lastWindow = info;
                    return info;
                }
            } catch {
                // Fall back to PowerShell Win32 probe below
            }
        }

        const encoded = Buffer.from(WIN32_SCRIPT, 'utf16le').toString('base64');
        try {
            const { stdout } = await execFileAsync(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
                { timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024 }
            );
            const raw = stdout.trim();
            if (!raw) throw new Error('Empty response from Win32 monitor');
            const parsed = raw.startsWith('ARIA_WIN_B64:')
                ? JSON.parse(Buffer.from(raw.slice('ARIA_WIN_B64:'.length), 'base64').toString('utf8'))
                : JSON.parse(raw);
            if (!parsed.ok) {
                return {
                    application: 'unknown',
                    title: parsed.error || 'No active window',
                    pid: null,
                    bounds: { x: 0, y: 0, width: 0, height: 0 },
                    timestamp: Date.now(),
                };
            }

            const info = {
                application: parsed.application || 'unknown',
                title: parsed.title || '',
                pid: parsed.pid ?? null,
                handle: parsed.handle || null,
                bounds: parsed.bounds || { x: 0, y: 0, width: 0, height: 0 },
                timestamp: parsed.timestamp || Date.now(),
                changed: this._hasChanged(parsed),
            };

            if (info.changed) {
                this._history.push({ application: info.application, title: info.title, timestamp: info.timestamp });
                if (this._history.length > this._maxHistory) this._history.shift();
            }
            this._lastWindow = info;
            return info;
        } catch (err) {
            return {
                application: 'error',
                title: err.message,
                pid: null,
                bounds: { x: 0, y: 0, width: 0, height: 0 },
                timestamp: Date.now(),
                error: err.message,
            };
        }
    }

    _hasChanged(next) {
        if (!this._lastWindow) return true;
        return this._lastWindow.application !== next.application || this._lastWindow.title !== next.title;
    }

    getLastWindow() {
        return this._lastWindow;
    }

    getRecentChanges(n = 10) {
        return this._history.slice(-n);
    }
}

export default WindowMonitor;
