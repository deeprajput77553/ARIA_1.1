const CLICK_ACTIONS = new Set(['click', 'click_element', 'double_click', 'right_click']);
const COORDINATE_TOLERANCE = 18;

export function findUniqueUiElement(elements, target) {
    const automationId = String(target.automationId || '').trim().toLowerCase();
    const name = String(target.name || target.target || '').trim().toLowerCase();
    const controlType = String(target.controlType || '').trim().toLowerCase();
    const compatible = elements.filter(element =>
        !controlType || String(element.controlType || '').toLowerCase() === controlType
    );

    if (automationId) {
        const matches = elements.filter(element =>
            String(element.automationId || '').trim().toLowerCase() === automationId
        );
        if (matches.length === 1) return matches[0];
        if (matches.length > 1) return null;
    }
    if (!name) return null;

    const exact = compatible.filter(element => String(element.name || '').trim().toLowerCase() === name);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return null;

    const partial = compatible.filter(element => String(element.name || '').toLowerCase().includes(name));
    return partial.length === 1 ? partial[0] : null;
}

export function isGenericPlayTarget(action) {
    if (!CLICK_ACTIONS.has(action?.action)) return false;
    const target = action.target && typeof action.target === 'object'
        ? (action.target.name || action.target.target)
        : action.target;
    return /^play(?:\s+button)?$/i.test(String(target || '').trim());
}

export function normalizeWindowHandle(handle) {
    if (handle === null || handle === undefined || handle === '') return null;
    const value = String(handle).trim().toLowerCase();
    try {
        return value.startsWith('0x')
            ? BigInt(value).toString(10)
            : (/^\d+$/.test(value) ? BigInt(value).toString(10) : value);
    } catch {
        return value;
    }
}

export function windowIdentityMatches(expected = {}, actual = {}) {
    const expectedHandle = normalizeWindowHandle(expected.handle ?? expected.windowHandle);
    const actualHandle = normalizeWindowHandle(actual.handle ?? actual.windowHandle);
    const expectedPid = expected.pid ?? expected.processId;
    const actualPid = actual.pid ?? actual.processId;
    let hasComparableIdentity = false;

    if (expectedHandle && actualHandle) {
        hasComparableIdentity = true;
        if (expectedHandle !== actualHandle) return false;
    }
    if (expectedPid !== null && expectedPid !== undefined && actualPid !== null && actualPid !== undefined) {
        hasComparableIdentity = true;
        if (String(expectedPid) !== String(actualPid)) return false;
    }
    return hasComparableIdentity;
}

export function resolveClickTarget(step, elements, uiAutomation) {
    if (!CLICK_ACTIONS.has(step?.action) || !Array.isArray(elements)) return null;

    const target = step.target && typeof step.target === 'object'
        ? step.target
        : { name: String(step.target || ''), controlType: step.controlType || '' };
    let hit = findUniqueUiElement(elements, target);
    if (
        !hit
        && step.groundedBy === 'verified-coord'
        && target.name
        && Number.isFinite(Number(step.x))
        && Number.isFinite(Number(step.y))
    ) {
        const name = String(target.name).trim().toLowerCase();
        const type = String(target.controlType || '').trim().toLowerCase();
        const nearbyMatches = elements.filter(element => {
            const elementName = String(element.name || '').trim().toLowerCase();
            const elementType = String(element.controlType || '').trim().toLowerCase();
            return element.isEnabled === true
                && (!type || elementType === type)
                && (elementName === name || elementName.includes(name))
                && Math.abs(Number(element.centerX) - Number(step.x)) <= COORDINATE_TOLERANCE
                && Math.abs(Number(element.centerY) - Number(step.y)) <= COORDINATE_TOLERANCE;
        });
        if (nearbyMatches.length === 1) hit = nearbyMatches[0];
    }

    if (!hit && !target.name && !target.automationId
        && Number.isFinite(Number(step.x)) && Number.isFinite(Number(step.y))) {
        const nearby = elements.filter(element =>
            Math.abs(Number(element.centerX) - Number(step.x)) <= COORDINATE_TOLERANCE
            && Math.abs(Number(element.centerY) - Number(step.y)) <= COORDINATE_TOLERANCE
        );
        if (nearby.length === 1) hit = nearby[0];
    }
    if (!hit || hit.isEnabled !== true
        || !Number.isFinite(Number(hit.centerX))
        || !Number.isFinite(Number(hit.centerY))) {
        return null;
    }

    return {
        ...step,
        target: {
            automationId: hit.automationId || target.automationId || null,
            name: hit.name || target.name || null,
            controlType: hit.controlType || target.controlType || null,
            scope: hit.scope || target.scope || null,
        },
        x: Number(hit.centerX),
        y: Number(hit.centerY),
        groundedBy: 'ui-automation',
    };
}

export function findUniqueOcrTarget(elements, targetName) {
    const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const query = normalize(targetName);
    if (!query || !Array.isArray(elements)) return null;

    const lines = new Map();
    elements.forEach((element, index) => {
        const key = element.lineIndex === undefined ? `element:${index}` : `line:${element.lineIndex}`;
        if (!lines.has(key)) lines.set(key, []);
        lines.get(key).push(element);
    });

    const matches = [];
    const queryWords = query.split(' ');
    for (const words of lines.values()) {
        const tokens = words.flatMap(word => normalize(word.text).split(' ')).filter(Boolean);
        const starts = [];
        for (let index = 0; index <= tokens.length - queryWords.length; index++) {
            if (queryWords.every((word, offset) => tokens[index + offset] === word)) {
                starts.push(index);
            }
        }

        for (const start of starts) {
            const selected = [];
            let tokenIndex = 0;
            for (const word of words) {
                const wordTokens = normalize(word.text).split(' ').filter(Boolean);
                if (tokenIndex < start + queryWords.length && tokenIndex + wordTokens.length > start) {
                    selected.push(word);
                }
                tokenIndex += wordTokens.length;
            }
            if (selected.some(word =>
                !Number.isFinite(Number(word.left ?? word.x))
                || !Number.isFinite(Number(word.top ?? word.y))
                || !(Number(word.width) > 0)
                || !(Number(word.height) > 0)
            )) continue;
            const left = Math.min(...selected.map(word => Number(word.left ?? word.x) || 0));
            const top = Math.min(...selected.map(word => Number(word.top ?? word.y) || 0));
            const right = Math.max(...selected.map(word => (Number(word.left ?? word.x) || 0) + (Number(word.width) || 0)));
            const bottom = Math.max(...selected.map(word => (Number(word.top ?? word.y) || 0) + (Number(word.height) || 0)));
            matches.push({
                x: Math.round((left + right) / 2),
                y: Math.round((top + bottom) / 2),
            });
        }
    }

    return matches.length === 1 ? matches[0] : null;
}
