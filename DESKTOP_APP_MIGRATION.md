# Aria Desktop App & Windows SDK Migration Plan

**Workspace Reference:** `c:\Users\Abcom\Desktop\aria1`  
**Isolated App Target Folder:** `c:\Users\Abcom\Desktop\aria1\aria\` *(duplicate the existing app into `aria/` and perform all native app edits/renames inside `aria/` — **do NOT modify** the original files in `c:\Users\Abcom\Desktop\aria1\`)*

This document is the complete blueprint for converting **Aria (`ARIA_1.1`)** from a browser-hosted dashboard (`:5173`) + Node.js/PowerShell backend (`:4200` / `:4201`) into a **standalone native Windows desktop application (`Aria.exe`)** powered by **Tauri v2 (Rust)** + a **C# / .NET 8 Windows SDK helper**, while preserving **100% of Aria's existing features and functionality**.

---

## Why We Are Making This (Context for Future Sessions)

Aria's intelligence, voice (`faster-whisper` + `edge-tts`), vision, and Windows automation already run locally, **but hosting the UI in a browser tab + shelling out to PowerShell creates real friction**:

1. **Browser Tab Friction:** Aria currently lives inside a Chrome/Brave tab (`:5173`). It has no system tray icon, no floating always-on-top Mini-Orb, and no global OS hotkey (`Ctrl + Space`) to wake/talk from any app.
2. **PowerShell Subprocess Latency:** Every desktop observation spawns separate `powershell.exe` + `.NET Add-Type` processes (`ui_tree.ps1`, `browser_tabs.ps1`, `WindowMonitor.js`), adding hundreds of milliseconds per step. A single persistent C# / .NET 8 Windows SDK daemon over `stdin`/`stdout` eliminates that overhead.
3. **Sleep vs. Armed Triggers:** Right now `TriggerManager` runs inside `aria.js`, so armed timers prevent `supervisor.js` from fully exiting the heavy AI/Python worker during sleep. Moving trigger scheduling into the native Rust shell lets the worker sit at `0%` RAM until a trigger or hotkey fires.
4. **Elevated / Admin Window Limits:** Standard-privilege `SendInput` is blocked by Windows on Admin windows (Task Manager, elevated terminals, installers). A native app can pair with an optional elevated helper when approved via `Ask First`.
5. **Two-Terminal Startup:** Users currently run `npm.cmd run server` and `npm.cmd run dev` separately. Packaging as `Aria.exe` gives a single-click native app and `.msi` installer.

---

## 1. Current Workspace Map (Reference Locations)

| Path (relative to `c:\Users\Abcom\Desktop\aria1`) | Role / What Lives Here |
| :--- | :--- |
| `src/` | React 19 + Vite frontend (`App.jsx`, `OrbPage.jsx`, `ChatPage.jsx`, `WorkbenchPage.jsx`, `HistoryPage.jsx`, `SettingsPage.jsx`, `SleepClock.jsx`, `components/animated-icons/`, `utils/speechText.js`) |
| `public/` | Static assets (`aria_logo.svg`, `star.svg`, `aria-star.png`, `favicon.svg`, `icons.svg`) |
| `server/supervisor.js` | Lightweight `:4200` sleep/wake proxy that spawns/stops `aria.js` |
| `server/aria.js` | Main `:4201` backend server, WebSocket hub, EventBus, and pipeline host |
| `server/src/layers/` | 6-stage pipeline (`InputParser`, `ContextManager`, `RouterLayer`, `ExecutionLayer`, `ReflectionLayer`, `OutputLayer` + `ModelScoreManager`) |
| `server/src/desktop/` | `DesktopPipeline.js`, `DesktopActionPlanner.js`, `DesktopController.js`, `UIAutomationService.js`, `scripts/` (`ui_tree.ps1`, `browser_tabs.ps1`, `desktop_input.py`) |
| `server/src/vision/` | `VisualContextManager.js`, `VisionService.js`, `OCRService.js`, `ScreenCapture.js`, `VisionCache.js`, `WindowMonitor.js`, `capture_screen.py` |
| `server/src/voice/` | `whisper_worker.py` (`faster-whisper`), `tts_worker.py` (`edge-tts`) |
| `server/src/triggers/` | `TriggerManager.js` + `server/.aria-triggers.json` |
| `server/src/plugins/` | `PluginManager.js`, `websearch`, `generate_image`, `file_reader`, `run_command`, `timer`, `ollama_pull` |
| `windows/AriaNotificationCompanion/` | Windows toast notification companion |
| `server/*.json` | Persisted state (`user_data.json`, `memory.json`, `execution_trace.json`, `.aria-model-scores.json`, `.aria-triggers.json`) |

### New Folders to Create During Migration

| New Path | Purpose |
| :--- | :--- |
| `native/AriaWinSdk/` | Persistent C# / .NET 8 Windows SDK sidecar (`AriaWinSdk.exe`) replacing `ui_tree.ps1`, `browser_tabs.ps1`, `WindowMonitor.js`, and `desktop_input.py` |
| `src-tauri/` | Tauri v2 Rust desktop shell (`Cargo.toml`, `tauri.conf.json`, `src/main.rs`, tray, global hotkeys, Mini-Orb window, trigger daemon) |

---

## 2. Full Feature Integration Checklist (Must All Work in `Aria.exe`)

Every existing capability in `ARIA_1.1` must be preserved and wired into the native app:

- **6-Stage Agent Pipeline & 10 Execution Modes:** `reactive`, `terminal`, `complex`, `document`, `feature`, `desktop`, `desktop_tabs`, `notification`, `trigger`, `subagent`.
- **Adaptive Model Health Scoreboard:** `ModelScoreManager` (`0–100` scores, cooldowns, `response_format: { type: 'json_object' }` with automatic fallback, Ollama local fallback).
- **True Sleep / Wake & Triggers:** `SleepClock` Always-On screen, zero-RAM worker sleep, and `TriggerManager` (time delays, intervals, `window_open`, `process_running`, `file_exists` persisted in `.aria-triggers.json`).
- **Voice (STT & TTS):** `faster-whisper` (`small.en`, `cpu/int8`) + `edge-tts` (`en-US-AvaNeural`) with `speechText.js` pause formatting, Orb Audio toggle, and concise tab summaries.
- **3D & Animated UI:** `OrbPage` (Three.js GLSL orb, starfield, nebula, orbital rings), `HistoryPage` (3D DNA timeline), `ChatPage` (AI session naming, collapsed topic icons), two-color animated SVG icons synced to Dark/Light theme + Settings accent swatches.
- **Screen Awareness & Desktop/Browser Automation:** Opt-in `Eyes` & `Control`, `Ask First` safety gate, URL- & title-aware browser tab reuse, in-page vs chrome UIA grounding, `extract_page_text` + one-pass quiz solver, active-window scroll centering, `lock_screen` (`user32.LockWorkStation`), and 5-error hard stop.
- **Plugins & Temp Media:** `websearch` (DDG + Bing), `/proxy` image proxy, `yt-dlp` + `ffmpeg` temp video extraction/cleanup, `generate_image`, `file_reader`, `run_command`.

---

## 3. Prerequisites (One-Time Windows Setup)

1. **Node.js & npm** *(already installed)*
2. **Python** *(already installed for `whisper_worker.py` / `tts_worker.py`)*
3. **Microsoft Edge WebView2** *(pre-installed on Windows 10/11)*
4. **Rust (`rustup`):** Install from [rustup.rs](https://rustup.rs/)
5. **Visual Studio Build Tools:** Install with **"Desktop development with C++"** workload
6. **.NET 8 SDK:** Install from [dotnet.microsoft.com](https://dotnet.microsoft.com/)

---

## 4. Step-by-Step Execution Plan

### Step 1: Build the Persistent C# / .NET 8 Windows SDK Helper (`native/AriaWinSdk/`)
- **Goal:** Eliminate `powershell.exe` + `.NET Add-Type` startup overhead on every desktop/tab check.
- **Actions:**
  1. Initialize `native/AriaWinSdk/AriaWinSdk.csproj` targeting `net8.0-windows` with `UseWindowsForms` / `UIAutomationClient` references.
  2. Implement a persistent `stdin`/`stdout` JSON-RPC loop (matching `whisper_worker.py` / `tts_worker.py` pattern):
     - `get_ui_tree` (replaces `ui_tree.ps1`)
     - `list_tabs` / `switch_tab` / `close_tab` with `Get-WindowAddressUrl` + `SelectionItemPatternUrlProbe` (replaces `browser_tabs.ps1`)
     - `get_active_window` (replaces `WindowMonitor.js` PowerShell spawn)
     - `input_action` (`click`, `double_click`, `type_text`, `hotkey`, `scroll_at`, `lock_screen`, `open_app` 4-tier resolver — replaces `desktop_input.py`)
     - `capture_screen` / `local_ocr` (optional DXGI + `Windows.Media.Ocr`)
  3. Update `UIAutomationService.js`, `WindowMonitor.js`, and `DesktopController.js` in `server/src/` to call the persistent `AriaWinSdk.exe` process.
  4. Verify with `node --test` and live desktop/tab tests.

### Step 2: Initialize Tauri v2 Desktop Shell (`src-tauri/`)
- **Goal:** Wrap the React 19 + Vite UI in a standalone native Windows app (`Aria.exe`).
- **Actions:**
  1. Run `npm.cmd install -D @tauri-apps/cli@latest` and `npm.cmd install @tauri-apps/api@latest`.
  2. Initialize `src-tauri/` (`npx tauri init`) pointing `frontendDist` to `../dist` and `devUrl` to `http://localhost:5173`.
  3. Add Tauri plugins:
     - `tauri-plugin-global-shortcut` (global wake hotkey, e.g. `Ctrl + Space`)
     - `tauri-plugin-autostart` (optional Launch-on-Boot)
     - `tauri-plugin-shell` / sidecar config for `AriaWinSdk.exe`, `node` (`server/aria.js`), and Python voice workers.
  4. Configure **System Tray** in `src-tauri/src/main.rs` (*Open Dashboard*, *Toggle Mini-Orb*, *Eyes ON/OFF*, *Control ON/OFF*, *Sleep / Wake*, *Quit*).

### Step 3: Add Floating Mini-Orb & Native Sleep/Trigger Daemon
- **Goal:** Make Aria feel like a true OS-level assistant even when the main dashboard is closed.
- **Actions:**
  1. Add a second Tauri window (`mini-orb`) in `tauri.conf.json` (`transparent: true`, `decorations: false`, `alwaysOnTop: true`, `resizable: false`).
  2. Create a compact `MiniOrbView` route in `src/` rendering the 3D Orb + live mic/status ring; double-clicking opens the main dashboard.
  3. Move `TriggerManager` timer & condition polling into Rust (`src-tauri/`) so `aria.js` and Python workers can exit completely (`0%` RAM) during sleep and respawn only when a trigger or hotkey fires.

### Step 4: Frontend Native Bridge & Code-Splitting (`src/`)
- **Goal:** Remove browser-only assumptions and speed up app launch.
- **Actions:**
  1. Abstract backend connection in `src/App.jsx` so it works seamlessly inside Tauri WebView2 (and still falls back to `localhost:4200` in dev mode).
  2. Lazy-load heavy views (`OrbPage.jsx`, `HistoryPage.jsx`, `WorkbenchPage.jsx`, `docx-preview`) with `React.lazy()`.
  3. Wire Settings UI controls for **Global Hotkey**, **Launch on Boot**, and **Mini-Orb Mode**.

### Step 5: Bundle & Build Standalone `Aria.exe`
- **Goal:** Produce a single-click Windows app and installer.
- **Actions:**
  1. Build `native/AriaWinSdk/` (`dotnet publish -c Release -r win-x64 --self-contained`).
  2. Build frontend (`npm.cmd run build`).
  3. Run `npx tauri build` to generate `src-tauri/target/release/Aria.exe` and the `.msi` / NSIS installer.
  4. Test cold launch, tray sleep/wake, global hotkey, voice STT/TTS, `DesktopPipeline`, and `SleepClock` inside the standalone `Aria.exe`.
