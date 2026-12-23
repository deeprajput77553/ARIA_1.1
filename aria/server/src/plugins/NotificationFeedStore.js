// In-memory ring buffer for recent external Windows app notifications.

const MAX_NOTIFICATIONS = 50;
const recentNotifications = [];

export function addExternalNotificationWithStatus({ id = null, appName = '', sourceName = '', title = '', body = '', receivedAt = null } = {}) {
    const entry = {
        id: id ?? `${Date.now()}`,
        appName: String(appName || sourceName || 'Unknown App').trim(),
        sourceName: String(sourceName || appName || 'Unknown App').trim(),
        title: String(title || '').trim(),
        body: String(body || '').trim(),
        receivedAt: receivedAt || new Date().toISOString(),
    };

    const normSource = entry.sourceName.toLowerCase();
    const normTitle = entry.title.toLowerCase();
    const normBody = entry.body.toLowerCase();

    const existingIdx = recentNotifications.findIndex((item) =>
        (String(item.id) === String(entry.id) && item.sourceName.toLowerCase() === normSource) ||
        (item.sourceName.toLowerCase() === normSource &&
            item.title.toLowerCase() === normTitle &&
            item.body.toLowerCase() === normBody)
    );
    const isNew = existingIdx === -1;
    if (!isNew) {
        recentNotifications.splice(existingIdx, 1);
    }

    recentNotifications.unshift(entry);
    recentNotifications.sort((a, b) => Date.parse(b.receivedAt || 0) - Date.parse(a.receivedAt || 0));
    if (recentNotifications.length > MAX_NOTIFICATIONS) {
        recentNotifications.length = MAX_NOTIFICATIONS;
    }
    return { entry, isNew };
}

export function addExternalNotification(payload = {}) {
    return addExternalNotificationWithStatus(payload).entry;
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
