// server/src/vision/VisionCache.js
// Reuses recent OCR & Vision analysis results when the screen hasn't meaningfully changed
// (exact SHA-256 hash OR 16x16 grayscale perceptual signature diff), saving latency & quota.

import crypto from 'crypto';

function meanAbsDiff(sigA, sigB) {
    if (!Array.isArray(sigA) || !Array.isArray(sigB) || sigA.length !== sigB.length || sigA.length === 0) {
        return Infinity;
    }
    let sum = 0;
    for (let i = 0; i < sigA.length; i++) {
        sum += Math.abs((sigA[i] || 0) - (sigB[i] || 0));
    }
    return sum / sigA.length;
}

export class VisionCache {
    constructor({ ttlMs = 30_000, maxEntries = 24 } = {}) {
        this.ttlMs = ttlMs;
        this.maxEntries = maxEntries;
        this._entries = new Map(); // key -> { value, ts, kind, extra, signature }
    }

    computeHash(bufferOrString) {
        return crypto.createHash('sha256').update(bufferOrString).digest('hex').slice(0, 24);
    }

    makeKey(kind, imageHash, extra = '') {
        return `${kind}:${imageHash}:${extra}`;
    }

    get(key) {
        const entry = this._entries.get(key);
        if (!entry) return null;
        if (Date.now() - entry.ts > this.ttlMs) {
            this._entries.delete(key);
            return null;
        }
        return entry.value;
    }

    /**
     * Finds a recent cached result for the same (kind, extra) whose 16x16
     * grayscale signature differs by <= maxMeanDiff (default 2.5 / 255).
     * Prevents taskbar clock ticks or subtle cursor blinks from invalidating cache.
     */
    findSimilar(kind, signature, extra = '', maxMeanDiff = 2.5) {
        if (!Array.isArray(signature) || signature.length === 0) return null;
        const now = Date.now();
        let best = null;
        let bestDiff = maxMeanDiff;

        for (const [key, entry] of this._entries.entries()) {
            if (now - entry.ts > this.ttlMs) {
                this._entries.delete(key);
                continue;
            }
            if (entry.kind !== kind || entry.extra !== extra || !entry.signature) continue;
            const diff = meanAbsDiff(signature, entry.signature);
            if (diff <= bestDiff) {
                bestDiff = diff;
                best = entry.value;
            }
        }
        return best;
    }

    set(key, value, meta = {}) {
        if (this._entries.size >= this.maxEntries) {
            const oldestKey = this._entries.keys().next().value;
            if (oldestKey !== undefined) this._entries.delete(oldestKey);
        }
        this._entries.set(key, {
            value,
            ts: Date.now(),
            kind: meta.kind || key.split(':')[0] || '',
            extra: meta.extra ?? '',
            signature: Array.isArray(meta.signature) ? meta.signature : null,
        });
    }

    clear() {
        this._entries.clear();
    }

    size() {
        return this._entries.size;
    }
}

export default VisionCache;
