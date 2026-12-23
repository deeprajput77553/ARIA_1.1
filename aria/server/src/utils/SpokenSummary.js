// src/utils/SpokenSummary.js
// Extracts an optional AI-directed <speak>...</speak> summary from a model response
// so Aria can show rich formatted text in Chat while speaking a concise natural line.

const SPEAK_TAG_RE = /<speak>([\s\S]*?)<\/speak>/gi;
const FOLLOW_UP_TAG_RE = /<follow_up(?:\s+delay_seconds\s*=\s*["']?(\d+(?:\.\d+)?)["']?)?>([\s\S]*?)<\/follow_up>/gi;

/**
 * Strips any <speak>...</speak> tags from visible response text and returns
 * the extracted spoken directive separately.
 */
export function extractSpokenDirective(rawText = '') {
    const text = String(rawText || '');
    const spokenParts = [];
    const displayText = text
        .replace(SPEAK_TAG_RE, (_full, inner) => {
            const clean = String(inner || '').replace(/\s+/g, ' ').trim();
            if (clean) spokenParts.push(clean);
            return '';
        })
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    return {
        displayText,
        spokenText: spokenParts.join(' ').trim(),
    };
}

/**
 * Strips any <follow_up delay_seconds="N">...</follow_up> directive so Aria
 * can schedule its own next autonomous step without waiting for user input.
 */
export function extractDirectives(rawText = '') {
    const spoken = extractSpokenDirective(rawText);
    let followUp = null;
    const displayText = spoken.displayText
        .replace(FOLLOW_UP_TAG_RE, (_full, delayStr, inner) => {
            const prompt = String(inner || '').replace(/\s+/g, ' ').trim();
            if (prompt && !followUp) {
                const parsedDelay = Number(delayStr);
                followUp = {
                    prompt,
                    delaySeconds: Number.isFinite(parsedDelay) && parsedDelay >= 0 ? Math.min(3600, parsedDelay) : 2,
                };
            }
            return '';
        })
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    return {
        displayText,
        spokenText: spoken.spokenText,
        followUp,
    };
}

export function buildNotificationSpokenSummary(items = []) {
    if (!Array.isArray(items) || items.length === 0) {
        return 'You have no new external notifications.';
    }
    const sources = [...new Set(items.map((n) => String(n.sourceName || n.appName || 'an app').trim()).filter(Boolean))];
    const countLabel = `${items.length} notification${items.length === 1 ? '' : 's'}`;
    if (sources.length === 1) {
        return `I sent a notification summarizing ${countLabel} from ${sources[0]}.`;
    }
    if (sources.length === 2) {
        return `I sent a notification summarizing ${countLabel} from ${sources[0]} and ${sources[1]}.`;
    }
    return `I sent a notification summarizing ${countLabel} from ${sources[0]}, ${sources[1]}, and ${sources.length - 2} more.`;
}

export function formatIncomingNotificationSpeech(entry = {}) {
    const clean = (val) => String(val || '')
        .replace(/(?:→|->)\s*Go to notification settings?/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

    const app = clean(entry.sourceName || entry.appName || 'an app');
    const title = clean(entry.title);
    const body = clean(entry.body);

    const shortBody = body.length > 120 ? body.slice(0, 117).replace(/\s+\S*$/, '') + '…' : body;
    if (title && shortBody) {
        return `You have a notification on ${app} from ${title}: ${shortBody}`;
    }
    if (title) {
        return `You have a notification on ${app}: ${title}.`;
    }
    if (shortBody) {
        return `You have a notification on ${app}: ${shortBody}`;
    }
    return `You have a new notification on ${app}.`;
}
