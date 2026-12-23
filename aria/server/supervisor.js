// server/supervisor.js — Ultra-lightweight Sleep/Wake Process Supervisor for Aria
// Owns port 4200, proxies HTTP + WebSocket to server/aria.js on internal port 4201.
// When Aria sleeps, the entire aria.js worker process (plus STT, TTS, Vision, timers)
// exits cleanly to free ~100% of background RAM & CPU. When the user wakes Aria,
// the supervisor respawns aria.js automatically on demand.

import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARIA_ENTRY = path.join(__dirname, 'aria.js');

const PUBLIC_PORT = Number(process.env.ARIA_PUBLIC_PORT || 4200);
const WORKER_PORT = Number(process.env.ARIA_WORKER_PORT || 4201);
const STARTED_AT = Date.now();

let worker = null;
let state = 'stopped'; // 'stopped' | 'starting' | 'awake' | 'stopping' | 'sleeping'
let lastSleepReason = null;
let lastStateChangeAt = Date.now();
let bootPromise = null;
let sleepPromise = null;
let intentionalStop = false;

function setState(next, reason = null) {
    state = next;
    lastStateChangeAt = Date.now();
    if (reason) lastSleepReason = reason;
}

function sendJson(res, code, body) {
    res.writeHead(code, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': '*',
        'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(body));
}

function readWorkerHealth(timeoutMs = 1200) {
    return new Promise((resolve) => {
        const req = http.get(
            { host: '127.0.0.1', port: WORKER_PORT, path: '/__internal/health', timeout: timeoutMs },
            (res) => {
                let raw = '';
                res.on('data', (c) => { raw += c; });
                res.on('end', () => {
                    if (res.statusCode !== 200) return resolve({ ok: false, busy: false });
                    try { resolve(JSON.parse(raw)); }
                    catch { resolve({ ok: true, busy: false }); }
                });
            }
        );
        req.on('timeout', () => { req.destroy(); resolve({ ok: false, busy: false }); });
        req.on('error', () => resolve({ ok: false, busy: false }));
    });
}

function pingWorkerHealth(timeoutMs = 1500) {
    return readWorkerHealth(timeoutMs).then((h) => Boolean(h?.ok));
}

async function waitForWorkerReady(timeoutMs = 20_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (!worker) return false;
        const ok = await pingWorkerHealth(1000);
        if (ok) return true;
        await new Promise(r => setTimeout(r, 250));
    }
    return false;
}

function startWorker(reason = 'boot') {
    if (state === 'awake' && worker) return Promise.resolve(true);
    if (bootPromise) return bootPromise;

    bootPromise = (async () => {
        if (sleepPromise) {
            await sleepPromise.catch(() => {});
        }
        intentionalStop = false;
        setState('starting', reason);
        console.log(`[Supervisor] Starting Aria worker on internal port ${WORKER_PORT} (${reason})...`);

        const child = spawn(process.execPath, [ARIA_ENTRY], {
            env: {
                ...process.env,
                ARIA_PORT: String(WORKER_PORT),
                ARIA_SUPERVISED: '1',
            },
            stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
        });
        worker = child;

        child.on('message', (msg) => {
            if (msg && msg.type === 'request_sleep') {
                sleepWorker(msg.reason || 'worker_request');
            }
        });

        child.on('exit', (code, sig) => {
            if (worker === child) worker = null;
            if (intentionalStop) {
                console.log(`[Supervisor] Aria worker exited cleanly for sleep (code=${code}, sig=${sig}).`);
                setState('sleeping', lastSleepReason || 'sleep');
            } else {
                console.warn(`[Supervisor] Aria worker exited unexpectedly (code=${code}, sig=${sig}).`);
                setState('stopped', `exit_${code ?? sig}`);
            }
        });

        child.on('error', (err) => {
            console.error(`[Supervisor] Failed to spawn Aria worker: ${err.message}`);
            if (worker === child) worker = null;
            setState('stopped', err.message);
        });

        const ready = await waitForWorkerReady(25_000);
        if (ready) {
            setState('awake', null);
            console.log(`[Supervisor] Aria worker is awake (pid=${child.pid}) — proxying http://localhost:${PUBLIC_PORT}`);
        } else {
            console.warn('[Supervisor] Aria worker did not become healthy in time.');
            if (!worker) setState('stopped', 'health_timeout');
        }
        return ready;
    })().finally(() => {
        bootPromise = null;
    });

    return bootPromise;
}

function sleepWorker(reason = 'manual') {
    if (state === 'sleeping' && !worker) return Promise.resolve(true);
    if (sleepPromise) return sleepPromise;

    sleepPromise = (async () => {
        if (bootPromise) {
            await bootPromise.catch(() => {});
        }
        const child = worker;
        intentionalStop = true;
        lastSleepReason = reason;
        if (!child) {
            setState('sleeping', reason);
            return true;
        }

        setState('stopping', reason);
        console.log(`[Supervisor] Putting Aria worker to sleep (${reason}, pid=${child.pid})...`);

        const exitWait = new Promise((resolve) => {
            child.once('exit', () => resolve(true));
        });

        // Politely request graceful shutdown first so temp media & scores flush
        try {
            if (child.connected) child.send({ type: 'sleep', reason });
        } catch {}
        try {
            const req = http.request({
                host: '127.0.0.1',
                port: WORKER_PORT,
                path: '/__internal/shutdown',
                method: 'POST',
                timeout: 1200,
            }, (res) => res.resume());
            req.on('error', () => {});
            req.end();
        } catch {}

        const graceful = await Promise.race([
            exitWait,
            new Promise(r => setTimeout(() => r(false), 3500)),
        ]);

        if (!graceful && worker === child) {
            console.warn('[Supervisor] Forcing Aria worker termination...');
            try { child.kill('SIGTERM'); } catch {}
            const afterTerm = await Promise.race([
                exitWait,
                new Promise(r => setTimeout(() => r(false), 1500)),
            ]);
            if (!afterTerm && worker === child) {
                try { child.kill('SIGKILL'); } catch {}
            }
        }

        worker = null;
        setState('sleeping', reason);
        return true;
    })().finally(() => {
        sleepPromise = null;
    });

    return sleepPromise;
}

function getStatusPayload() {
    return {
        supervised: true,
        state,
        sleeping: state === 'sleeping' || state === 'stopping',
        workerRunning: Boolean(worker),
        workerPid: worker?.pid || null,
        lastSleepReason,
        lastStateChangeAt,
        supervisorUptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
    };
}

function proxyHttpRequest(req, res) {
    const proxyReq = http.request({
        host: '127.0.0.1',
        port: WORKER_PORT,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, host: `127.0.0.1:${WORKER_PORT}` },
    }, (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
    });

    proxyReq.on('error', (err) => {
        if (!res.headersSent) {
            sendJson(res, 503, {
                sleeping: state === 'sleeping' || state === 'stopping',
                state,
                error: `Aria worker unreachable: ${err.message}`,
            });
        } else {
            res.end();
        }
    });

    req.pipe(proxyReq, { end: true });
}

const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': '*',
        });
        res.end();
        return;
    }

    if (urlPath === '/__supervisor/status') {
        return sendJson(res, 200, getStatusPayload());
    }

    if (urlPath === '/__supervisor/wake' && req.method === 'POST') {
        const ok = await startWorker('client_wake');
        return sendJson(res, ok ? 200 : 500, { ok, ...getStatusPayload() });
    }

    if (urlPath === '/__supervisor/sleep' && req.method === 'POST') {
        let bodyRaw = '';
        req.on('data', (c) => { if (bodyRaw.length < 4096) bodyRaw += c; });
        await new Promise((r) => req.on('end', r));
        let body = {};
        try { body = bodyRaw ? JSON.parse(bodyRaw) : {}; } catch {}

        if (body.reason === 'idle' && body.force !== true && worker) {
            const h = await readWorkerHealth(1000);
            if (h?.busy) {
                return sendJson(res, 409, { ok: false, skipped: true, reason: 'pipeline_running', ...getStatusPayload() });
            }
        }

        await sleepWorker(body.reason === 'idle' ? 'idle_sleep' : 'client_sleep');
        return sendJson(res, 200, { ok: true, ...getStatusPayload() });
    }

    if (state !== 'awake' || !worker) {
        return sendJson(res, 503, {
            ...getStatusPayload(),
            error: state === 'starting'
                ? 'Aria server is waking up...'
                : 'Aria server is sleeping to save system resources.',
        });
    }

    proxyHttpRequest(req, res);
});

server.on('upgrade', (req, clientSocket, head) => {
    if (state !== 'awake' || !worker) {
        clientSocket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
        clientSocket.destroy();
        return;
    }

    const upstream = net.connect(WORKER_PORT, '127.0.0.1', () => {
        let headerBlock = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
        for (let i = 0; i < req.rawHeaders.length; i += 2) {
            headerBlock += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
        }
        headerBlock += '\r\n';
        upstream.write(headerBlock);
        if (head && head.length > 0) upstream.write(head);
        upstream.pipe(clientSocket);
        clientSocket.pipe(upstream);
    });

    const cleanup = () => {
        try { upstream.destroy(); } catch {}
        try { clientSocket.destroy(); } catch {}
    };
    upstream.on('error', cleanup);
    clientSocket.on('error', cleanup);
});

server.on('error', (err) => {
    console.error(`[Supervisor] HTTP server error on port ${PUBLIC_PORT}: ${err.message}`);
    process.exit(1);
});

const shutdownAll = async () => {
    console.log('\n[Supervisor] Shutting down...');
    intentionalStop = true;
    await sleepWorker('supervisor_exit');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
};

process.on('SIGINT', shutdownAll);
process.on('SIGTERM', shutdownAll);

server.listen(PUBLIC_PORT, () => {
    console.log(`[Supervisor] Listening on http://localhost:${PUBLIC_PORT} (worker port ${WORKER_PORT})`);
    startWorker('startup');
});

// Watch persisted triggers while worker is sleeping so 0%-RAM deep sleep still wakes on schedule
const TRIGGERS_FILE = path.join(__dirname, '.aria-triggers.json');
let checkingTriggers = false;
setInterval(async () => {
    if (checkingTriggers || state !== 'sleeping' || worker) return;
    if (!fs.existsSync(TRIGGERS_FILE)) return;
    checkingTriggers = true;
    try {
        const raw = JSON.parse(fs.readFileSync(TRIGGERS_FILE, 'utf8'));
        const list = Array.isArray(raw?.triggers) ? raw.triggers : [];
        const now = Date.now();
        let shouldWake = false;

        for (const t of list) {
            if (!t || t.status !== 'active') continue;
            if ((t.kind === 'time' || t.kind === 'interval') && Number(t.nextFireAt) > 0 && Number(t.nextFireAt) <= now) {
                shouldWake = true;
                break;
            }
            if (t.kind === 'condition' && t.condition?.type === 'file_exists' && t.condition?.target) {
                if (fs.existsSync(t.condition.target)) {
                    shouldWake = true;
                    break;
                }
            }
            if (t.kind === 'condition' && t.condition?.type === 'process_running' && t.condition?.target && process.platform === 'win32') {
                const target = String(t.condition.target).toLowerCase().replace(/\.exe$/i, '');
                const running = await new Promise((resolve) => {
                    execFile('tasklist', ['/FO', 'CSV', '/NH'], { timeout: 2000, windowsHide: true }, (err, stdout) => {
                        if (err) return resolve(false);
                        resolve(String(stdout || '').toLowerCase().includes(`${target}.exe`) || String(stdout || '').toLowerCase().includes(`"${target}"`));
                    });
                });
                if (running) {
                    shouldWake = true;
                    break;
                }
            }
        }

        if (shouldWake && state === 'sleeping' && !worker) {
            console.log('[Supervisor] Persisted trigger due — waking Aria worker...');
            startWorker('trigger_wake');
        }
    } catch {
        // Ignore malformed trigger file during concurrent write
    } finally {
        checkingTriggers = false;
    }
}, 4000).unref();
