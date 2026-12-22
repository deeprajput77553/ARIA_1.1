// Shared backend URL resolver for Web Dev (:5173), Tauri Desktop (tauri.localhost),
// and direct Supervisor hosting (:4200).

export function isTauriRuntime() {
    if (typeof window === 'undefined') return false;
    return Boolean(
        window.__TAURI_INTERNALS__ ||
        window.__TAURI__ ||
        window.location.protocol === 'tauri:' ||
        window.location.hostname === 'tauri.localhost'
    );
}

export function getBackendHttpBase() {
    if (typeof window === 'undefined') return 'http://localhost:4200';
    if (isTauriRuntime()) return 'http://localhost:4200';
    const isViteDev = window.location.hostname === 'localhost' && window.location.port !== '4200';
    return isViteDev ? 'http://localhost:4200' : window.location.origin;
}

export function getBackendWsBase() {
    if (typeof window === 'undefined') return 'ws://localhost:4200';
    if (isTauriRuntime()) return 'ws://localhost:4200';
    const isViteDev = window.location.hostname === 'localhost' && window.location.port !== '4200';
    return isViteDev ? 'ws://localhost:4200' : `ws://${window.location.host}`;
}
