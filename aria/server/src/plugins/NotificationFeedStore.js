// In-memory store for recent external Windows app notifications forwarded by AriaNotificationCompanion.

const MAX_NOTIFICATIONS = 50;
const recentNotifications = [];

export function addExternalNotification({ id = null, appName = '', sourceName = '', title = '', body = '', receivedAt = null } = {}) {
    const entry = {
        id: id ?? `${Date.now()}`,
        appName: String(appName || sourceName || 'Unknown App').trim(),
        sourceName: String(sourceName || appName || 'Unknown App').trim(),
        title: String(title || '').trim(),
        body: String(body || '').trim(),
        receivedAt: receivedAt || new Date().toISOString(),
    };
    recentNotifications.unshift(entry);
    if (recentNotifications.length > MAX_NOTIFICATIONS) {
        recentNotifications.length = MAX_NOTIFICATIONS;
    }
    return entry;
}

export function getExternalNotifications({ app = '', limit = 10 } = {}) {
    const filter = String(app || '').trim().toLowerCase();
    const list = filter
        ? recentNotifications.filter(n =>
            n.appName.toLowerCase().includes(filter) ||
            n.sourceName.toLowerCase().includes(filter) ||
            n.title.toLowerCase().includes(filter) ||
            n.body.toLowerCase().includes(filter)
        )
        : recentNotifications;
    return list.slice(0, Math.max(1, Math.min(50, Number(limit) || 10)));
}

export function clearExternalNotifications() {
    recentNotifications.length = 0;
}
