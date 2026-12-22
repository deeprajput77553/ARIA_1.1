# server/src/desktop/scripts/desktop_input.py
# DPI-aware Windows GUI input executor using native Win32 user32.dll SendInput.
# Supports mouse move, left/right/double click, scroll, Unicode typing, hotkeys, and safe app launch.

import base64
import ctypes
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
import webbrowser
import winreg
from ctypes import wintypes

user32 = ctypes.WinDLL("user32", use_last_error=True)
shell32 = ctypes.WinDLL("shell32", use_last_error=True)
user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
try:
    user32.SetProcessDPIAware()
except Exception:
    pass

# Constants
INPUT_MOUSE = 0
INPUT_KEYBOARD = 1

MOUSEEVENTF_MOVE = 0x0001
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_RIGHTDOWN = 0x0008
MOUSEEVENTF_RIGHTUP = 0x0010
MOUSEEVENTF_WHEEL = 0x0800
MOUSEEVENTF_ABSOLUTE = 0x8000

KEYEVENTF_EXTENDEDKEY = 0x0001
KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004

ULONG_PTR = ctypes.c_ulonglong if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_ulong

class MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", wintypes.LONG),
        ("dy", wintypes.LONG),
        ("mouseData", wintypes.DWORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]

class KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", wintypes.WORD),
        ("wScan", wintypes.WORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]

class HARDWAREINPUT(ctypes.Structure):
    _fields_ = [
        ("uMsg", wintypes.DWORD),
        ("wParamL", wintypes.WORD),
        ("wParamH", wintypes.WORD),
    ]

class _INPUT_UNION(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT), ("hi", HARDWAREINPUT)]

class INPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("union", _INPUT_UNION)]

VK_MAP = {
    "ctrl": 0x11, "control": 0x11,
    "alt": 0x12, "menu": 0x12,
    "shift": 0x10,
    "win": 0x5B, "lwin": 0x5B, "meta": 0x5B,
    "enter": 0x0D, "return": 0x0D,
    "tab": 0x09,
    "esc": 0x1B, "escape": 0x1B,
    "space": 0x20,
    "backspace": 0x08, "bs": 0x08,
    "delete": 0x2E, "del": 0x2E,
    "home": 0x24, "end": 0x23,
    "pageup": 0x21, "page_up": 0x21, "pgup": 0x21,
    "pagedown": 0x22, "page_down": 0x22, "pgdn": 0x22,
    "up": 0x26, "down": 0x28, "left": 0x25, "right": 0x27,
    "f1": 0x70, "f2": 0x71, "f3": 0x72, "f4": 0x73,
    "f5": 0x74, "f6": 0x75, "f7": 0x76, "f8": 0x77,
    "f9": 0x78, "f10": 0x79, "f11": 0x7A, "f12": 0x7B,
    "media_next": 0xB0, "media_prev": 0xB1, "media_stop": 0xB2, "media_play_pause": 0xB3,
    "volume_mute": 0xAD, "volume_down": 0xAE, "volume_up": 0xAF,
}

def send_inputs(inputs):
    arr = (INPUT * len(inputs))(*inputs)
    sent = user32.SendInput(len(inputs), arr, ctypes.sizeof(INPUT))
    if sent != len(inputs):
        raise RuntimeError(f"SendInput sent {sent}/{len(inputs)} events (err={ctypes.get_last_error()})")

def move_mouse(x, y):
    sw = max(1, user32.GetSystemMetrics(0))
    sh = max(1, user32.GetSystemMetrics(1))
    nx = int(round(max(0, min(sw - 1, x)) * 65535 / max(1, sw - 1)))
    ny = int(round(max(0, min(sh - 1, y)) * 65535 / max(1, sh - 1)))
    inp = INPUT(type=INPUT_MOUSE, union=_INPUT_UNION(mi=MOUSEINPUT(dx=nx, dy=ny, mouseData=0, dwFlags=MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE, time=0, dwExtraInfo=0)))
    send_inputs([inp])
    user32.SetCursorPos(int(x), int(y))

def assert_target_foreground(step):
    identity = step.get("groundedWindow") or {}
    expected_handle = identity.get("handle")
    expected_pid = identity.get("pid")
    if expected_handle in (None, "") or expected_pid in (None, ""):
        raise RuntimeError("Click refused: expected foreground window identity is missing.")
    try:
        expected_handle = int(str(expected_handle), 0)
    except ValueError:
        expected_handle = int(str(expected_handle), 10)
    hwnd = user32.GetForegroundWindow()
    process_id = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(process_id))
    if int(hwnd or 0) != expected_handle or int(process_id.value) != int(expected_pid):
        raise RuntimeError("Click refused: the foreground window changed after target verification.")

def click_at(x, y, button="left", clicks=1, expected_step=None):
    move_mouse(x, y)
    time.sleep(0.04)
    down_flag = MOUSEEVENTF_RIGHTDOWN if button == "right" else MOUSEEVENTF_LEFTDOWN
    up_flag = MOUSEEVENTF_RIGHTUP if button == "right" else MOUSEEVENTF_LEFTUP
    for _ in range(max(1, clicks)):
        if expected_step is not None:
            assert_target_foreground(expected_step)
        send_inputs([
            INPUT(type=INPUT_MOUSE, union=_INPUT_UNION(mi=MOUSEINPUT(dx=0, dy=0, mouseData=0, dwFlags=down_flag, time=0, dwExtraInfo=0))),
            INPUT(type=INPUT_MOUSE, union=_INPUT_UNION(mi=MOUSEINPUT(dx=0, dy=0, mouseData=0, dwFlags=up_flag, time=0, dwExtraInfo=0))),
        ])
        if clicks > 1:
            time.sleep(0.07)

def scroll_wheel(direction="down", amount=3, x=None, y=None):
    if x is not None and y is not None:
        move_mouse(x, y)
        time.sleep(0.03)
    ticks = int(amount) * 120
    delta = -ticks if str(direction).lower() == "down" else ticks
    delta_dword = delta & 0xFFFFFFFF
    send_inputs([
        INPUT(type=INPUT_MOUSE, union=_INPUT_UNION(mi=MOUSEINPUT(dx=0, dy=0, mouseData=delta_dword, dwFlags=MOUSEEVENTF_WHEEL, time=0, dwExtraInfo=0)))
    ])

def type_unicode(text, press_enter=False):
    for ch in text:
        if ch == "\n":
            press_vk(VK_MAP["enter"])
            continue
        code = ord(ch)
        send_inputs([
            INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=0, wScan=code, dwFlags=KEYEVENTF_UNICODE, time=0, dwExtraInfo=0))),
            INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=0, wScan=code, dwFlags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, time=0, dwExtraInfo=0))),
        ])
        time.sleep(0.008)
    if press_enter:
        time.sleep(0.03)
        press_vk(VK_MAP["enter"])

def resolve_vk(key_name):
    k = str(key_name).strip().lower()
    if k in VK_MAP:
        return VK_MAP[k]
    if len(k) == 1:
        vk = user32.VkKeyScanW(ord(k)) & 0xFF
        if vk != 0xFF:
            return vk
    raise ValueError(f"Unsupported key: {key_name}")

def press_vk(vk):
    send_inputs([
        INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=vk, wScan=0, dwFlags=0, time=0, dwExtraInfo=0))),
        INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=vk, wScan=0, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=0))),
    ])

def lock_workstation():
    # Official Win32 API — Windows blocks synthetic Win+L SendInput at the OS security boundary
    ok = user32.LockWorkStation()
    if not ok:
        raise RuntimeError(f"LockWorkStation failed (err={ctypes.get_last_error()})")
    return {"ok": True, "method": "LockWorkStation"}

def press_hotkey(keys):
    norm = [str(k).strip().lower() for k in keys]
    if len(norm) == 2 and norm[0] in ("win", "lwin", "meta") and norm[1] == "l":
        return lock_workstation()
    if len(norm) == 2 and norm[1] in ("win", "lwin", "meta") and norm[0] == "l":
        return lock_workstation()
    vks = [resolve_vk(k) for k in keys]
    downs = [INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=vk, wScan=0, dwFlags=0, time=0, dwExtraInfo=0))) for vk in vks]
    ups = [INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=vk, wScan=0, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=0))) for vk in reversed(vks)]
    send_inputs(downs)
    time.sleep(0.05)
    send_inputs(ups)
    return {"ok": True, "keys": keys}

SAFE_APPS = {
    "notepad":    {"cmd": ["notepad.exe"], "title": "notepad", "click_center": True},
    "calc":       {"cmd": ["calc.exe"], "title": "calculator", "click_center": False},
    "calculator": {"cmd": ["calc.exe"], "title": "calculator", "click_center": False},
    "paint":      {"cmd": ["mspaint.exe"], "title": "paint", "click_center": False},
    "mspaint":    {"cmd": ["mspaint.exe"], "title": "paint", "click_center": False},
    "explorer":   {"cmd": ["explorer.exe"], "title": "explorer", "click_center": False},
    "cmd":        {"cmd": ["cmd.exe"], "title": "command prompt", "click_center": False},
    "powershell": {"cmd": ["powershell.exe"], "title": "powershell", "click_center": False},
    "terminal":   {"cmd": ["wt.exe"], "title": "terminal", "click_center": False},
    "vscode":             {"cmd": ["cmd.exe", "/c", "start", "", "code"], "title": "visual studio code", "click_center": False},
    "visual studio code": {"cmd": ["cmd.exe", "/c", "start", "", "code"], "title": "visual studio code", "click_center": False},
    "vs code":            {"cmd": ["cmd.exe", "/c", "start", "", "code"], "title": "visual studio code", "click_center": False},
    "code":               {"cmd": ["cmd.exe", "/c", "start", "", "code"], "title": "visual studio code", "click_center": False},
    "chrome":     {"cmd": ["cmd.exe", "/c", "start", "", "chrome"], "title": "chrome", "click_center": False},
    "edge":       {"cmd": ["cmd.exe", "/c", "start", "", "msedge"], "title": "edge", "click_center": False},
    "brave":      {"cmd": ["cmd.exe", "/c", "start", "", "brave"], "title": "brave", "click_center": False},
}

class RECT(ctypes.Structure):
    _fields_ = [("left", wintypes.LONG), ("top", wintypes.LONG), ("right", wintypes.LONG), ("bottom", wintypes.LONG)]

def find_visible_windows(query):
    q = str(query).strip().lower()
    matched = []
    EnumWindowsProc = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)

    def cb(hwnd, lparam):
        if user32.IsWindowVisible(hwnd):
            length = user32.GetWindowTextLengthW(hwnd)
            if length > 0:
                buf = ctypes.create_unicode_buffer(length + 1)
                user32.GetWindowTextW(hwnd, buf, length + 1)
                title = buf.value
                if q in title.lower():
                    matched.append((hwnd, title))
        return True

    user32.EnumWindows(EnumWindowsProc(cb), 0)
    return matched

def force_foreground(hwnd):
    fg = user32.GetForegroundWindow()
    cur_tid = ctypes.windll.kernel32.GetCurrentThreadId()
    fg_tid = user32.GetWindowThreadProcessId(fg, None) if fg else 0
    tgt_tid = user32.GetWindowThreadProcessId(hwnd, None)

    if fg_tid and fg_tid != cur_tid:
        user32.AttachThreadInput(cur_tid, fg_tid, True)
    if tgt_tid and tgt_tid != cur_tid:
        user32.AttachThreadInput(cur_tid, tgt_tid, True)

    try:
        user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        user32.BringWindowToTop(hwnd)
        user32.SetForegroundWindow(hwnd)
        user32.SetFocus(hwnd)
    finally:
        if fg_tid and fg_tid != cur_tid:
            user32.AttachThreadInput(cur_tid, fg_tid, False)
        if tgt_tid and tgt_tid != cur_tid:
            user32.AttachThreadInput(cur_tid, tgt_tid, False)

def find_start_menu_shortcut(app_name):
    q = re.sub(r"\s+", " ", str(app_name).strip().lower())
    if not q or len(q) < 2:
        return None
    roots = [
        os.path.join(os.environ.get("ProgramData", r"C:\ProgramData"), r"Microsoft\Windows\Start Menu\Programs"),
        os.path.join(os.environ.get("APPDATA", ""), r"Microsoft\Windows\Start Menu\Programs"),
    ]
    roots = [os.path.abspath(r) for r in roots if r and os.path.isdir(r)]
    exact = []
    partial = []

    for root in roots:
        for dirpath, _, filenames in os.walk(root):
            for fname in filenames:
                if not fname.lower().endswith(".lnk"):
                    continue
                stem = fname[:-4].strip().lower()
                if any(bad in stem for bad in ("uninstall", "help", "readme", "release notes")):
                    continue
                full = os.path.abspath(os.path.join(dirpath, fname))
                if not full.startswith(root + os.sep):
                    continue
                if stem == q:
                    exact.append((len(stem), full, fname[:-4]))
                elif q in stem or (len(q) >= 4 and all(tok in stem for tok in q.split())):
                    partial.append((len(stem), full, fname[:-4]))

    matches = exact or partial
    if not matches:
        return None
    matches.sort(key=lambda t: t[0])
    return matches[0][1], matches[0][2]

def find_app_path_registry(app_name):
    q = re.sub(r"\s+", " ", str(app_name).strip().lower())
    if not q or not re.fullmatch(r"[a-z0-9._-]+", q):
        return None
    exe_name = q if q.endswith(".exe") else f"{q}.exe"
    subkeys = (
        rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{exe_name}",
        rf"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\{exe_name}",
    )
    for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        for sub in subkeys:
            try:
                with winreg.OpenKey(hive, sub) as k:
                    val = str(winreg.QueryValue(k, None) or "").strip().strip('"')
                    if val and val.lower().endswith(".exe") and os.path.isfile(val):
                        title = os.path.splitext(os.path.basename(val))[0]
                        return val, title
            except OSError:
                continue
    return None

def find_start_app_uwp(app_name):
    q = re.sub(r"\s+", " ", str(app_name).strip().lower())
    if not q or len(q) < 2:
        return None
    try:
        proc = subprocess.run(
            ["powershell.exe", "-NoProfile", "-Command", "Get-StartApps | ConvertTo-Json -Compress"],
            capture_output=True, text=True, timeout=6, check=False,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return None
        data = json.loads(proc.stdout)
        if isinstance(data, dict):
            data = [data]
        exact = []
        partial = []
        for entry in data:
            name = str(entry.get("Name") or "").strip()
            app_id = str(entry.get("AppID") or "").strip()
            if not name or not app_id:
                continue
            low = name.lower()
            if any(bad in low for bad in ("uninstall", "help", "readme", "release notes")):
                continue
            if low == q:
                exact.append((len(low), app_id, name))
            elif q in low or (len(q) >= 4 and all(tok in low for tok in q.split())):
                partial.append((len(low), app_id, name))
        matches = exact or partial
        if not matches:
            return None
        matches.sort(key=lambda t: t[0])
        return matches[0][1], matches[0][2]
    except Exception:
        return None

def open_url(url, background=False):
    raw = str(url or "").strip()
    if any(ch in raw for ch in ("\r", "\n", "\0", '"', "'")):
        raise ValueError(f"Invalid characters in URL: {raw}")
    parsed = urllib.parse.urlparse(raw)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        raise ValueError(f"Only valid http/https URLs are allowed: {raw}")
    prev_fg = user32.GetForegroundWindow() if background else None
    ok = webbrowser.open(raw, new=2, autoraise=not background)
    if background and prev_fg:
        time.sleep(0.35)
        force_foreground(prev_fg)
    return {"opened": bool(ok), "url": raw, "background": bool(background)}

def open_safe_app(app_name, background=False):
    key = re.sub(r"\s+", " ", str(app_name).strip().lower())
    cfg = SAFE_APPS.get(key)
    resolved_title = None
    source = "builtin"
    prev_fg = user32.GetForegroundWindow() if background else None

    startupinfo = None
    if background:
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startupinfo.wShowWindow = 7  # SW_SHOWMINNOACTIVE

    if cfg:
        resolved_title = cfg["title"]
        before_handles = {h for h, _ in find_visible_windows(resolved_title)}
        subprocess.Popen(cfg["cmd"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, startupinfo=startupinfo)
    else:
        shortcut_hit = find_start_menu_shortcut(key)
        reg_hit = None if shortcut_hit else find_app_path_registry(key)
        uwp_hit = None if (shortcut_hit or reg_hit) else find_start_app_uwp(key)

        if shortcut_hit:
            shortcut_path, resolved_title = shortcut_hit
            source = "start_menu"
            before_handles = {h for h, _ in find_visible_windows(resolved_title)}
            if background:
                shell32.ShellExecuteW(None, "open", shortcut_path, None, None, 7)  # SW_SHOWMINNOACTIVE
            else:
                os.startfile(shortcut_path)
        elif reg_hit:
            exe_path, resolved_title = reg_hit
            source = "app_paths_registry"
            before_handles = {h for h, _ in find_visible_windows(resolved_title)}
            subprocess.Popen([exe_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, startupinfo=startupinfo)
        elif uwp_hit:
            app_id, resolved_title = uwp_hit
            source = "start_apps"
            before_handles = {h for h, _ in find_visible_windows(resolved_title)}
            subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{app_id}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, startupinfo=startupinfo)
        else:
            raise ValueError(f"App '{app_name}' not found in built-in apps, Start Menu shortcuts, App Paths registry, or installed Start Apps.")

    # Poll up to 4.5s for the newly opened (or existing) window to appear
    target_hwnd = None
    deadline = time.time() + 4.5
    while time.time() < deadline:
        matches = find_visible_windows(resolved_title)
        new_ones = [m for m in matches if m[0] not in before_handles]
        if new_ones:
            target_hwnd = new_ones[0][0]
            break
        if matches and time.time() + 2.5 < deadline:
            pass
        elif matches:
            target_hwnd = matches[0][0]
            break
        time.sleep(0.15)

    if background:
        if target_hwnd:
            user32.ShowWindow(target_hwnd, 7)  # SW_SHOWMINNOACTIVE (keep minimized)
        if prev_fg:
            force_foreground(prev_fg)
    elif target_hwnd:
        force_foreground(target_hwnd)
        time.sleep(0.35)
        if cfg and cfg.get("click_center"):
            r = RECT()
            if user32.GetWindowRect(target_hwnd, ctypes.byref(r)):
                cx = int((r.left + r.right) / 2)
                cy = int((r.top + r.bottom) / 2)
                click_at(cx, cy, button="left", clicks=1)
                time.sleep(0.15)
    return {"launched": resolved_title or key, "source": source, "background": bool(background)}

def window_action(query="", mode="minimize"):
    m = str(mode or "").strip().lower()
    if query:
        matched = find_visible_windows(query)
        if not matched:
            return {"ok": False, "reason": f"No visible window matched '{query}'"}
        hwnd, title = matched[0]
    else:
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return {"ok": False, "reason": "No foreground window found"}
        length = user32.GetWindowTextLengthW(hwnd)
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value

    if m == "minimize":
        user32.ShowWindow(hwnd, 6)  # SW_MINIMIZE
    elif m == "maximize":
        user32.ShowWindow(hwnd, 3)  # SW_MAXIMIZE
    elif m == "restore":
        user32.ShowWindow(hwnd, 9)  # SW_RESTORE
    elif m == "close":
        user32.PostMessageW(hwnd, 0x0010, 0, 0)  # WM_CLOSE (graceful close)
    else:
        raise ValueError(f"Unsupported window_action mode: {mode}")
    return {"ok": True, "mode": m, "title": title}

def focus_window_by_query(query):
    matched = find_visible_windows(query)
    if not matched:
        return {"focused": False, "reason": f"No visible window matched '{query}'"}
    hwnd, title = matched[0]
    force_foreground(hwnd)
    time.sleep(0.25)
    return {"focused": True, "title": title}

def switch_browser_tab(query, browser="", background=False):
    script_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "browser_tabs.ps1")
    with open(script_path, "r", encoding="utf-8") as f:
        script = f.read()
    prev_fg = user32.GetForegroundWindow() if background else None
    env = os.environ.copy()
    env["ARIA_TAB_MODE"] = "switch"
    env["ARIA_TAB_QUERY"] = str(query or "")
    env["ARIA_TAB_BROWSER"] = str(browser or "")
    env["ARIA_TAB_BACKGROUND"] = "1" if background else "0"
    proc = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", "-"],
        input=script + "\n",
        capture_output=True, text=True, env=env, timeout=10, check=False,
    )
    marker = "ARIA_TABS_B64:"
    b64_line = next((l.strip() for l in proc.stdout.splitlines() if l.strip().startswith(marker)), None)
    if not b64_line:
        raise RuntimeError(f"Tab switch helper failed: {(proc.stderr or proc.stdout).strip()[-200:]}")
    data = json.loads(base64.b64decode(b64_line[len(marker):]).decode("utf-8"))
    sw = data.get("switched")
    if not data.get("ok") or not sw:
        return {"ok": False, "error": data.get("error") or f"No tab matched '{query}'"}
    if not background and sw.get("method") == "bounds" and sw.get("centerX") is not None and sw.get("centerY") is not None:
        click_at(int(sw["centerX"]), int(sw["centerY"]), button="left", clicks=1)
    if background and prev_fg:
        force_foreground(prev_fg)
    time.sleep(0.25)
    return {"ok": True, "browser": sw.get("browser"), "tab": sw.get("name"), "method": sw.get("method"), "background": bool(background)}

def get_foreground_title():
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return ""
    length = user32.GetWindowTextLengthW(hwnd)
    if length <= 0:
        return ""
    buf = ctypes.create_unicode_buffer(length + 1)
    user32.GetWindowTextW(hwnd, buf, length + 1)
    return buf.value

def run_action(step):
    act = step.get("action")
    if act in ("click", "click_element"):
        click_at(int(step["x"]), int(step["y"]), button=step.get("button", "left"), clicks=1, expected_step=step)
        return {"ok": True, "action": act, "x": int(step["x"]), "y": int(step["y"])}
    if act == "double_click":
        click_at(int(step["x"]), int(step["y"]), button="left", clicks=2, expected_step=step)
        return {"ok": True, "action": act, "x": int(step["x"]), "y": int(step["y"])}
    if act == "right_click":
        click_at(int(step["x"]), int(step["y"]), button="right", clicks=1, expected_step=step)
        return {"ok": True, "action": act, "x": int(step["x"]), "y": int(step["y"])}
    if act == "move_mouse":
        move_mouse(int(step["x"]), int(step["y"]))
        return {"ok": True, "action": act, "x": int(step["x"]), "y": int(step["y"])}
    if act == "scroll":
        scroll_wheel(step.get("direction", "down"), int(step.get("amount", 3)), step.get("x"), step.get("y"))
        return {"ok": True, "action": act, "direction": step.get("direction", "down"), "amount": int(step.get("amount", 3))}
    if act == "type_text":
        if os.environ.get("ARIA_ALLOW_SELF_INPUT") != "1":
            fg_title = get_foreground_title().lower()
            if "aria — workflow dashboard" in fg_title or "aria - workflow dashboard" in fg_title:
                raise RuntimeError("Refused to type into Aria dashboard window. Focus or open the target app/tab first.")
        type_unicode(str(step.get("text", "")), press_enter=bool(step.get("pressEnter", False)))
        return {"ok": True, "action": act, "chars": len(str(step.get("text", "")))}
    if act == "hotkey":
        res = press_hotkey(step.get("keys", []))
        return {"action": act, **(res if isinstance(res, dict) else {"ok": True, "keys": step.get("keys", [])})}
    if act == "lock_screen":
        res = lock_workstation()
        return {"action": act, **res}
    if act == "open_app":
        meta = open_safe_app(step.get("app", ""), background=bool(step.get("background", False)))
        return {"ok": True, "action": act, "app": step.get("app", ""), **meta}
    if act == "open_url":
        meta = open_url(step.get("url", ""), background=bool(step.get("background", False)))
        return {"ok": bool(meta.get("opened")), "action": act, **meta}
    if act == "window_action":
        res = window_action(step.get("query", ""), mode=step.get("mode", "minimize"))
        return {"action": act, **res}
    if act == "close_window":
        res = window_action(step.get("query", ""), mode="close")
        return {"action": act, **res}
    if act == "switch_tab":
        res = switch_browser_tab(step.get("query", ""), browser=step.get("browser", ""), background=bool(step.get("background", False)))
        return {"action": act, **res}
    if act == "close_tab":
        q = str(step.get("query") or "").strip()
        if q:
            sw = switch_browser_tab(q, browser=step.get("browser", ""))
            if not sw.get("ok"):
                return {"action": act, **sw}
            time.sleep(0.2)
        press_hotkey(["ctrl", "w"])
        return {"ok": True, "action": act, "query": q or "active_tab"}
    if act == "focus_window":
        res = focus_window_by_query(step.get("query", ""))
        return {"ok": bool(res.get("focused")), "action": act, **res}
    if act == "wait":
        ms = min(5000, max(50, int(step.get("ms", 400))))
        time.sleep(ms / 1000.0)
        return {"ok": True, "action": act, "ms": ms}
    raise ValueError(f"Unknown desktop action: {act}")

def main():
    raw = os.environ.get("ARIA_DESKTOP_ACTIONS") or sys.stdin.read()
    actions = json.loads(raw)
    if isinstance(actions, dict):
        actions = [actions]
    results = []
    for step in actions:
        results.append(run_action(step))
        time.sleep(0.12)
    print(json.dumps({"ok": True, "results": results}))

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
        sys.exit(1)
