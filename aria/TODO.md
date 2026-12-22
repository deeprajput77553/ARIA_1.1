# Aria Pipeline & UI TODO

- [x] **Persist triggers across full supervisor restarts**
  Save active triggers to `server/.aria-triggers.json` in `TriggerManager` so even if the worker process is killed for deep sleep or restarted, pending schedules and condition watchers are restored on wake.
- [x] **Triggers UI panel**
  Add a compact list/cancel view in Workbench (`TelemetryTab`) wired to `trigger:list` and `trigger:cancel` WebSocket events so armed timers and condition watchers are visible and manageable in the UI.
- [x] **Structured JSON mode (`response_format`)**
  Pass `response_format: { type: 'json_object' }` for NVIDIA models that support it in `OutputLayer.js` (with automatic fallback if unsupported) to cut down `Invalid JSON output` retries in `RouterLayer` and `DesktopActionPlanner`.
