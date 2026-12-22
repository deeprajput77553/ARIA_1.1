# Aria — Architecture, Workflow & Developer Guide

This document explains how **Aria** works end-to-end, how data flows between the React UI and Node.js backend, where Ollama models are used (and how to replace them with API keys), and what bugs or cleanup items currently exist.

---

## 1. High-Level System Architecture

Aria is split into two runtime processes:

1. **Frontend (`Vite` + `React 19`, Port `5173` in dev):**
   - Renders the 3D Orb, Chat, Workbench, History, and Settings views.
   - Communicates with the backend over a persistent WebSocket (`ws://localhost:4200`) and fetches generated workspace files (`images/`, `docx/`, `.md`) over HTTP (`http://localhost:4200/workspace/...`).
2. **Backend (`Node.js`, Port `4200` — `server/aria.js`):**
   - Runs a custom HTTP + RFC 6455 WebSocket server (no Express or `ws` dependency).
   - Processes prompts sequentially through a **6-stage Pipeline** (`server/src/core/Pipeline.js`).
   - Broadcasts live pipeline events and logs to the UI via `EventBus` (`server/src/core/EventBus.js`).
   - Attempts local inference via **Ollama** (`http://127.0.0.1:11434/api/chat`) and falls back to **NVIDIA NIM** (`https://integrate.api.nvidia.com/v1/chat/completions`) when Ollama is offline.

```mermaid
flowchart LR
    UI["React Frontend (Vite :5173)"] <-->|"WebSocket JSON (ws://localhost:4200)"| WS["server/aria.js (HTTP + WS :4200)"]
    UI -->|"GET /workspace/*"| WS
    WS -->|"enqueuePrompt / drainQueue"| Pipe["6-Stage Pipeline"]
    Pipe -->|"Primary (currently offline)"| Ollama["Local Ollama (127.0.0.1:11434)"]
    Pipe -->|"Cloud Fallback + Image Gen"| Nvidia["NVIDIA NIM API (server/.env)"]
    Pipe -->|"Tools & Compilers"| LocalFS["Workspace Dir + Python (compile_doc.py)"]
    Pipe -->|"Read / Persist"| JSONDB["server/memory.json, user_data.json, execution_trace.json"]
```

---

## 2. End-to-End Message Workflow

When you send a prompt from the **Orb** or **Messages** page:

1. **Frontend sends WebSocket frame** (`src/App.jsx`, `ChatPage.jsx`, `OrbPage.jsx`):
   - Emits `{ type: "chat:message", prompt: "..." }` and adds a temporary `ai-pending` message bubble.
2. **Backend Queuing** (`server/aria.js` -> `enqueuePrompt` / `drainQueue`):
   - If another prompt is actively running, the new prompt is pushed to `messageQueue` and a `chat:queued` notice is sent back.
   - Otherwise, `drainQueue()` instantiates an `AgentContext` (`server/src/core/AgentContext.js`) with `workspaceDir`, `history`, and `userProfile`, then runs `pipeline.run(ctx)`.
3. **The 6 Pipeline Stages** (`server/src/core/Pipeline.js`):

```mermaid
flowchart TD
    S1["Stage 1: InputParser (src/layers/InputParser.js)"] --> S2["Stage 2: ContextManager (src/layers/ContextManager.js)"]
    S2 --> S3["Stage 3: RouterLayer (src/layers/RouterLayer.js)"]
    S3 --> S4["Stage 4: ExecutionLayer (src/layers/ExecutionLayer.js)"]
    S4 --> S5["Stage 5: ReflectionLayer (src/layers/ReflectionLayer.js)"]
    S5 --> S6["Stage 6: OutputLayer (src/layers/OutputLayer.js)"]
```

### Stage-by-Stage Breakdown

| Stage | File | What It Does | Events Emitted |
| :--- | :--- | :--- | :--- |
| **1. InputParser** | `server/src/layers/InputParser.js` | Checks for exact built-in commands (`exit`, `/models`, `/profile`, `/clear`, `/help`, `/status`) and prefix commands (`/run `, `/install `, `/pull `, `/workspace `, `/search `). Otherwise passes `rawInput` forward as `ctx.enrichedPrompt`. | `input:builtin`, `input:received` |
| **2. ContextManager** | `server/src/layers/ContextManager.js` | Loads `memory.json` and `user_data.json`. Selects up to 8 relevant history messages (last 4 + top matches using recency `0.6` + keyword overlap `0.4`). Scans the workspace tree (cached 10s, depth 2, up to 40 lines per text file) and builds `India Time & Season Context`. | `context:built`, `context:snapshot_cached` |
| **3. RouterLayer** | `server/src/layers/RouterLayer.js` | Calls `routerModel` for every normal prompt; the model selects the execution mode and structured tool parameters, including desktop actions, open-tab inspection, and Windows notification content. | `router:decided`, `router:low_confidence` |
| **4. ExecutionLayer** | `server/src/layers/ExecutionLayer.js` | Runs the mode-specific engine (see Section 3 below) and sets `ctx.finalOutput`. | `exec:started`, `exec:tool_called`, `exec:done`, `stream:token`, `stream:done` |
| **5. ReflectionLayer** | `server/src/layers/ReflectionLayer.js` | Writes the run summary to `server/execution_trace.json` (max 50 entries), appends user/assistant messages to `server/memory.json` (max 50 entries), and asynchronously triggers `_extractProfile()` via `routerModel` to update `server/user_data.json`. | *(updates profile -> `system:profile_updated`)* |
| **6. OutputLayer** | `server/src/layers/OutputLayer.js` | Formats terminal divider output and emits `output:ready`, which tells the React UI to finalize the `ai-pending` bubble. | `output:ready` |

---

## 3. ExecutionLayer Modes (How Work Actually Runs)

```mermaid
flowchart TD
    Route["RouterLayer Decision"] --> R["reactive: Streaming Chat"]
    Route --> N["notification: Windows Notification"]
    Route --> BT["desktop_tabs: Read-Only Tab Report"]
    Route --> G["desktop: AI-Planned GUI Actions"]
    Route --> T["terminal: Plan -> Run -> Verify -> Retry"]
    Route --> C["complex: Autonomous Coding Loop"]
    Route --> D["document: Multi-Section DOCX + Images"]
    Route --> F["feature: Direct Plugin Call"]
    Route --> S["subagent: Parallel Subtask Fan-Out"]
```

1. **`reactive` (`_handleReactive`)**:
   - Sends system header + last 5 messages + prompt to `callOllamaStream(..., MODELS.REACTIVE)`.
   - Streams tokens to the UI via `stream:token` events.
2. **`terminal` (`_handleTerminal`)**:
   - Up to 3 attempts. Asks `complexModel` to plan a command, then verifies the result and retries with error context.
   - Checks command prefix against `ALLOWED_PREFIXES`, runs `execSync`, and verifies output with `MODELS.REACTIVE`.
   - If output contains `Error:`, `Exception:`, or `Traceback`, asks `complexModel` for a file-edit tool call to self-heal and retry.
3. **`complex` (`_handleComplex`)**:
   - Runs up to 30 JSON tool-calling iterations using `complexModel` (`list_dir`, `read_file`, `create_file`, `edit_file`, `replace_lines`, `delete_file`, `grep_search`, `run_terminal`).
   - Enforces a **Plan Guard**: `plan.md` must be created before any other file.
   - Calls `_refinePlan()` (`routerModel`), `_selfCorrect()` (`complexModel`), and `_runVerification()` (`verifyModel` + `routerModel`) before returning `{"response": "..."}`.
4. **`document` (`_handleDocument`)**:
   - Uses NVIDIA NIM (`callNvidiaText`) or `complexModel` fallback to plan document title, theme (`navy`, `emerald`, `crimson`, `minimalist`), filename, and sections.
   - Generates each section iteratively (text + `image_prompt`), refines `image_prompt` via `routerModel`, writes `temp_topics.json` + `compile_doc.py` into `workspaceDir`, and runs Python (`python-docx` + parallel threads calling NVIDIA FLUX.1-schnell / SD 3.5 Large) to build `<workspaceDir>/docx/<name>.docx` (with Markdown fallback if Python fails).
5. **`feature` (`_handleFeature`)**:
   - Calls `pluginManager.execute(featureName, featureParams, ctx.workspaceDir)` for registered plugins (`websearch`, `generate_image`, `timer`, `install`, `ollama_pull`, `run_command`, `file_reader`).
6. **`desktop` (`_handleDesktop`)**:
   - Uses the desktop planner model to choose and run grounded GUI actions through the dynamic stage-based `DesktopPipeline`.
7. **`desktop_tabs` (`_handleDesktopTabs`)**:
   - Reads and reports open tabs only when selected by the router model.
8. **`notification` (`_handleWindowsNotification`)**:
   - Displays a Windows notification using the message body selected by the router model.
9. **`subagent` (`_handleSubagent`)**:
   - Uses `SubagentManager.executeParallel()` (`server/src/core/SubagentManager.js`) to run `subTasks` concurrently on `MODELS.COMPLEX`, then aggregates results with `MODELS.REACTIVE`.

---

## 4. Frontend Views & WebSocket Protocol

| UI Page / Tab | File | Purpose |
| :--- | :--- | :--- |
| **Orb** | `src/pages/OrbPage.jsx` | Three.js GLSL shader orb reacting to idle/listen/speak states, Web Speech API voice input/output, and chat bar. |
| **Messages** | `src/pages/ChatPage.jsx` | Multi-session chat (`localStorage` key `aria_chat_sessions`), expandable reasoning traces, inline image gallery, `.docx` modal viewer (`docx-preview`). |
| **Workbench** | `src/pages/WorkbenchPage.jsx` | Developer studio with 4 tabs: **AI Memory Console** (`MemoryConsoleTab.jsx`), **Plugin Workbench** (`PluginWorkbenchTab.jsx`), **Telemetry & Pipeline** (`TelemetryTab.jsx`), **Live Logs** (`LiveLogsTab.jsx`). |
| **Traces & History** | `src/pages/HistoryPage.jsx` | Three.js 3D DNA/RNA message timeline, generated asset list, and session log inspector. |
| **Settings** | `src/pages/SettingsPage.jsx` | Profile editor, workspace path switcher, Model Hub (role-to-model selectors + Ollama pull), theme/font/glow/voice settings, task notification preferences, Danger Zone memory reset. |

### Background Task Notifications

The Settings page can enable browser desktop notifications and spoken status announcements for completed or failed Aria tasks. Alerts are emitted only while the page is hidden; desktop notifications require browser permission, and speech uses the browser's built-in speech synthesis. Notification text is intentionally generic.

The **Default Windows Notification** setting controls direct Windows-notification requests: enabled uses the standard Windows toast with Aria's star logo; disabled uses the custom Aria popup. This preference is saved with the profile. Notification text may include `{my name}`, which is replaced with the saved profile name; if no name is configured, Aria reports that it cannot complete the substitution.

To announce notifications from WhatsApp or Slack, build and run the packaged Windows companion in `windows/AriaNotificationCompanion`. It requests Windows' `userNotificationListener` permission, filters the selected apps, and speaks only the app name; it does not read or store notification contents. Windows and browser notifications use `public/aria-star.png`; the companion window and taskbar use app icons generated from `public/star.svg`. By default, each selected notification produces both an Aria-branded Windows toast and a custom topmost popup using the same logo. The popup appears at the top-right so it does not cover Windows' bottom-right toast; each style can be toggled independently, and the companion includes a test button. It remembers the selected apps and display styles. Keep it running (it can be minimized); closing it stops listening. Building requires the .NET 8 SDK, Windows App SDK, and MSIX packaging tools. Select x64 in Visual Studio 2022; the project bundles the .NET and Windows App SDK runtimes so the companion does not require separate runtime installation. Windows must grant notification access before listening starts.

### Key WebSocket Messages
- **Client -> Server:** `chat:message`, `chat:stop`, `chat:sync_history`, `ping`, `settings:update_workspace`, `settings:update_profile`, `settings:clear_memory`, `settings:pull_model`, `workbench:list_files`, `workbench:run_terminal_command`, `workbench:kill_terminal_command`, `workbench:save_file`, `workbench:create_file`, `workbench:delete_file`, `workbench:execute_tool`.
- **Server -> Client:** `system:sync`, `pong`, `chat:queued`, `log`, `stream:token`, `stream:done`, `input:received`, `context:built`, `router:decided`, `exec:tool_called`, `exec:done`, `reflect:verification_done`, `output:ready`, `system:error`, `system:profile_updated`, `system:workspace_changed`, `system:memory_cleared`, `settings:installed_models`, `settings:pull_model_done`, `workbench:*`.

---

## 5. Ollama Models Used & Where to Replace Them With API Keys

| Role | Current Ollama Model | Purpose | File(s) |
| :--- | :--- | :--- | :--- |
| `ROUTER` | `llama3.2:1b` | Fast JSON routing, plan critique, review verdict, prompt refiner, profile fact extraction | `server/src/layers/OutputLayer.js`, `server/src/layers/ContextManager.js`, `server/user_data.json` |
| `REACTIVE` | `llama3:latest` | Streaming chat, terminal verification, subagent aggregation | Same as above |
| `COMPLEX` | `qwen2.5-coder:7b` | Coding agent loop, terminal planning, self-correction, parallel subagents | Same as above |
| `VERIFY` | `codellama:latest` | Code audit / verification | Same as above |
| Embeddings | `nomic-embed-text` | Vector embedding helper *(not currently wired into `ContextManager`)* | `server/src/core/Embeddings.js` |

### Notes for API-Key Migration
- `server/.env` already stores an NVIDIA NIM key (`image="nvapi-..."`) used by `GenerateImage.js`, `_handleDocument()`, and `OutputLayer.callNvidiaText()`.
- Currently, `callOllama()` / `callOllamaStream()` try `127.0.0.1:11434` first on every call, fail with connection refused (when Ollama isn't running), and fall back to `callNvidiaText()` (which ignores role specialization, ignores `jsonFormat`, and simulates streaming in 15-character chunks).
- To replace Ollama cleanly with an API provider (OpenAI / Gemini / Groq / OpenRouter / NVIDIA NIM):
  1. Refactor `OutputLayer.js` to call your API provider directly per role (`MODELS.ROUTER`, `MODELS.REACTIVE`, `MODELS.COMPLEX`, `MODELS.VERIFY`) with real SSE streaming and native JSON mode.
  2. Update `DEFAULT_PROFILE.agent_models` in `ContextManager.js` and `server/user_data.json`.
  3. Remove/update Ollama-only UI and endpoints (`OllamaPull.js`, `/models`, `settings:pull_model`, and Ollama status warnings in `SettingsPage.jsx` / `TelemetryTab.jsx`).

---

## 6. Known Bugs & Security Issues Found in Code Review

1. **Built-in slash commands (`/models`, `/profile`, `/clear`, `/help`, `/status`, `/run`) don't execute over WebSocket:**
   - `InputParser.js` sets `ctx.isBuiltinCommand = true` (with `ctx.builtinResult = null`).
   - `Pipeline.js` only short-circuits if `ctx.builtinResult !== null`, and `handleBuiltin(ctx)` in `server/aria.js` is never called by `drainQueue()`.
2. **`ReferenceError: ctx is not defined` in `ExecutionLayer.js`:**
   - `_refinePlan(prompt, planContent)` (line 490) and `_selfCorrect(toolCall, errorOutput, workspaceDir, depth)` (line 506) reference `ctx.signal`, even though `ctx` is not passed into either method.
3. **Token streaming event mismatch in `Logger.js`:**
   - `Logger.token()` emits `{ type: 'token' }`, while `App.jsx` listens for `stream:token`.
4. **Polluted `server/user_data.json`:**
   - `ReflectionLayer._extractProfile()` merges arbitrary objects returned by the small model into `known_facts`, resulting in 50+ FLUX/LLaMA metadata objects and an empty `user_name`.
5. **Security gaps:**
   - `resolveSafePath()` and `server/aria.js` file handlers check `targetPath.startsWith(safeBase)` without a trailing separator or `path.relative()` check.
   - `FileReader.js` and `RunCommand.js` operate on `process.cwd()` instead of `workspaceDir`.
   - `ALLOWED_PREFIXES` allows `powershell ` and `pwsh `, bypassing command restrictions.
   - `/proxy?url=...` in `server/aria.js` is an unrestricted fetch proxy (SSRF risk).
   - `compile_doc.py` disables TLS certificate verification (`ssl._create_unverified_context()`) and reads the API key written into `temp_topics.json`.

---

## 7. Unwanted / Non-Runtime Files to Clean Up

- **Academic report generator & assets (root):** `Aria_Project_Report_Ajinkya_Brahmane.docx`, `build_master_report.py`, `generate_aria_report.py`, `generate_diagrams.py`, `inspect_doc.py`, `report_builder/`, `diagrams/`, `Screenshots/`.
- **One-off / sample outputs:** `remove_tabs.cjs` (hardcoded to `C:\Users\AJINKYA\...`), `docx/` (sample generated `.docx` files), empty `images/` folder in repo root, `server/Workflow_AI_Data_Flow_Specification.md`.
- **Unused `package.json` dependencies:**
  - Root `package.json`: `"3"`, `"python"`, `"version"`.
  - `server/package.json`: `"cheerio"`, `"mammoth"`, `"pdf-parse"` (none are imported in `server/` or `src/`).
- **Corrupted `node_modules` entry:** `node_modules/path-exists/package.json` is corrupted (breaks `npm run lint`), fixable via clean `npm ci` / reinstall.
- **Old test data:** `server/memory.json`, `server/execution_trace.json`, and polluted `known_facts` in `server/user_data.json`.
