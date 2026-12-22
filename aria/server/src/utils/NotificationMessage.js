export function resolveNotificationMessage(message, userName) {
    const text = String(message ?? '');
    if (!/\{\s*my\s+name\s*\}/i.test(text)) {
        return text;
    }

    const name = typeof userName === 'string' ? userName.trim() : '';
    if (!name) {
        return null;
    }

    return text.replace(/\{\s*my\s+name\s*\}/gi, () => name);
}
