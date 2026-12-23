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

function cleanNotificationField(text = '') {
    return String(text || '')
        .replace(/(?:→|->)\s*Go to notification settings?/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function trimAtWord(text = '', maxLen = 80) {
    const clean = String(text || '').trim();
    if (clean.length <= maxLen) return clean;
    const slice = clean.slice(0, Math.max(12, maxLen - 1));
    const lastSpace = slice.lastIndexOf(' ');
    const base = lastSpace > Math.floor(maxLen * 0.45) ? slice.slice(0, lastSpace) : slice;
    return base.replace(/[\s,;:\-—]+$/, '') + '…';
}

export function formatNotificationDigest(items = [], { maxToastLen = 148 } = {}) {
    if (!Array.isArray(items) || items.length === 0) {
        return {
            toastText: 'No external app notifications captured yet.',
            chatLines: [],
            chatSummary: 'No external app notifications captured yet.',
        };
    }

    const cleaned = items.map((n) => {
        const source = cleanNotificationField(n.sourceName || n.appName || 'App');
        const title = cleanNotificationField(n.title);
        const body = cleanNotificationField(n.body);
        const detail = [title, body].filter(Boolean).join(' — ') || 'New notification';
        const shortDetail = trimAtWord(title || body || 'New notification', 42);
        return { source, detail: trimAtWord(detail, 120), shortDetail };
    });

    const chatLines = cleaned.map((c) => `- **${c.source}:** ${c.detail}`);
    const prefix = `${cleaned.length} alert${cleaned.length === 1 ? '' : 's'}: `;
    const parts = [];
    for (let i = 0; i < cleaned.length; i++) {
        const segment = `${cleaned[i].source} (${cleaned[i].shortDetail})`;
        const remaining = cleaned.length - (i + 1);
        const suffix = remaining > 0 ? ` (+${remaining} more)` : '';
        const candidate = prefix + [...parts, segment].join(' • ') + suffix;
        if (candidate.length <= maxToastLen || parts.length === 0) {
            parts.push(segment);
            if (candidate.length > maxToastLen) break;
        } else {
            break;
        }
    }

    const omitted = cleaned.length - parts.length;
    let toastText = prefix + parts.join(' • ') + (omitted > 0 ? ` (+${omitted} more)` : '');
    if (toastText.length > maxToastLen) {
        toastText = trimAtWord(toastText, maxToastLen);
    }

    return {
        toastText,
        chatLines,
        chatSummary: `**${cleaned.length} recent notification(s):**\n` + chatLines.join('\n'),
    };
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

        return formatNotificationDigest(items).chatSummary;
    }
};
