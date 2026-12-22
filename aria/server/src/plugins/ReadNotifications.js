// src/plugins/ReadNotifications.js
// Reads Windows app notifications directly via AriaWinSdk (when Aria has Sparse/MSIX identity)
// or from the NotificationFeedStore ring buffer.

import { winSdkClient } from '../native/WinSdkClient.js';
import { addExternalNotification, getExternalNotifications } from './NotificationFeedStore.js';

export async function collectWindowsNotifications({ app = '', limit = 10 } = {}) {
    let sdkStatus = null;
    if (winSdkClient.isAvailable()) {
        try {
            const sdkRes = await winSdkClient.getNotifications(limit, 3000);
            sdkStatus = sdkRes;
            if (sdkRes?.available && Array.isArray(sdkRes.notifications)) {
                for (const item of sdkRes.notifications) {
                    addExternalNotification(item);
                }
            }
        } catch {
            // Fall back to stored external feed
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
