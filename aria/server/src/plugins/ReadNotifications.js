// src/plugins/ReadNotifications.js
// Reads Windows app notifications directly from the packaged Aria Desktop bridge
// (in-process UserNotificationListener inside Aria.DesktopApp), falling back to
// AriaWinSdk.exe or the NotificationFeedStore ring buffer when running standalone.

import fs from 'fs';
import path from 'path';
import { winSdkClient } from '../native/WinSdkClient.js';
import { addExternalNotification, getExternalNotifications } from './NotificationFeedStore.js';

function getBridgeCandidateUrls() {
    const urls = [];
    if (process.env.ARIA_WIN_NOTIFICATIONS_URL) {
        urls.push(process.env.ARIA_WIN_NOTIFICATIONS_URL);
    }

    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
        const discoveryPaths = [
            path.join(localAppData, 'com.aria.desktop', 'win-notifications-bridge.json'),
            path.join(localAppData, 'Aria', 'win-notifications-bridge.json'),
        ];
        for (const p of discoveryPaths) {
            try {
                if (!fs.existsSync(p)) continue;
                const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
                if (typeof parsed?.url === 'string' && parsed.url.startsWith('http://127.0.0.1:')) {
                    urls.push(parsed.url);
                }
            } catch {
                // Ignore stale/malformed discovery file
            }
        }
    }

    return [...new Set(urls)];
}

async function queryPackagedDesktopBridge(limit = 10) {
    for (const baseUrl of getBridgeCandidateUrls()) {
        try {
            const sep = baseUrl.includes('?') ? '&' : '?';
            const res = await fetch(`${baseUrl}${sep}limit=${encodeURIComponent(limit)}`, {
                method: 'GET',
                signal: AbortSignal.timeout(15000),
            });
            if (!res.ok) continue;
            const data = await res.json();
            if (data && typeof data === 'object') {
                return data;
            }
        } catch {
            // Try next bridge candidate
        }
    }
    return null;
}

function normalizeSdkNotifications(items = []) {
    return items.map((item) => ({
        ...item,
        receivedAt: item.receivedAt || (
            Number.isFinite(Number(item.receivedAtMs))
                ? new Date(Number(item.receivedAtMs)).toISOString()
                : new Date().toISOString()
        ),
    }));
}

export async function collectWindowsNotifications({ app = '', limit = 10 } = {}) {
    let sdkStatus = await queryPackagedDesktopBridge(limit);

    if (!sdkStatus && winSdkClient.isAvailable()) {
        try {
            sdkStatus = await winSdkClient.getNotifications(limit, 3000);
        } catch {
            // Fall back to stored external feed
        }
    }

    if (sdkStatus?.available && Array.isArray(sdkStatus.notifications)) {
        const normalized = normalizeSdkNotifications(sdkStatus.notifications);
        sdkStatus = { ...sdkStatus, notifications: normalized };
        for (const item of normalized) {
            addExternalNotification(item);
        }
    }

    const items = getExternalNotifications({ app, limit });
    return { items, sdkStatus };
}

export default {
    name: 'read_notifications',
    description: 'Reads recent Windows app notifications (WhatsApp, Slack, etc.) inside Aria. Params: { app?: string, limit?: number }',
    schema: {
        app: { type: 'string', required: false, description: 'Optional app filter like whatsapp or slack' },
        limit: { type: 'number', required: false, description: 'Maximum notifications to return (default 10)' }
    },
    async execute({ app = '', limit = 10 } = {}) {
        const { items, sdkStatus } = await collectWindowsNotifications({ app, limit });
        if (items.length === 0) {
            if (sdkStatus?.needsPackageIdentity) {
                return sdkStatus.reason;
            }
            if (sdkStatus && sdkStatus.available === false && sdkStatus.reason) {
                return sdkStatus.reason;
            }
            return app
                ? `No recent Windows notifications from "${app}" were found.`
                : 'No recent external Windows notifications were found.';
        }

        const lines = items.map((n, idx) => {
            const time = new Date(n.receivedAt).toLocaleTimeString();
            const text = [n.title, n.body].filter(Boolean).join(' — ') || '(notification content hidden)';
            return `${idx + 1}. [${time}] ${n.sourceName || n.appName}: ${text}`;
        });
        return `Recent Windows notifications (${items.length}):\n` + lines.join('\n');
    }
};
