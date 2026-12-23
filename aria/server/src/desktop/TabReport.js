const BROWSER_NAMES = {
    brave: 'Brave',
    chrome: 'Chrome',
    edge: 'Edge',
    firefox: 'Firefox',
    opera: 'Opera',
    vivaldi: 'Vivaldi',
};

export function formatTabListReport(tabs = []) {
    if (!tabs.length) return 'No open browser tabs were detected across Brave, Chrome, Edge, or Firefox.';

    const grouped = new Map();
    for (const tab of tabs) {
        const browser = BROWSER_NAMES[String(tab.browser || '').toLowerCase()] || String(tab.browser || 'Browser');
        const windowId = tab.hwnd ?? tab.windowTitle ?? 'window';
        const key = `${browser}:${windowId}`;
        if (!grouped.has(key)) {
            grouped.set(key, {
                browser,
                windowTitle: String(tab.windowTitle || '').trim(),
                tabs: [],
            });
        }
        const cleanName = String(tab.name || tab.title || '')
            .replace(/\s*-\s*Memory usage\s*-\s*[\d.]+\s*[KMG]B/i, '')
            .trim();
        grouped.get(key).tabs.push({
            name: cleanName || 'Untitled tab',
            active: Boolean(tab.isSelected ?? tab.active),
            isPrivate: Boolean(tab.isPrivate),
        });
    }

    const browserCounts = new Map();
    for (const window of grouped.values()) {
        browserCounts.set(window.browser, (browserCounts.get(window.browser) || 0) + window.tabs.length);
    }
    const browserSummary = [...browserCounts.entries()]
        .map(([browser, count]) => `${browser} (${count})`)
        .join(', ');
    const privateCount = tabs.filter(tab => tab.isPrivate).length;
    const tabWord = tabs.length === 1 ? 'tab' : 'tabs';
    const summary = `You have **${tabs.length} ${tabWord} open** across ${browserSummary}`
        + (privateCount ? `, including **${privateCount} private**.` : '.');
    const lines = [...grouped.values()].map(window => {
        const windowLabel = window.windowTitle ? ` · Window: ${window.windowTitle}` : '';
        const tabLines = window.tabs.map(tab =>
            `- ${tab.active ? '**[Active]** ' : ''}${tab.name}${tab.isPrivate ? ' *(Private)*' : ''}`
        );
        const countLabel = window.tabs.length === 1 ? 'tab' : 'tabs';
        return `**${window.browser}${windowLabel}** (${window.tabs.length} ${countLabel})\n${tabLines.join('\n')}`;
    });
    return `${summary}\n\n${lines.join('\n\n')}`;
}
