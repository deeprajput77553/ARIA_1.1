# Aria Desktop (`v1.1.1`) — Further Improvement Plan

**Workspace:** `c:\Users\Abcom\Desktop\aria1\aria\`  
**Branch:** `feat/desktop-app`  
**Current Baseline:** Standalone Tauri v2 desktop app (`Aria_1.1.1_x64_en-US.msi` / `-setup.exe`), in-process single-app Windows `UserNotificationListener` bridge (`src-tauri/src/win_notifications.rs`), notification router fallback & feed deduplication, `40/40` backend tests passing.

---

## 1. Visual UI & Notification Bugs Captured Live (Priority P0)

Issues observed directly in the running `v1.1.1` desktop app screenshot (`Mini-Orb` + `Chat` view):

- [x] **Fix Mini-Orb always showing `● Connecting` while Dashboard is `Processing`**
  - **Cause:** `src/App.jsx` skips opening a WebSocket in `isMiniOrbMode`, so the `connected` prop passed to `src/components/MiniOrbWidget.jsx` stays `false`. `MiniOrbWidget.jsx` computes `effectiveOrbStatus = !connected ? 'OFFLINE' : ...` and ignores `ev.payload?.connected` inside `aria:orb-status` / `localStorage['aria_live_orb_status']`.
  - **Fix:** Track live `bridgeConnected` state updated from `aria:orb-status` & `storage` events (seeded from cached `aria_live_orb_status`) inside `MiniOrbWidget.jsx` so Mini-Orb accurately reflects `Listening`, `Working · ...`, `Speaking`, or `Paused` in real time.

- [x] **Remove rectangular window outline & clipped OS tooltip on Mini-Orb**
  - **Cause:** `src-tauri/tauri.conf.json` configures `"mini-orb"` with `"transparent": true, "decorations": false` without `"shadow": false`, causing Windows DWM to draw a faint rectangular frame around the `180×215` transparent window. `MiniOrbWidget.jsx` also sets native HTML `title="Drag to move • Double-click to open Aria Dashboard"`, which clips mid-word at the window edge.
  - **Fix:** Add `"shadow": false` to the `"mini-orb"` window config in `src-tauri/tauri.conf.json`, replace the native `title` attribute with a compact hover pill/controls overlay (including a hover `×` hide button), and optionally remember last Mini-Orb screen coordinates so it doesn't sit over right-aligned chat bubbles.

- [x] **Fix blank-looking streaming placeholder (`.`) in Chat**
  - **Cause:** `src/pages/ChatPage.jsx` (`renderMessageContent`, when `msg.id === 'ai-pending'` and `!msg.text`) renders `.thinking-dots` (`<span>.</span><span>.</span><span>.</span>`), which fades two dots out so only a single tiny `.` appears inside an empty bubble above `Processing`.
  - **Fix:** Replace with a clearly visible pulsing indicator (`Thinking…` or all 3 dots keeping `min-opacity >= 0.3`) and keep user message spacing/contrast clear even on short messages like `"hi"`.

- [x] **Deduplicate identical Windows toast content & stop mid-word summary chopping**
  - **Cause:** Windows Action Center can emit multiple toast IDs with identical `appName + title + body` (e.g., two `HP Audio Control: New audio device detected` alerts). `server/src/plugins/NotificationFeedStore.js` currently deduplicates only by `(id, sourceName)`. Meanwhile `server/src/layers/ExecutionLayer.js` (`_handleWindowsNotification`) joins raw strings with `" | "` and slices at `.slice(0, 240)` mid-word (`"...New audi"`).
  - **Fix:** Deduplicate identical `(sourceName, title, body)` entries in `NotificationFeedStore.js` (collapsing duplicates with a count or keeping newest), summarize across distinct apps cleanly at word/item boundaries, and let the LLM/formatter produce concise spoken/toast summaries.

---

## 2. Windows Packaging, Identity & Permissions (Priority P1)

- [x] **Auto-relaunch with `Aria.DesktopApp` Package Identity (eliminate shortcut trap)**
  - **Gap:** Standard `.lnk` shortcuts (`C:\Users\Public\Desktop\Aria.lnk`, `C:\ProgramData\Microsoft\Windows\Start Menu\Programs\Aria\Aria.lnk`), autostart, and the MSI finish screen invoke `aria-desktop.exe` unpackaged (`com.aria.desktop`), causing `packageIdentity: false` and showing duplicate `Aria` Start Menu entries.
  - **Fix:** In `src-tauri/src/lib.rs`, detect `!win_notifications::has_package_identity()` when `Aria.DesktopApp` is registered and relaunch via `shell:AppsFolder\Aria.DesktopApp_a51mam56chz96!AriaApp`. Update `native/AriaIdentity/Install-AriaNotificationIdentity.ps1` to repoint the Desktop/Start Menu `.lnk` shortcuts cleanly.

- [x] **Settings status & live `NotificationChanged` listener**
  - **Gap:** `src/pages/SettingsPage.jsx` does not display current Windows Notification Access status (`allowed` / `denied` / `needsPackageIdentity`) or offer a one-click permission test button. `src-tauri/src/win_notifications.rs` reads Action Center on demand only.
  - **Fix:** Expose notification status in Settings via `get_windows_notifications`, subscribe to `UserNotificationListener::NotificationChanged` in `win_notifications.rs` to push incoming alerts immediately to `http://127.0.0.1:4200/api/notifications/ingest`, and remove legacy `AriaNotificationCompanion.exe` launch code from `ExecutionLayer.js`.

- [x] **Bundle portable `node.exe` for zero-dependency installation**
  - **Gap:** `start_backend_if_needed` in `src-tauri/src/lib.rs` spawns host `node` from PATH (failing if Node.js isn't installed globally and breaking MSIX child identity).
  - **Fix:** Bundle portable `node.exe` inside `C:\Program Files\Aria\runtime\` alongside `AriaWinSdk.exe` and `server/`.

---

## 3. Native SDK Completion & Desktop Speed (Priority P2)

- [x] **Replace remaining PowerShell & Python automation scripts with `AriaWinSdk.exe`**
  - **Gap:** Only `lock_screen` in `server/src/desktop/DesktopController.js` calls `winSdkClient`. `server/src/desktop/UIAutomationService.js` still spawns `ui_tree.ps1` and `browser_tabs.ps1`, and `DesktopController.js` still spawns `desktop_input.py`.
  - **Fix:** Wire `UIAutomationService.js` to `AriaWinSdk.exe`'s existing `get_ui_tree`, and port `list_tabs` / `switch_tab` / `close_tab` and `input_action` (`click`, `double_click`, `type_text`, `hotkey`, `scroll_at`) into `native/AriaWinSdk/Program.cs` to remove per-action subprocess overhead.

- [x] **Optional Admin/UIPI helper under `Ask First`**
  - **Gap:** Windows UIPI blocks standard-privilege `SendInput` on elevated windows (Task Manager, elevated terminals, installers).
  - **Fix:** Add an opt-in elevated action helper triggered only after explicit `Ask First` confirmation.

---

## 4. Pipeline Latency, Deep Sleep & Frontend Performance (Priority P3)

- [x] **Prevent `RouterLayer` 37s NIM timeout cascades**
  - **Gap:** When cloud NVIDIA NIM endpoints stall, `RouterLayer` can burn `30–37s` cycling through 10s model timeouts before falling back.
  - **Fix:** Add a fast local Ollama small-model router tier (`1B–3B`) or tighter router timeouts with hedged parallel racing on top-ranked JSON router candidates.

- [x] **Move armed triggers to Rust / `supervisor.js` for true 0%-RAM sleep**
  - **Gap:** Armed timers and condition watchers in `server/src/core/TriggerManager.js` currently keep `aria.js` + Python workers running while waiting.
  - **Fix:** Monitor `server/.aria-triggers.json` timers and `window_open` / `process_running` / `file_exists` watchers inside `src-tauri` or `supervisor.js` so `aria.js` exits completely until a trigger or hotkey fires.

- [x] **Code-split React bundle (`React.lazy`) & expand tray / release automation**
  - **Gap:** `vite build` currently emits a single `1,033.82 kB` JS bundle (`src/App.jsx` has no `React.lazy()`).
  - **Completed:** Lazy-loaded `ChatPage`, `WorkbenchPage`, `HistoryPage`, `SettingsPage`, `LogTerminal`, and `SleepClock` via `React.lazy()` + `Suspense`.
  - **Remaining:** Add **Eyes ON/OFF**, **Control ON/OFF**, and **Sleep / Wake** toggles directly in the tray menu, and add CI release + Tauri auto-updater signing.
