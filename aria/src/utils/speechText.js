/**
 * Cleans an individual tab or window title for natural speech:
 * strips markdown, emojis, domain paths, and noisy "| App | Workspace" tails.
 */
function cleanSpokenTitle(raw) {
    return String(raw || '')
        .replace(/\[[^\]]+\]/g, ' ')
        .replace(/\*\(([^)]+)\)\*/g, ' ')
        .replace(/\((?:Private|Incognito|Community|\d+\s*tabs?)\)/gi, ' ')
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
        .replace(/[*_`~#>•·]+/g, ' ')
        .replace(/\s*\|\s*.*$/, '')
        .replace(/\s+[–—-]\s+(?:Google Chrome|Brave|Microsoft Edge|Mozilla Firefox|Video playing.*)$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Converts markdown / structured assistant output into clean, naturally paused
 * text suitable for neural TTS (edge-tts) and browser SpeechSynthesis.
 * Summarizes long tab/window reports and strips visual noise so Aria speaks only the important parts.
 */
export function formatTextForSpeech(rawText, { maxChars = 0 } = {}) {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) return '';

    // 1. Feature / JSON confirmation payloads (so URLs & JSON are never read aloud)
    const featureMatch = trimmed.match(/^Feature\s*\[([^\]]+)\]:\s*([\s\S]+)$/i);
    const possibleJson = featureMatch ? featureMatch[2].trim() : trimmed;
    if (possibleJson.startsWith('{') || possibleJson.startsWith('[')) {
        try {
            const parsed = JSON.parse(possibleJson);
            if (parsed?.type === 'websearch') {
                const q = parsed.query ? `for ${parsed.query}` : '';
                return `Here are the search results ${q}. Check the screen to explore them.`.replace(/\s+/g, ' ').trim();
            }
            if (typeof parsed?.summary === 'string' && parsed.summary.trim()) {
                return parsed.summary.trim();
            }
            if (typeof parsed?.message === 'string' && parsed.message.trim()) {
                return parsed.message.trim();
            }
            return 'Done. Check the screen for details.';
        } catch {
            // Fall through to normal markdown normalization
        }
    }

    // 2. Summarize markdown WebSearch blocks cleanly instead of reading link clutter
    const searchHeading = trimmed.match(/^##\s*[^\n]*Search Results for\s*"([^"]+)"/i);
    if (searchHeading) {
        return `Here are the search results for ${searchHeading[1]}. Check the screen to view the links and media.`;
    }

    // 3. Summarize desktop confirmation prompts concisely
    if (trimmed.startsWith('Ready to perform desktop action')) {
        const summaryMatch = trimmed.match(/\*\*([^*]+)\*\*/);
        const actionSummary = summaryMatch ? summaryMatch[1].replace(/\.$/, '') : 'the requested desktop action';
        return `Ready to execute: ${actionSummary}. Click Approve and Run to continue.`;
    }

    // 4. Summarize open browser tab reports: speak only the headline count and active tabs
    const tabReportHeader = trimmed.match(/^You have\s+\*{0,2}(\d+\s+tabs?\s+open[^.\n]*)/im);
    if (tabReportHeader && /\*\*\s*\[Active\]\s*\*\*|·\s*Window:/i.test(trimmed)) {
        const headline = tabReportHeader[0]
            .replace(/\*\*/g, '')
            .replace(/\s*\(\d+\)/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/\.$/, '');
        const activeMatches = Array.from(trimmed.matchAll(/^-\s*\*{0,2}\[Active\]\*{0,2}\s+(.+)$/gim))
            .map(m => cleanSpokenTitle(m[1]))
            .filter(Boolean);
        const uniqueActive = [...new Set(activeMatches)].slice(0, 4);
        if (uniqueActive.length > 0) {
            const last = uniqueActive.length > 1 ? `and ${uniqueActive[uniqueActive.length - 1]}` : uniqueActive[0];
            const activeList = uniqueActive.length > 1
                ? `${uniqueActive.slice(0, -1).join(', ')}, ${last}`
                : last;
            return `${headline}. Active tabs are ${activeList}.`;
        }
        return `${headline}. Check the screen for the full tab list.`;
    }

    let text = trimmed
        .replace(/```[\s\S]*?```/g, '. Code block omitted. ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
        .replace(/https?:\/\/[^\s)"'\]]+/gi, '')
        .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[^\s)"'\]]*/gi, '')
        .replace(/\bwww\.[^\s)"'\]]+/gi, '')
        .replace(/\{[^{}]*"action"\s*:[^{}]*\}/g, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
        .replace(/images\/[a-zA-Z0-9_\-]+\.png/g, 'image generated')
        .replace(/[a-zA-Z0-9_\-]+\.docx/g, 'document generated')
        .replace(/[a-zA-Z0-9_\-]+\.md/g, 'markdown document generated')
        .replace(/\r\n?/g, '\n');

    // Strip markdown heading hashes and ensure a clean sentence pause after headings
    text = text.replace(/^[ \t]*#{1,6}[ \t]+(.+?)[ \t]*$/gm, (_, heading) => {
        const h = heading.replace(/[*_~`]+/g, '').trim();
        return /[.!?:;]$/.test(h) ? h : `${h}.`;
    });

    // If a response contains a very long bulleted list (>4 items), keep intro + first 3 items concisely
    const rawLines = text.split('\n').map(l => l.trim()).filter(Boolean);
    const bulletCount = rawLines.filter(l => /^([-*•+]|\d+[.)])\s+/.test(l)).length;
    let lines = rawLines;
    let trimmedLongList = false;
    if (bulletCount > 4) {
        lines = [];
        let keptBullets = 0;
        for (const l of rawLines) {
            if (/^([-*•+]|\d+[.)])\s+/.test(l)) {
                if (keptBullets < 3) {
                    lines.push(l);
                    keptBullets += 1;
                } else {
                    trimmedLongList = true;
                }
            } else if (!trimmedLongList) {
                lines.push(l);
            }
        }
    }

    // Normalize list/bullet lines into distinct paused clauses/sentences
    const spokenLines = [];
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i]
            .replace(/^[-*•+]+\s+/, '')
            .replace(/^(\d+)[.)]\s+/, '$1, ')
            .replace(/[*_~<>#[\]{}]+/g, ' ')
            .replace(/\s*\|\s*/g, ', ')
            .replace(/\s*[—–•·]\s*/g, ', ')
            .replace(/\s+/g, ' ')
            .trim();

        if (!line) continue;

        if (!/[.!?,:;…]$/.test(line)) {
            line += '.';
        }
        spokenLines.push(line);
    }

    if (trimmedLongList) {
        spokenLines.push('Check the screen for the remaining items.');
    }

    let result = spokenLines
        .join(' ')
        .replace(/([.!?,:;])\s*\1+/g, '$1')
        .replace(/:\s*\./g, ':')
        .replace(/,\s*\./g, '.')
        .replace(/\s+/g, ' ')
        .trim();

    if (maxChars > 0 && result.length > maxChars) {
        const slice = result.slice(0, maxChars);
        const lastBoundary = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
        if (lastBoundary > Math.floor(maxChars * 0.45)) {
            result = slice.slice(0, lastBoundary + 1).trim();
        } else {
            result = `${slice.trim()}...`;
        }
    }

    return result;
}
