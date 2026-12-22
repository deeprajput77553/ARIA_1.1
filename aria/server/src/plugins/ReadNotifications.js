// src/plugins/ReadNotifications.js
// Reads recent Windows app notifications forwarded by AriaNotificationCompanion (MSIX).

import { getExternalNotifications } from './NotificationFeedStore.js';

export default {
    name: 'read_notifications',
    description: 'Reads recent Windows app notifications (WhatsApp, Slack, etc.) forwarded by AriaNotificationCompanion. Params: { app?: string, limit?: number }',
    schema: {
        app: { type: 'string', required: false, description: 'Optional app filter like whatsapp or slack' },
        limit: { type: 'number', required: false, description: 'Maximum notifications to return (default 10)' }
    },
    async execute({ app = '', limit = 10 } = {}) {
        const items = getExternalNotifications({ app, limit });
        if (items.length === 0) {
            return app
                ? `No recent Windows notifications from "${app}" have been received yet. Make sure the packaged Aria Notification Companion (MSIX) is running with Windows Notification access enabled.`
                : 'No external Windows notifications have been received yet. Start Aria Notification Companion (MSIX) and grant Windows Notification access to forward notifications from WhatsApp, Slack, and other apps.';
        }

        const lines = items.map((n, idx) => {
            const time = new Date(n.receivedAt).toLocaleTimeString();
            const text = [n.title, n.body].filter(Boolean).join(' — ') || '(notification content hidden)';
            return `${idx + 1}. [${time}] ${n.sourceName || n.appName}: ${text}`;
        });
        return `Recent Windows notifications (${items.length}):\n` + lines.join('\n');
    }
};
