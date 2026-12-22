# Aria (`ARIA_1.1`) — Local Workflow AI Agent & Dashboard

Aria is a full-stack, voice-enabled local workflow AI assistant combining a **React 19 + Vite** control dashboard (`:5173`), a lightweight **Sleep/Wake Process Supervisor** (`:4200`), and a **Node.js 6-stage agent pipeline** (`:4201`) with adaptive cloud/local LLM fallback, local neural voice (`faster-whisper` + `edge-tts`), opt-in screen awareness, stage-based Windows desktop/browser automation, web/media plugins, and a Nothing OS-inspired Always-On sleep screen.

---

## Table of Contents

1. [Key Features](#key-features)
2. [High-Level Architecture](#high-level-architecture)
3. [Project Structure](#project-structure)
4. [Frontend UI Views & Components](#frontend-ui-views--components)
5. [Backend Architecture & 6-Stage Pipeline](#backend-architecture--6-stage-pipeline)
6. [10 Execution Modes](#10-execution-modes)
7. [Model Registry, Fallback & Adaptive Health Scoreboard](#model-registry-fallback--adaptive-health-scoreboard)
8. [Subsystems](#subsystems)
   - [True Sleep / Wake Supervisor](#true-sleep--wake-supervisor)
   - [Voice (Local STT & Neural TTS)](#voice-local-stt--neural-tts)
   - [Visual Perception (Screen Awareness)](#visual-perception-screen-awareness)
   - [Desktop & Browser Automation Pipeline](#desktop--browser-automation-pipeline)
   - [Plugins & Tools](#plugins--tools)
   - [Temp Media Cache & Image Proxy](#temp-media-cache--image-proxy)
9. [HTTP & WebSocket API Reference](#http--websocket-api-reference)
10. [Configuration & Persistence](#configuration--persistence)
11. [Getting Started (Windows / PowerShell)](#getting-started-windows--powershell)
12. [Safety & Current Limitations](#safety--current-limitations)
13. [Improvement Plan (Roadmap)](#improvement-plan-roadmap)
14. [Architecture Diagrams](#architecture-diagrams)

---

## Key Features

- **6-Stage Structured Agent Pipeline** (`InputParser` → `ContextManager` → `RouterLayer` → `ExecutionLayer` → `ReflectionLayer` → `OutputLayer`) with real-time EventBus telemetry, fast greeting routing, and token streaming.
- **10 Execution Modes**: `reactive`, `terminal`, `complex`, `document`, `feature`, `desktop`, `desktop_tabs`, `notification`, **`trigger`**, and `subagent`.
- **Time & Condition Triggers** (`TriggerManager.js`): one-shot delays, recurring intervals, and condition watchers (`window_open`, `process_running`, `file_exists`) persisted in `server/.aria-triggers.json` that wake Aria from sleep and dispatch Windows notifications or pipeline prompts automatically.
- **Adaptive Model Health Scoreboard & JSON Mode** (`ModelScoreManager.js` + `OutputLayer.js`): tracks per-`(provider, role, model)` health scores (`0–100`), sends `response_format: { type: 'json_object' }` with automatic per-model fallback when unsupported, applies error-weighted cooldowns, and recovers over time.
- **True Low-Power Sleep / Wake Supervisor** (`server/supervisor.js`): stops the entire `aria.js` worker process (plus Python Whisper STT, Edge TTS, Vision capture, and temp media) on sleep to free ~100% of background AI RAM/CPU, and respawns it on demand when you wake Aria from the **Sleep Clock** screen.
- **Hands-Free Local Voice**: `faster-whisper` (`small.en`, `cpu/int8`, `beam_size=1`) for speech-to-text + `edge-tts` (`en-US-AvaNeural`) for neural voice replies with VAD gating, automatic listener recovery, and timeout-triggered worker restarts.
- **3D Interactive Interfaces**:
  - **Voice Orb** (`OrbPage.jsx`): Three.js GLSL shader orb with multi-spectral twinkling starfield (`2,200` stars), Milky Way dust band (`1,100` specks), procedural nebula dust clouds (`22` layered sprites), 3 tilted solar-system orbital rings with orbiting motes, `ResizeObserver` centering, and a compact hover-expanding capsule control dock.
  - **Traces & History** (`HistoryPage.jsx`): 3D DNA/RNA spline timeline explorer with session assets and trace logs.
  - **Sleep Clock** (`SleepClock.jsx`): Nothing OS-inspired Always-On sleep screen (adapted from `deeprajput77553/clock`) with calendar, live weather, battery ring, quick toggles, customization drawer, and hover-expanding Wake capsule.
- **Dynamic Windows Desktop & Browser Control**: 4-tier dynamic app discovery (no hardcoded install paths), URL- and title-aware existing browser tab switching (`browser_tabs.ps1` with `SelectionItemPatternUrlProbe`), in-page vs browser-chrome UI Automation tree inspection (`ui_tree.ps1` reading `isSelected`/`isChecked`), full-page `extract_page_text` (`Ctrl+A → Ctrl+C`) + one-pass quiz/form solving, active-window centered scrolling + `PageDown` escalation, conversation history across desktop follow-ups (`"try again"`), and a stage-based `DesktopPipeline` with dynamic `waitFor` polling and a 5-consecutive-error hard stop.
- **Themed Animated Two-Color Icons & Voice Polish**: custom Kinetic SVG icon system (`src/components/animated-icons/`) syncing primary strokes to Dark/Light mode and secondary strokes to Settings accent swatches (live-previewed immediately), AI chat session naming & collapsed topic icons, and structured speech formatting (`src/utils/speechText.js`) with natural pauses and concise tab-report summaries.
- **Safer Screen Awareness & Desktop Input**: separate local OCR, cloud OCR, cloud vision, and capture-retention controls; temporary capture expiry/count limits; active-window/process identity checks; unique enabled UIA target grounding; and fresh local OCR verification before OCR-grounded clicks.
- **Execution Telemetry**: the pipeline view reports live stage/status/timing and execution counters; model RTT is calculated from recorded successful model calls rather than randomized estimates.
- **Upgraded WebSearch & Ephemeral Video Cache**: parallel DuckDuckGo web/video + Bing Images search, hardened `/proxy` (SSRF guard, MIME & browser-format checks, referer retry), category filter chips, safe image fallbacks, inline temp video extraction/preview (`Range` `206` seeking) with download button, and instant auto-deletion on tab switch/clear/close.

---

## High-Level Architecture

```mermaid
flowchart TB
    subgraph UI["Frontend — React 19 + Vite (:5173)"]
        ORB["OrbPage (3D Orb + Deep-Space Sky + Capsule Dock)"]
        CHAT["ChatPage (Multi-Session + DOCX + Media)"]
        WB["WorkbenchPage (Memory · Plugins · Telemetry · Logs · Vision)"]
        HIST["HistoryPage (3D DNA/RNA Explorer)"]
        SET["SettingsPage (Profile · Themes · Models)"]
        SLEEP["SleepClock Overlay (Nothing OS AOD)"]
        LOGD["LogTerminal Drawer (Filters + Warn/Err Chips)"]
    end

    subgraph SUP["Supervisor Proxy (:4200)"]
        SUPJS["server/supervisor.js (~55 MB idle)"]
    end

    subgraph WORKER["Aria Backend Worker (:4201) — Exits on Sleep"]
        ARIA["server/aria.js (HTTP + Zero-Dep WebSocket + Queue)"]
        PIPE["6-Stage Pipeline"]
        BUS["EventBus + Logger"]
        SCORE["ModelScoreManager (0–100 + Cooldowns)"]
        MEDIA["TempMediaService (OS tmp + Range 206)"]
        VOICE["STT (faster-whisper) & TTS (edge-tts)"]
        VISION["Vision (permissions + capture retention + WinOCR + VLM)"]
        DESK["DesktopPipeline + HWND/PID-bound UIA/OCR clicks"]
        PLUG["PluginManager (7 Plugins)"]
    end

    subgraph EXT["Providers & Storage"]
        NV["NVIDIA NIM Cloud API"]
        OL["Local Ollama (:11434)"]
        WS["AriaWorkspace Sandbox"]
        JSON["JSON State & .env"]
    end

    UI <-->|"HTTP + WS /proxy /api/media/* /__supervisor/*"| SUPJS
    SUPJS <-->|"Proxy + IPC sleep/wake"| ARIA
    ARIA --> PIPE
    PIPE <--> BUS
    BUS -.->|"Live events & tokens"| ARIA
    PIPE <--> SCORE
    SCORE <--> NV
    SCORE <--> OL
    ARIA <--> MEDIA
    ARIA <--> VOICE
    ARIA <--> VISION
    PIPE <--> DESK
    PIPE <--> PLUG
    PIPE <--> WS
    PIPE <--> JSON
```

---

## Project Structure

```text
aria1/
├── README.md
├── aria_data_flow.drawio          # 4-page detailed architecture diagram (draw.io / diagrams.net)
├── aria_project_flow.drawio       # Single-page clean system architecture diagram
├── TODO.md                        # Active/completed pipeline & UI checklist
├── package.json                   # Scripts: dev, build, server (supervisor), server:direct, start
├── index.html                     # Google Fonts (Plus Jakarta Sans, JetBrains Mono, Outfit, Space Grotesk, Share Tech Mono)
├── vite.config.js
├── public/                        # aria_logo.svg, cropped star.svg
├── src/
│   ├── App.jsx                    # Root state, WS client, supervisor sleep/wake, idle timer, floating sleep capsule
│   ├── index.css                  # Design system, dark/light themes, segmented tabs, opaque dropdowns, capsule docks
│   ├── hooks/
│   │   └── useWhisperSTT.js       # Mic recording, VAD gating, StrictMode-safe session locking, Whisper WS bridge
│   ├── pages/
│   │   ├── OrbPage.jsx            # 3D Three.js Orb, deep-space starfield/nebula/orbits, ResizeObserver, voice loop
│   │   ├── ChatPage.jsx           # Multi-session chat, streaming trace, inline DOCX preview, policy tags
│   │   ├── WorkbenchPage.jsx      # Segmented tab studio (Memory, Plugins, Telemetry, Logs, Vision)
│   │   ├── HistoryPage.jsx        # 3D DNA/RNA spline timeline explorer
│   │   └── SettingsPage.jsx       # Profile, workspace, appearance, voice, agent model roles, Ollama pull
│   ├── components/
│   │   ├── animated-icons/        # 100+ two-color Kinetic SVG icons + lucide.tsx compatibility map
│   │   ├── Navbar.jsx             # Collapsible sidebar (260px ↔ 72px) + Eyes/Control/Permission toggles
│       ├── SleepClock.jsx/.css    # Nothing OS sleep screen + hover-expanding Wake Aria capsule
│       ├── InteractiveGrid.jsx    # Interactive dot-matrix background grid for SleepClock
│       ├── PluginWorkbenchTab.jsx # Opaque plugin selector, WebSearch filters, safe images, temp video player
│       ├── TelemetryTab.jsx       # PipelineVisualizer + WebSocket/provider status + Model Health Scoreboard
│       ├── PipelineVisualizer.jsx # 6-stage live pipeline cards (01–06 chips, active pulse, status glow)
│       ├── MemoryConsoleTab.jsx   # Edit known_facts, user profile properties, agent_models
│       ├── LiveLogsTab.jsx        # Full-height live log viewer
│       ├── LogTerminal.jsx        # Collapsible bottom drawer with warn/err chips & level filters
│       ├── LogIcon.jsx            # Shared Lucide level icons & metadata
│   └── utils/
│       ├── modelCatalog.js
│       ├── modelTelemetry.js
│       ├── speechText.js          # Natural speech pause formatting & tab report summarization
│       ├── speechText.test.js
│       ├── taskNotifications.js
│       └── taskNotifications.test.js
└── server/
    ├── supervisor.js              # Lightweight port-4200 HTTP/WS proxy & sleep/wake process manager
    ├── aria.js                    # Worker server (internal :4201): WS protocol, queue, HTTP routes, media/proxy
    ├── .env                       # NVIDIA_API_KEY / optional config (git-ignored)
    ├── .aria-model-scores.json    # Persisted model health scores & cooldowns
    ├── .aria-triggers.json        # Persisted active time & condition triggers
    ├── memory.json                # Last 50 conversation messages
    ├── user_data.json             # User profile, known_facts, agent_models, preferences, workspace_dir
    ├── execution_trace.json       # Last 50 pipeline execution traces
    └── src/
        ├── core/
        │   ├── AgentContext.js
        │   ├── Embeddings.js
        │   ├── EventBus.js
        │   ├── Pipeline.js
        │   ├── SubagentManager.js
        │   └── TriggerManager.js  # Time delays, intervals & window/process/file condition wakeups
        ├── layers/
        │   ├── InputParser.js
        │   ├── ContextManager.js
        │   ├── RouterLayer.js
        │   ├── ExecutionLayer.js
        │   ├── ReflectionLayer.js
        │   ├── OutputLayer.js
        │   └── ModelScoreManager.js
        ├── media/
        │   └── TempMediaService.js
        ├── plugins/
        │   ├── PluginManager.js
        │   ├── WebSearch.js
        │   ├── GenerateImage.js
        │   ├── FileReader.js
        │   ├── RunCommand.js
        │   ├── Installer.js
        │   ├── OllamaPull.js
        │   └── Timer.js
        ├── desktop/
        │   ├── DesktopPipeline.js
        │   ├── DesktopActionPlanner.js
        │   ├── DesktopController.js
        │   ├── DesktopTargetResolver.js
        │   ├── TabReport.js
        │   ├── UIAutomationService.js
        │   ├── index.js
        │   └── scripts/
        │       ├── browser_tabs.ps1
        │       ├── desktop_input.py
        │       └── ui_tree.ps1
        ├── vision/
        │   ├── VisualContextManager.js
        │   ├── VisionService.js
        │   ├── VisionCache.js
        │   ├── VisionPermissions.js
        │   ├── ScreenCapture.js
        │   ├── VisionCoordinates.js
        │   ├── OCRService.js
        │   ├── WindowMonitor.js
        │   ├── index.js
        │   └── scripts/
        │       ├── capture_screen.py
        │       └── ocr_win.ps1
        ├── voice/
        │   ├── STTService.js
        │   ├── TTSService.js
        │   ├── index.js
        │   └── scripts/
        │       ├── whisper_worker.py
        │       └── tts_worker.py
        └── utils/
            ├── Logger.js
            └── NotificationMessage.js
    └── test/                       # 44 node:test specs across server/test/*.test.js & src/utils/*.test.js
        ├── desktop-pipeline.test.js
        ├── model-catalog.test.js
        ├── notification-message.test.js
        ├── router-notification.test.js
        ├── safety.test.js
        └── trigger-manager.test.js
└── windows/
    └── AriaNotificationCompanion/  # .NET 8 Windows toast & popup notification helper
```

---

## Frontend UI Views & Components

- **Orb (`OrbPage.jsx`)**: Full-viewport Three.js WebGL scene with GLSL shader orb, layered particle dust, atmospheric nebula shell, deep-space twinkling starfield (`2,200` stars with spectral colors & hero spikes), tilted galactic dust band (`1,100` specks), `22` procedural nebula cloud sprites, and `3` tilted solar-system orbital rings with glowing orbiting motes. `ResizeObserver` keeps the canvas centered smoothly as the sidebar expands/collapses. The bottom `.orb-controls-floating-panel` collapses inactive buttons into `34×34px` icon circles that expand into labeled capsules on hover while keeping the active voice state expanded.
- **Messages (`ChatPage.jsx`)**: Multi-session conversation UI persisted to `localStorage` and synced to the backend on connect/switch, with AI-generated session titles/icons (`chat:name_session`), compact topic icons in the collapsed sidebar rail, inline DOCX preview (`docx-preview`), execution mode tags (`#ask` / `#direct`), Orb Audio toggle, voice input, and collapsible per-message trace logs.
- **Workbench (`WorkbenchPage.jsx`)**: Unified segmented glass tab bar with 5 panels:
  1. **AI Memory Console** — inspect/edit `known_facts`, user profile keys, and `agent_models`.
  2. **Plugin Workbench** — opaque dropdown with plugin short descriptions, JSON schema viewer, dynamic parameter form, WebSearch filter chips (`All` / `Web` / `Images` / `Videos`), safe image cards with zoom/download & fallback UI, and inline temp video preview/download/auto-cleanup.
  3. **Telemetry & Pipeline** — 6-stage `PipelineVisualizer`, WebSocket/provider cards, live **Model Health Scoreboard** (`Clean Retired` & `Reset Scores`), and **Scheduled Triggers & Condition Watchers** panel (`Refresh` & `Cancel`).
  4. **Live Logs** — dedicated full-pane log stream.
  5. **Screen Awareness** — opt-in vision controls, active window info, OCR search, UIA element tree inspection, and desktop control toggles.
- **Traces & History (`HistoryPage.jsx`)**: 3D DNA/RNA double-helix spline timeline explorer mapping historical sessions, generated files, and trace logs.
- **Settings (`SettingsPage.jsx`)**: Profile & OS details, workspace path, theme (`dark`/`light`), visual dual-tone Brand Accent Swatch grid with live preview across UI & animated icons, glow intensity, density, font family, voice rate/pitch, Windows notification defaults, role-to-model mappings, and Ollama model pulling.
- **Global Shell (`App.jsx`, `Navbar.jsx`, `LogTerminal.jsx`, `SleepClock.jsx`)**:
  - Collapsible left sidebar (`260px` ↔ `72px`) with `Screen Eyes`, `Control`, and `Ask First / Run Direct` toggles plus live connection badge.
  - Single floating top-right **Sleep Mode** button (`32×32px` circle expanding on hover to `Sleep Mode · AOD`).
  - Matching top-right **Wake Aria** button on `SleepClock` (`32×32px` circle expanding on hover to `Wake Aria · ESC`).
  - Bottom **Developer Logs** drawer with collapsed warn/error count chips and an expanded filter strip (`All`, `Stage`, `Success`, `Warn`, `Error`).

---

## Backend Architecture & 6-Stage Pipeline

Every queued prompt from `server/aria.js` creates an `AgentContext` and executes sequentially through `server/src/core/Pipeline.js`:

| Stage | Module | Responsibilities |
| :--- | :--- | :--- |
| **1** | `InputParser.js` | Parses built-in commands (`/models`, `/profile`, `/clear`, `/run`, `/install`, `/pull`, `/workspace`, `/status`, `/help`, `exit`) or normalizes the user prompt. |
| **2** | `ContextManager.js` | Loads `memory.json` & `user_data.json`, builds enriched context with relevant history and a cached workspace snapshot. |
| **3** | `RouterLayer.js` | Uses LLM JSON classification (`MODELS.ROUTER`) for every normal prompt; the model selects the execution mode and structured tool parameters, including desktop actions, tab inspection, and notification content. |
| **4** | `ExecutionLayer.js` | Dispatches to one of the 9 execution modes, manages workspace file tools, terminal allowlist, plugin calls, desktop pipeline, and self-correction loops. |
| **5** | `ReflectionLayer.js` | Logs execution trace (`execution_trace.json`), appends chat history (`memory.json`), and performs async profile fact extraction into `user_data.json`. |
| **6** | `OutputLayer.js` | Prints CLI summary, emits `output:ready` over EventBus to finalize the UI message, and hosts the unified model fallback executor. |

---

## 10 Execution Modes

1. **`reactive`** (`_handleReactive`) — Streams conversational answers token-by-token (`stream:token`) using `MODELS.REACTIVE`.
2. **`terminal`** (`_handleTerminal`) — Plan → allowlist check → execute (`cmd.exe`) → verify → retry loop (up to 3 attempts) with self-healing hints on errors.
3. **`complex`** (`_handleComplex`) — Multi-step autonomous coding loop using `MODELS.COMPLEX`, plan-first guard (`plan.md`), `_refinePlan()`, workspace file tools (`list_dir`, `read_file`, `create_file`, `edit_file`, `replace_lines`, `delete_file`, `grep_search`, `run_terminal`), `_selfCorrect()`, and verification via `MODELS.VERIFY`.
4. **`document`** (`_handleDocument`) — Plans structured report sections, optionally generates diagrams via `generate_image`, writes `temp_topics.json` + `compile_doc.py`, compiles `.docx` via `python-docx` (with `.md` fallback).
5. **`feature`** (`_handleFeature`) — Executes registered backend plugins via `PluginManager.execute()`.
6. **`desktop`** (`_handleDesktop`) — Runs the dynamic stage-based `DesktopPipeline` with URL-aware tab switching, full-page extraction (`extract_page_text`), UIA inspection, confirmation gate for high-risk actions, and adaptive recovery.
7. **`desktop_tabs`** (`_handleDesktopTabs`) — Reads and reports open browser tabs (`TabReport.js`) when selected by the router model.
8. **`notification`** (`_handleWindowsNotification`) — Dispatches immediate Windows toast/popup alerts via `AriaNotificationCompanion.exe`, or schedules delayed notifications (`delay_seconds > 0`) via `TriggerManager`.
9. **`trigger`** (`_handleTrigger`) — Schedules time delays, recurring intervals, or condition watchers (`window_open`, `process_running`, `file_exists`) in `TriggerManager` that wake Aria from sleep and run notifications or pipeline prompts automatically.
10. **`subagent`** (`_handleSubagent`) — Fans out multi-part `subTasks` in parallel via `SubagentManager.executeParallel()` with user profile context and live open window/tab inspection when requested, then aggregates into one response.

---

## Model Registry, Fallback & Adaptive Health Scoreboard

### Default Models (`server/src/layers/OutputLayer.js`)

| Role | Default Primary | Seed Fallback Pool (Cloud — NVIDIA NIM) |
| :--- | :--- | :--- |
| **`ROUTER`** | `poolside/laguna-xs-2.1` | `poolside/laguna-xs-2.1` → `qwen/qwen4-35b-a3b` → `nvidia/nemotron-3.5-lightning-30b-a3b` → `thinkingmachines/inkling-2-mini` |
| **`DESKTOP`** | `poolside/laguna-xs-2.1` | `poolside/laguna-xs-2.1` → `thinkingmachines/inkling-2-mini` → `qwen/qwen4-35b-a3b` → `nvidia/nemotron-3.5-lightning-30b-a3b` |
| **`REACTIVE`** | `nvidia/nemotron-3.5-lightning-30b-a3b` | `nvidia/nemotron-3.5-lightning-30b-a3b` → `poolside/laguna-xs-2.1` → `qwen/qwen4-35b-a3b` → `thinkingmachines/inkling-2-mini` |
| **`COMPLEX`** | `qwen/qwen4-35b-a3b` | `qwen/qwen4-35b-a3b` → `poolside/laguna-xs-2.1` → `nvidia/nemotron-3.5-lightning-30b-a3b` → `thinkingmachines/inkling-2-mini` |
| **`VERIFY`** | `qwen/qwen4-35b-a3b` | `qwen/qwen4-35b-a3b` → `poolside/laguna-xs-2.1` → `nvidia/nemotron-3.5-lightning-30b-a3b` → `thinkingmachines/inkling-2-mini` |
| **`VISION_FALLBACK`** | `poolside/laguna-xs-2.1` | `poolside/laguna-xs-2.1` → `qwen/qwen4-35b-a3b` → `nvidia/nemotron-3.5-lightning-30b-a3b` → `thinkingmachines/inkling-2-mini` |
| **`VISION`** | `nvidia/nemotron-3.5-super-vl-120b-a12b` | Multi-VLM fallback + 90s safety-screening circuit breaker in `VisionService.js` |
| **`EMBED`** | `nvidia/nemotron-3.5-embed-1b` | Embeddings helper |

The authenticated NVIDIA `GET /v1/models` catalog is fetched at startup, cached for 10 minutes, and can be manually refreshed from Settings. The catalog displays all IDs returned by the API, while embedding, safety, and other non-chat endpoints are excluded from chat fallback. When the API is unavailable, Settings clearly labels a stale cache or bundled offline catalog. Runtime candidates are ranked by the per-role health score and cooldown, with at most four NVIDIA models attempted per request; locally installed Ollama models remain cross-provider fallbacks. `ROUTER` calls run with `temperature: 0`, `max_tokens: 1024`, `response_format: { type: 'json_object' }` (auto-falling back per unsupported model), and an `8s` timeout; pure greetings fast-path without waiting on an LLM call.

### Adaptive Scoring Rules (`server/src/layers/ModelScoreManager.js`)

Scores are tracked per **`provider::role::model`**, bounded to **`0–100`**, persisted to `server/.aria-model-scores.json` (7-day stale TTL), and broadcast live to **Workbench → Telemetry & Pipeline** via `model:scores` (showing `Score`, **`Win %`**, `W / F / JSON`, `Avg RTT`, `Status`, **Clean Retired**, and **Reset Scores**).

| Outcome | Score Change | Cooldown |
| :--- | :--- | :--- |
| **Success** | `+5` (`+2` speed bonus if `< 3s`, cap `100`) | Clears cooldown & resets consecutive failures |
| **User abort / network down / safety screening (`CONTENT_FILTERED` or screening `503`)** | `0` (ignored) | None |
| **Invalid JSON (when `validateJson: true`)** | `-8` | `60s` after 2 consecutive |
| **Request timeout** | `-10` | Exponential `45s → 90s → 180s → 360s` (cap `10 min`) |
| **Unknown / empty error** | `-10` | `60s` after 2 consecutive |
| **`HTTP 429` rate limit** | `-12` | `90s × consecutive` (cap `10 min`) |
| **`HTTP 5xx` / server error** | `-12` | Exponential `1 → 2 → 4 → 8 → 10 min` |
| **`HTTP 400 / 401 / 403 / 422`** | `-22` | `10 min` |
| **`HTTP 404 / 410` / `DEGRADED function`** | `-35` | `30 min` |

- **Base tier offsets (`syncRolePools`):** `88 / 84 / 80 / 76 / 74` always track each candidate's **original unranked pool `tierIndex`** (never post-ranking loop index).
- **Win-rate blending:** once a model has `>= 4` total calls (lifetime or recent 20-call sliding window), effective score blends `65%` health score + `35%` win rate so flaky models never stay falsely pinned at `100`.
- **Retired tracking:** entries removed from active pools are marked `inPool: false` (`status: 'retired'`) and can be pruned via **Clean Retired** (`telemetry:prune_retired`).
- **Latency tie-breaker:** subtracts up to `6` ranking points based on EMA latency (`avgLatencyMs / 3500`).
- **Auto-recovery:** after cooldown expires, effective score nudges `+4` every `5 min` back toward its base score.
- **Last-resort safety:** cooling-down candidates sink to the end (allowing healthy fallback providers like Ollama to leapfrog broken cloud models) but are **never dropped**.

---

## Subsystems

### True Sleep / Wake Supervisor
- **`server/supervisor.js`** owns public port **`4200`** (~55 MB RAM, ~0% CPU when idle) and spawns `server/aria.js` on internal port **`4201`** (`ARIA_SUPERVISED=1`).
- **On Sleep** (manual moon button, UI 5-min idle timeout via `localStorage` `aria_sleep_timeout_ms`, or worker 10-min `ARIA_IDLE_SLEEP_MS`):
  1. Broadcasts `system:sleep_state` (`processStopped: true`).
  2. Flushes model scores, stops STT/TTS Python workers & Vision capture, clears temp media cache.
  3. Worker calls `process.exit(0)` — releasing **100%** of AI/Python/Vision memory.
  4. UI rests on the Nothing OS `SleepClock` overlay displaying `ARIA SLEEPING · SERVER STOPPED (0% LOAD)`.
- **On Wake** (click **Wake Aria** or press `Escape`):
  1. `App.jsx` sends `POST /__supervisor/wake`.
  2. Supervisor respawns `node server/aria.js`, polls `http://127.0.0.1:4201/__internal/health`, and returns `200`.
  3. UI reconnects WebSocket and resyncs history, scores, and plugins automatically.
- Even if you refresh the browser while asleep, `GET /__supervisor/status` keeps you peacefully on `SleepClock` instead of flashing offline errors.

### Voice (Local STT & Neural TTS)
- **STT (`STTService.js` + `whisper_worker.py`)**: `faster-whisper` (`small.en`, `cpu/int8`, `beam_size=1`, `best_of=1`), `ffmpeg` `timeout=20s`, automatic worker restart after 2 consecutive timeouts. Client hook (`useWhisperSTT.js`) uses RMS VAD (`0.025`, 2 consecutive frames), StrictMode-safe session IDs, and 35s timeout guards.
- **TTS (`TTSService.js` + `tts_worker.py`)**: Microsoft `edge-tts` neural voice (`en-US-AvaNeural`), synthesized server-side and played in-browser with clean `shutdown()` on sleep.

### Visual Perception (Screen Awareness)
- Strictly **opt-in** (resets to `OFF` on restart).
- The Screen Awareness panel separates local OCR, cloud OCR, cloud vision, capture mode, and **Keep captures in workspace**. Turning Screen Awareness off and back on preserves the selected options for the current worker session instead of silently turning cloud processing back on.
- By default, capture images go to the OS temp directory and are pruned after 24 hours and by the configured capture-count limit. When workspace retention is selected, captures are stored under `.aria_vision_captures/` and remain subject to the same count limit. The preview endpoint serves only named capture PNGs from known capture directories; cleanup targets only files matching Aria's capture naming pattern.
- Modules: `WindowMonitor.js` (`1.5s` cache to avoid redundant PowerShell + `Add-Type` compiles), `ScreenCapture.js` (`capture_screen.py` with multi-monitor `monitorIndex`, optional `activeWindowBounds`, and 16×16 grayscale perceptual signature), `OCRService.js` (`ocr_win.ps1` Windows OCR with `AbortSignal` support + `175 KB` NVIDIA OCR fallback cap), `VisionService.js` (90s safety-screening outage circuit breaker + health-scored `VISION_FALLBACK` via `executeModelWithFallback`), `VisionCache.js` (exact SHA-256 + `findSimilar()` perceptual diff so clock ticks don't bust cache), `VisionPermissions.js` (blocks sensitive/password apps), coordinated by `VisualContextManager.js`.
- **Smart vision gating (`server/aria.js`)**: `classifyVisionModeForPrompt()` skips capture on greetings/short acknowledgments/pure tab & app commands (`none`), runs fast local OCR + window metadata on general prompts (`ocr_only`), and only invokes cloud VLMs when the user explicitly asks about screen/UI/errors/clicks (`full`). `AgentContext` is created *before* vision so `chat:stop` cancels captures and VLM calls immediately, guarded by a single-flight `drainingQueue` + `currentRunId` lock.
- **UI indicator:** `ScreenAwarenessTab.jsx` shows an amber circuit-breaker banner when NVIDIA's VLM safety screening is temporarily unavailable.

### Desktop & Browser Automation Pipeline
- **`DesktopPipeline.js`**: stored dynamic stage queue (`Execute` → `waitFor` → `Verify` → `Adaptive Fallback`) with NO fixed 8-turn cap. Pins **`targetContext`** (`browser`, `tab`, `windowTitle`, `app`) across stages and automatically refocuses + re-grounds coordinates if focus drifts before clicking/typing/hotkeys. Supports `waitFor` conditions (`window_title`, `window_exists`, `tab_exists`, `page_ready`, `element_visible` scoped to `scope === 'page'` with word-boundary matching, `url_change`), resets error count on stage skip, and hard-stops after **5 consecutive errors** (or user abort / high-risk confirmation pause).
- **`DesktopActionPlanner.js`**: gathers fresh window/tab/UIA observations, plans using dedicated `role: 'DESKTOP'`, prioritizes strategies (`reuse_tab` → `direct_search_url` → `web_search_fallback` → `keyboard_shortcut` → `ui_element`), preserves private/incognito sessions, forbids global `media_play_pause` / `space` for starting a specific song, and drops ungrounded or ambiguous click targets.
- **`browser_tabs.ps1`**: enumerates and switches tabs across Brave, Chrome, Edge, Firefox, Opera, and Vivaldi via UIA `SelectionItemPattern`, detects private/incognito windows, and supports `ARIA_TAB_BACKGROUND=1`.
- **`ui_tree.ps1`**: splits browser chrome (`scope: "chrome"`, including `pageUrl`) from interactive in-page elements (`scope: "page"`, prioritizing inputs/checkboxes/links/buttons).
- **`desktop_input.py`**: 4-tier dynamic Windows app resolution (`SAFE_APPS` → Start Menu `.lnk` → `winreg` `App Paths` → `Get-StartApps` UWP via `explorer.exe shell:AppsFolder\<AppID>`), validated `http`/`https` `open_url`, `background: true` (`SW_SHOWMINNOACTIVE`), `window_action`, `switch_tab`, `close_tab`, **`lock_screen`** via official Win32 `user32.LockWorkStation()` (also auto-routing `hotkey(["win","l"])`, since Windows blocks synthetic `Win+L` `SendInput`), media keys, and self-typing protection against Aria's own dashboard window.
- **`DesktopController.js` + `DesktopTargetResolver.js`**: refresh the foreground window/UIA tree immediately before clicks and bind targets to the observed HWND/PID. Clicks require one unique, enabled UIA element or a unique fresh local OCR match; OCR fallback requires Screen Awareness and local OCR permission and never sends the verification image to cloud OCR. The input process checks the foreground HWND/PID immediately before mouse input. Multiple clicks in one observation, ambiguous matches, stale-window clicks, and clicks after context-changing actions are rejected; waits before a click complete before the fresh observation.
- **`DesktopController.js`**: marks destructive/lock actions (`lock_screen`, `win+l`, `alt+f4`, `close_window`, `close_tab`, `window_action(mode='close')`) as `highRisk` requiring explicit approval when `Ask First` is active (or confirmation prompt in pipeline).

### Plugins & Tools

| Plugin | Purpose | Notes |
| :--- | :--- | :--- |
| **`websearch`** | Parallel DuckDuckGo HTML web links + Bing Images + DDG VQD videos | HTML entity decoding, block-paired snippets, returns `success: false` on empty results |
| **`generate_image`** | Image generation via NVIDIA NIM | Uses `flux-3-image-klein` → `flux.2-klein-4b` fallback with `NVIDIA_API_KEY` |
| **`file_reader`** | Reads workspace files safely | Sandboxed to `WORKSPACE_DIR` |
| **`run_command`** | Executes approved shell commands | Command allowlist enforcement |
| **`install`** | Installs packages (`npm`, etc.) | Workspace-scoped |
| **`timer`** | Countdown / scheduled reminder plugin | Runs inside worker |
| **`ollama_pull`** | Pulls local Ollama models | Updates installed model list over WS |

### Temp Media Cache & Image Proxy
- **`/proxy?url=...`** (`server/aria.js`): validates `http`/`https`, blocks private/loopback SSRF hosts, retries with origin `Referer` on `401`/`403`, rejects non-image MIME types with `502`, returns `415` for formats browsers cannot preview (`tiff`, `heic`, `heif`, `jxl`), and supports `&download=1`.
- **`TempMediaService.js`**: stores extracted/cached videos under `os.tmpdir()/aria-media-cache/<sessionId>/` (`180 MB` cap, `15 min` safety TTL).
  - Supports **direct `.mp4`/`.webm`/`.mov`/`.mkv`/`.m4v`/`.ogv`**, **HLS `.m3u8` via `ffmpeg`**, and **YouTube/web video pages via `yt-dlp`** when installed (`pip install yt-dlp`).
  - Streams with full HTTP **`Range` (`206 Partial Content`)** seeking and `?download=1` attachment headers.
  - Cleans up immediately on tab switch (React unmount), plugin change, console clear, fresh search, page close (`navigator.sendBeacon`), WS disconnect, and sleep.

---

## HTTP & WebSocket API Reference

### Supervisor Endpoints (`http://localhost:4200`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/__supervisor/status` | `{ supervised, state, sleeping, workerRunning, workerPid, lastSleepReason, supervisorUptimeSec }` |
| `POST` | `/__supervisor/wake` | Spawns `server/aria.js`, waits for `/__internal/health`, returns status |
| `POST` | `/__supervisor/sleep` | Gracefully stops `server/aria.js` (IPC + HTTP + kill fallback) |

### Worker HTTP Endpoints (proxied via `:4200`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/workspace/<path>` | Serves sandboxed workspace files (auto-downloads `.docx`/`.pdf`/`.md`/`.txt`) |
| `GET` | `/vision-temp/<file>` | Serves named capture PNGs from known temporary or workspace-retained directories (`Cache-Control: no-store`) |
| `GET` | `/proxy?url=...&download=0|1` | Hardened image proxy with SSRF & MIME validation |
| `GET` | `/api/media/capabilities` | `{ ytDlpAvailable, ffmpegAvailable }` |
| `POST` | `/api/media/extract` | `{ url, sessionId, title }` → extracts video to OS temp cache |
| `GET` | `/api/media/temp/:sessionId/:id` | Streams temp video (`Range 206`) or downloads (`?download=1`) |
| `DELETE` | `/api/media/temp/:sessionId/:id` | Deletes a single temp video |
| `POST` | `/api/media/cleanup` | `{ sessionId }` or `{ id }` — wipes temp files (supports `sendBeacon`) |
| `GET` | `/__internal/health` | Loopback-only worker health check used by supervisor |
| `POST` | `/__internal/shutdown` | Loopback-only graceful sleep shutdown trigger |

### Key WebSocket Events (`ws://localhost:4200`)

- **Client → Server:** `chat:message`, `chat:stop`, `chat:sync_history`, `chat:name_session`, `ping`, `system:sleep`, `system:wake`, `system:sleep_status`, `trigger:list`, `trigger:create`, `trigger:cancel`, `telemetry:get_scores`, `telemetry:reset_scores`, `telemetry:prune_retired`, `media:register_session`, `media:cleanup_temp`, `vision:*`, `desktop:*`, `stt:*`, `tts:*`, `workbench:*`, `settings:*`.
- **Server → Client:** `system:sync`, `system:sleep_state`, `model:scores`, `trigger:list`, `trigger:created`, `trigger:updated`, `trigger:cancelled`, `trigger:fired`, `chat:session_named`, `stream:token`, `input:received`, `context:built`, `router:decided`, `exec:tool_called`, `exec:done`, `reflect:verification_done`, `output:ready`, `log`, `chat:queued`, `vision:*`, `desktop:*`, `stt:*`, `tts:*`, `workbench:*`.

---

## Configuration & Persistence

| File | Purpose |
| :--- | :--- |
| `server/.env` | Cloud API credentials (`NVIDIA_API_KEY`; optional `NVIDIA_CHAT_MODEL`, `WHISPER_MODEL`, `ARIA_IDLE_SLEEP_MS`, `ARIA_PUBLIC_PORT`, `ARIA_WORKER_PORT`) |
| `server/memory.json` | Last 50 chat turns |
| `server/user_data.json` | Profile, `known_facts`, `agent_models`, UI `preferences`, `workspace_dir` |
| `server/execution_trace.json` | Last 50 pipeline run trace records |
| `server/.aria-model-scores.json` | Persisted per-`(provider, role, model)` scores, counts, latency & cooldowns |
| `localStorage` | `aria_chat_sessions`, `aria_active_session_id`, `aria_nav_collapsed`, `aria_sleep_timeout_ms` |

---

## Getting Started (Windows / PowerShell)

> **Note:** On Windows PowerShell where `npm.ps1` is blocked by execution policy, use **`npm.cmd`**.

```powershell
# 1. Install frontend dependencies
npm.cmd install

# 2. Configure API key in server/.env
#    NVIDIA_API_KEY=nvapi-...

# 3. Start Aria Supervisor + Worker (:4200 -> internal :4201)
npm.cmd run server

# 4. In a second terminal, start the React + Vite UI (:5173)
npm.cmd run dev

# Optional: run aria.js directly without the supervisor
npm.cmd run server:direct

# Optional: build production bundle
npm.cmd run build

# Run the full unit test suite (44 tests across server & UI helpers)
node --test server/test/*.test.js src/utils/*.test.js
```

**Optional media dependency:** `ffmpeg` enables `.m3u8` HLS extraction and Whisper audio decoding. Install `yt-dlp` if you want in-app temp video extraction/download from YouTube or web video pages:

```powershell
pip install yt-dlp
```

---

## Safety & Current Limitations

- **Human verification handoff:** Aria does **not** solve, click through, or bypass CAPTCHAs, `"I'm not a robot"` gates, or upstream content safety filters — it pauses and hands control to the user.
- **Opt-in permissions:** Screen Awareness and Desktop Control both reset to `OFF` whenever the backend restarts/wakes. Destructive window/tab actions pause for confirmation in `Ask First` mode.
- **Desktop click guardrails:** Click automation fails closed when the active HWND/PID cannot be matched, the target is disabled/ambiguous/stale, or fresh local OCR is not permitted. OCR fallback is Windows-local only; cloud OCR is not used to authorize a click.
- **Capture retention:** The default temporary capture directory is outside the workspace and old captures are automatically pruned. Workspace retention is optional and stores images under `.aria_vision_captures/`; these are sensitive screen contents, so enable it only when you want those files kept there.
- **External API note:** NVIDIA's hosted FLUX endpoints (`flux-3-image-klein`, `flux.2-klein-4b`) may temporarily return `CONTENT_FILTERED` during upstream content safety screening outages. Legacy `flux.1-*` endpoints are EOL (`410 Gone`).
- **Supervisor note:** While sleeping, `aria.js`, Whisper STT, Edge TTS, and Vision are completely exited (`0%` worker load). Only the lightweight `server/supervisor.js` proxy stays listening on `:4200` so the browser can wake the worker back up.

---

## Improvement Plan (Roadmap)

1. **Supervisor-Managed Trigger Scheduling:** Move `TriggerManager` countdowns and condition polling from `aria.js` into `server/supervisor.js` so armed schedules allow the AI/Python worker to exit completely during sleep and respawn only when a trigger fires.
2. **Optional CDP / Playwright Browser Automation Lane:** Pair UI Automation (`browser_tabs.ps1` / `ui_tree.ps1`) with an optional DevTools Protocol / Playwright attach lane for browsers launched with remote debugging — enabling instant multi-tab URL reads, DOM state checks, and background clicks without foreground cursor hijacking.
3. **Expanded Deterministic Fast-Path & Non-Blocking Read-Only Lane:** Extend the Router greeting fast-path to common read-only requests (tabs list, trigger status, active model scoreboard, profile facts) so quick voice/chat queries return immediately instead of waiting behind long `DESKTOP` or `COMPLEX` runs.
4. **Persistent Windows Accessibility Daemon:** Replace per-observation `powershell.exe` + `.NET Add-Type` spawns (`ui_tree.ps1`, `browser_tabs.ps1`, `WindowMonitor.js`) with a single long-lived UIA helper process over `stdin`/`stdout` (matching `whisper_worker.py` and `tts_worker.py`) to eliminate PowerShell startup latency in every desktop stage.
5. **Frontend Code-Splitting & State Extraction:** Lazy-load heavy views and libraries (`OrbPage.jsx`, `HistoryPage.jsx`, `WorkbenchPage.jsx`, `docx-preview`) with `React.lazy()` and extract WebSocket / sleep / settings state out of `src/App.jsx` into dedicated hooks/contexts to shrink the initial bundle and improve UI responsiveness.

---

## Architecture Diagrams

Open [aria_project_flow.drawio](./aria_project_flow.drawio) for a crisp single-page system overview, or [aria_data_flow.drawio](./aria_data_flow.drawio) in [draw.io / diagrams.net](https://app.diagrams.net/) or the VS Code Draw.io extension. `aria_data_flow.drawio` contains **4 detailed pages**:

1. **System & Supervisor Architecture** — UI views, Supervisor/Worker sleep-wake proxy, 6-stage pipeline, EventBus, AI providers, Voice/Vision/Desktop, Triggers, Plugins, Temp Media Cache, Workspace & JSON storage.
2. **Router & 10 Execution Modes** — Greeting fast-path + LLM router feeding `reactive`, `terminal`, `complex`, `document`, `feature`, `desktop`, `desktop_tabs`, `notification`, `trigger`, and `subagent`.
3. **Model Scoring, Sleep-Wake & Media Cache** — adaptive health score & cooldown state machine, supervisor sleep/wake process lifecycle, and WebSearch `/proxy` + temp video extraction/cleanup flow.
4. **Desktop Pipeline & Browser Automation** — observation (`browser_tabs.ps1` + `ui_tree.ps1`), HWND/PID-bound target grounding, unique fresh local OCR fallback, one-click-per-observation guardrails, dynamic `DesktopPipeline` with `waitFor` & 5-error stop, high-risk gate, capture retention, and 4-tier dynamic Windows app resolution.
