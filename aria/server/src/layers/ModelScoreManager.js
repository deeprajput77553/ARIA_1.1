// server/src/layers/ModelScoreManager.js
// Adaptive per-(provider, role, model) health scoring & circuit-breaker router.
// Higher effective score => tried first. Cooling-down models sink to the end
// (never removed so last-resort fallback always works) and recover over time.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { bus } from '../core/EventBus.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCORES_FILE = path.join(__dirname, '..', '..', '.aria-model-scores.json');

const SCORE_MIN = 0;
const SCORE_MAX = 100;
const RECOVERY_INTERVAL_MS = 5 * 60_000; // +4 points per 5 min after cooldown
const RECOVERY_STEP = 4;
const STALE_TTL_MS = 7 * 24 * 60 * 60_000; // prune entries older than 7 days
const RECENT_WINDOW_SIZE = 20;

function clamp(n, min = SCORE_MIN, max = SCORE_MAX) {
    return Math.max(min, Math.min(max, n));
}

function tierBaseScore(index = 0) {
    if (index <= 0) return 88;
    if (index === 1) return 84;
    if (index === 2) return 80;
    if (index === 3) return 76;
    return 74;
}

export function classifyModelError(error = '', meta = {}) {
    if (meta.aborted) return { kind: 'ignored', penalty: 0, cooldownMs: 0, reason: 'aborted' };
    if (meta.networkDown) return { kind: 'ignored', penalty: 0, cooldownMs: 0, reason: 'network_down' };

    const msg = String(error || '');
    if (/CONTENT_FILTERED|content safety screening is temporarily unavailable/i.test(msg)) {
        return { kind: 'ignored', penalty: 0, cooldownMs: 0, reason: 'upstream_safety' };
    }
    if (/DEGRADED function|function cannot be invoked|model is deprecated|end of life/i.test(msg)) {
        return { kind: 'missing', penalty: 35, cooldownMs: 30 * 60_000, reason: 'endpoint_degraded' };
    }
    if (/Invalid JSON output/i.test(msg)) {
        const nextConsec = (meta.consecutiveFailures || 0) + 1;
        return { kind: 'json', penalty: 8, cooldownMs: nextConsec >= 2 ? 60_000 : 0, reason: 'invalid_json' };
    }
    if (/HTTP\s*(404|410)\b/i.test(msg)) {
        return { kind: 'missing', penalty: 35, cooldownMs: 30 * 60_000, reason: 'model_missing_or_eol' };
    }
    if (/HTTP\s*429\b/i.test(msg)) {
        const nextConsec = (meta.consecutiveFailures || 0) + 1;
        return { kind: 'rate_limit', penalty: 12, cooldownMs: Math.min(10 * 60_000, 90_000 * nextConsec), reason: 'rate_limited' };
    }
    if (/timed?\s*out|aborted due to timeout|Request timed out/i.test(msg)) {
        const nextConsec = (meta.consecutiveFailures || 0) + 1;
        const cooldownMs = Math.min(10 * 60_000, 45_000 * Math.pow(2, Math.min(3, nextConsec - 1)));
        return { kind: 'timeout', penalty: 10, cooldownMs, reason: 'timeout' };
    }
    if (/HTTP\s*5\d\d\b/i.test(msg) || /aborted/i.test(msg)) {
        const nextConsec = (meta.consecutiveFailures || 0) + 1;
        const cooldownMs = Math.min(10 * 60_000, 60_000 * Math.pow(2, Math.min(3, nextConsec - 1)));
        return { kind: 'transient', penalty: 12, cooldownMs, reason: 'server_error' };
    }
    if (/HTTP\s*(400|401|403|422)\b/i.test(msg)) {
        return { kind: 'client', penalty: 22, cooldownMs: 10 * 60_000, reason: 'client_error' };
    }

    const nextConsec = (meta.consecutiveFailures || 0) + 1;
    return { kind: 'error', penalty: 10, cooldownMs: nextConsec >= 2 ? 60_000 : 0, reason: 'unknown_error' };
}

class ModelScoreManager {
    constructor(filePath = SCORES_FILE) {
        this.filePath = filePath;
        this.entries = new Map();
        this._rolePools = new Map(); // role -> Set(modelName)
        this._saveTimer = null;
        this._emitTimer = null;
        this._load();
    }

    _makeKey(provider, role, model) {
        return `${provider}::${role || 'REACTIVE'}::${model}`;
    }

    /**
     * Keeps stored baseScore values aligned with the active ROLE_FALLBACK_POOLS
     * order and marks whether each entry still belongs to the configured pool.
     */
    syncRolePools(rolePools = {}) {
        this._rolePools.clear();
        for (const [role, models] of Object.entries(rolePools)) {
            if (!Array.isArray(models)) continue;
            const poolMap = new Map();
            models.forEach((m, idx) => poolMap.set(m, idx));
            this._rolePools.set(role, poolMap);

            for (const entry of this.entries.values()) {
                if (entry.role !== role || entry.provider !== 'nvidia') continue;
                if (poolMap.has(entry.model)) {
                    entry.baseScore = tierBaseScore(poolMap.get(entry.model));
                    entry.inPool = true;
                } else {
                    entry.inPool = false;
                }
            }
        }
        // Re-save quietly if stale entries need updated metadata
        this._scheduleSave();
    }

    _load() {
        try {
            if (!fs.existsSync(this.filePath)) return;
            const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
            const list = Array.isArray(raw?.entries) ? raw.entries : [];
            const now = Date.now();
            for (const item of list) {
                if (!item?.provider || !item?.model) continue;
                const lastTouched = Math.max(item.lastSuccessAt || 0, item.lastFailureAt || 0);
                if (lastTouched && (now - lastTouched > STALE_TTL_MS)) continue;
                const role = item.role || 'REACTIVE';
                const key = this._makeKey(item.provider, role, item.model);
                const cooldownUntil = (item.cooldownUntil && item.cooldownUntil > now) ? item.cooldownUntil : 0;
                const recentOutcomes = Array.isArray(item.recentOutcomes)
                    ? item.recentOutcomes.slice(-RECENT_WINDOW_SIZE).map(v => (v ? 1 : 0))
                    : [];
                this.entries.set(key, {
                    key,
                    provider: item.provider,
                    role,
                    model: item.model,
                    score: clamp(Number(item.score ?? 80)),
                    baseScore: clamp(Number(item.baseScore ?? 80)),
                    inPool: item.inPool !== false,
                    successes: Number(item.successes || 0),
                    failures: Number(item.failures || 0),
                    jsonFailures: Number(item.jsonFailures || 0),
                    consecutiveFailures: Number(item.consecutiveFailures || 0),
                    recentOutcomes,
                    avgLatencyMs: Number(item.avgLatencyMs || 0),
                    lastLatencyMs: Number(item.lastLatencyMs || 0),
                    lastSuccessAt: Number(item.lastSuccessAt || 0),
                    lastFailureAt: Number(item.lastFailureAt || 0),
                    cooldownUntil,
                    lastError: item.lastError || null,
                    lastErrorKind: item.lastErrorKind || null,
                });
            }
        } catch {
            // Ignore malformed persisted file; start fresh
        }
    }

    _scheduleSave() {
        if (this._saveTimer) return;
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            this.flush();
        }, 800);
        this._saveTimer.unref?.();
    }

    _scheduleEmit() {
        if (this._emitTimer) return;
        this._emitTimer = setTimeout(() => {
            this._emitTimer = null;
            bus.emit('model:scores', this.getSnapshot());
        }, 250);
        this._emitTimer.unref?.();
    }

    flush() {
        try {
            const payload = {
                updatedAt: new Date().toISOString(),
                entries: Array.from(this.entries.values()),
            };
            fs.writeFileSync(this.filePath, JSON.stringify(payload, null, 2), 'utf-8');
        } catch {
            // Non-fatal persistence failure
        }
    }

    _resolveBaseScore(provider, role, model, fallbackTierIndex = 0) {
        const poolMap = this._rolePools.get(role);
        if (provider === 'nvidia' && poolMap && poolMap.has(model)) {
            return tierBaseScore(poolMap.get(model));
        }
        return tierBaseScore(fallbackTierIndex);
    }

    _ensureEntry(provider, role, model, tierIndex = 0) {
        const resolvedRole = role || 'REACTIVE';
        const key = this._makeKey(provider, resolvedRole, model);
        const expectedBase = this._resolveBaseScore(provider, resolvedRole, model, tierIndex);
        let entry = this.entries.get(key);
        if (!entry) {
            entry = {
                key,
                provider,
                role: resolvedRole,
                model,
                score: expectedBase,
                baseScore: expectedBase,
                inPool: true,
                successes: 0,
                failures: 0,
                jsonFailures: 0,
                consecutiveFailures: 0,
                recentOutcomes: [],
                avgLatencyMs: 0,
                lastLatencyMs: 0,
                lastSuccessAt: 0,
                lastFailureAt: 0,
                cooldownUntil: 0,
                lastError: null,
                lastErrorKind: null,
            };
            this.entries.set(key, entry);
        } else if (this._rolePools.get(resolvedRole)?.has(model) && provider === 'nvidia') {
            // Keep baseScore accurate even if an old persisted entry drifted
            entry.baseScore = expectedBase;
            entry.inPool = true;
        }
        return entry;
    }

    _computeWinRate(entry) {
        const lifetimeTotal = (entry.successes || 0) + (entry.failures || 0) + (entry.jsonFailures || 0);
        // Only prefer sliding recentOutcomes once it has >= 4 samples; otherwise use lifetime record
        if (Array.isArray(entry.recentOutcomes) && entry.recentOutcomes.length >= 4) {
            const wins = entry.recentOutcomes.reduce((a, b) => a + (b ? 1 : 0), 0);
            return wins / entry.recentOutcomes.length;
        }
        if (lifetimeTotal <= 0) return null;
        return (entry.successes || 0) / lifetimeTotal;
    }

    getEffectiveScore(entry, now = Date.now()) {
        if (!entry) return 80;
        let score = entry.score;
        if (score < entry.baseScore && now > (entry.cooldownUntil || 0) && entry.lastFailureAt > 0) {
            const recoveryStart = Math.max(entry.cooldownUntil || 0, entry.lastFailureAt);
            const intervals = Math.floor((now - recoveryStart) / RECOVERY_INTERVAL_MS);
            if (intervals > 0) {
                score = Math.min(entry.baseScore, score + intervals * RECOVERY_STEP);
            }
        }
        // Always blend with win rate once >= 4 total calls exist (even for older persisted entries)
        const totalCalls = (entry.successes || 0) + (entry.failures || 0) + (entry.jsonFailures || 0);
        if (totalCalls >= 4 || (entry.recentOutcomes?.length || 0) >= 4) {
            const winRate = this._computeWinRate(entry);
            if (winRate !== null) {
                const reliabilityScore = winRate * 100;
                score = score * 0.65 + reliabilityScore * 0.35;
            }
        }
        return clamp(Math.round(score * 10) / 10);
    }

    recordSuccess(provider, role, model, latencyMs = 0, tierIndex = 0) {
        const entry = this._ensureEntry(provider, role, model, tierIndex);
        const now = Date.now();
        const recovered = this.getEffectiveScore(entry, now);
        const speedBonus = latencyMs > 0 && latencyMs < 3_000 ? 2 : 0;
        entry.score = clamp(recovered + 5 + speedBonus);
        entry.successes += 1;
        entry.consecutiveFailures = 0;
        entry.cooldownUntil = 0;
        entry.lastSuccessAt = now;
        entry.lastError = null;
        entry.lastErrorKind = null;
        if (!Array.isArray(entry.recentOutcomes)) entry.recentOutcomes = [];
        entry.recentOutcomes.push(1);
        if (entry.recentOutcomes.length > RECENT_WINDOW_SIZE) entry.recentOutcomes.shift();
        if (latencyMs > 0) {
            entry.lastLatencyMs = Math.round(latencyMs);
            entry.avgLatencyMs = entry.avgLatencyMs > 0
                ? Math.round(entry.avgLatencyMs * 0.7 + latencyMs * 0.3)
                : Math.round(latencyMs);
        }
        this._scheduleSave();
        this._scheduleEmit();
        return entry;
    }

    recordFailure(provider, role, model, error, meta = {}, tierIndex = 0) {
        const entry = this._ensureEntry(provider, role, model, tierIndex);
        const cls = classifyModelError(error, { ...meta, consecutiveFailures: entry.consecutiveFailures });
        if (cls.kind === 'ignored') {
            return { entry, classification: cls };
        }
        const now = Date.now();
        const currentEffective = this.getEffectiveScore(entry, now);
        entry.score = clamp(currentEffective - cls.penalty);
        if (cls.kind === 'json') {
            entry.jsonFailures += 1;
        } else {
            entry.failures += 1;
        }
        entry.consecutiveFailures += 1;
        entry.lastFailureAt = now;
        entry.lastError = String(error || cls.reason).slice(0, 180);
        entry.lastErrorKind = cls.kind;
        if (!Array.isArray(entry.recentOutcomes)) entry.recentOutcomes = [];
        entry.recentOutcomes.push(0);
        if (entry.recentOutcomes.length > RECENT_WINDOW_SIZE) entry.recentOutcomes.shift();
        if (cls.cooldownMs > 0) {
            entry.cooldownUntil = now + cls.cooldownMs;
        }
        this._scheduleSave();
        this._scheduleEmit();
        return { entry, classification: cls };
    }

    /**
     * Ranks candidates using health score, cooldown state, provider preference,
     * and rolling latency. Preserves each candidate's original pool tierIndex.
     */
    rankCandidates(candidates = [], role = 'REACTIVE', preferredProvider = null, preferredModel = null) {
        if (!Array.isArray(candidates) || candidates.length <= 1) {
            return candidates.map((c, idx) => ({ ...c, tierIndex: c.tierIndex ?? idx }));
        }
        const now = Date.now();
        const primaryProv = preferredProvider || candidates[0]?.provider;

        const decorated = candidates.map((c, idx) => {
            const tierIndex = c.tierIndex ?? idx;
            const key = this._makeKey(c.provider, role, c.model);
            const entry = this.entries.get(key);
            const base = entry ? entry.baseScore : this._resolveBaseScore(c.provider, role, c.model, tierIndex);
            const effectiveScore = entry ? this.getEffectiveScore(entry, now) : base;
            const cooldownUntil = entry?.cooldownUntil || 0;
            const isCoolingDown = cooldownUntil > now;
            const latencyPenalty = entry?.avgLatencyMs ? Math.min(6, entry.avgLatencyMs / 3500) : 0;
            const rankScore = effectiveScore - latencyPenalty;
            const providerRank = c.provider === primaryProv ? 0 : 1;
            return { candidate: { ...c, tierIndex }, idx, isCoolingDown, cooldownUntil, rankScore, providerRank };
        });

        decorated.sort((a, b) => {
            // Healthy always before cooling down (allows healthy fallback provider to leapfrog broken primary)
            if (a.isCoolingDown !== b.isCoolingDown) return a.isCoolingDown ? 1 : -1;
            if (!a.isCoolingDown) {
                if (a.providerRank !== b.providerRank) return a.providerRank - b.providerRank;
                const aPreferred = a.candidate.model === preferredModel;
                const bPreferred = b.candidate.model === preferredModel;
                if (aPreferred !== bPreferred) return aPreferred ? -1 : 1;
                if (Math.abs(b.rankScore - a.rankScore) > 0.01) return b.rankScore - a.rankScore;
                return a.idx - b.idx;
            }
            // Both cooling down: try soonest-to-recover first, then higher score
            if (a.cooldownUntil !== b.cooldownUntil) return a.cooldownUntil - b.cooldownUntil;
            return b.rankScore - a.rankScore;
        });

        return decorated.map(d => d.candidate);
    }

    getSnapshot({ includeRetired = true } = {}) {
        const now = Date.now();
        const scores = Array.from(this.entries.values())
            .filter(e => includeRetired || e.inPool !== false)
            .map(e => {
                const effectiveScore = this.getEffectiveScore(e, now);
                const cooldownRemainingSec = e.cooldownUntil > now
                    ? Math.ceil((e.cooldownUntil - now) / 1000)
                    : 0;
                const winRate = this._computeWinRate(e);
                let status = 'healthy';
                if (e.inPool === false) status = 'retired';
                else if (cooldownRemainingSec > 0) status = 'cooldown';
                else if (effectiveScore < 60) status = 'degraded';
                else if (effectiveScore < e.baseScore - 5) status = 'recovering';

                return {
                    provider: e.provider,
                    role: e.role,
                    model: e.model,
                    score: effectiveScore,
                    baseScore: e.baseScore,
                    inPool: e.inPool !== false,
                    successes: e.successes,
                    failures: e.failures,
                    jsonFailures: e.jsonFailures,
                    consecutiveFailures: e.consecutiveFailures,
                    winRate: winRate !== null ? Math.round(winRate * 100) : null,
                    avgLatencyMs: e.avgLatencyMs,
                    lastLatencyMs: e.lastLatencyMs,
                    lastSuccessAt: e.lastSuccessAt,
                    lastFailureAt: e.lastFailureAt,
                    cooldownRemainingSec,
                    lastError: e.lastError,
                    lastErrorKind: e.lastErrorKind,
                    status,
                };
            });

        scores.sort((a, b) => {
            if (a.role !== b.role) return a.role.localeCompare(b.role);
            if ((a.inPool !== false) !== (b.inPool !== false)) return a.inPool !== false ? -1 : 1;
            if ((a.cooldownRemainingSec > 0) !== (b.cooldownRemainingSec > 0)) {
                return a.cooldownRemainingSec > 0 ? 1 : -1;
            }
            return b.score - a.score;
        });

        return { scores, updatedAt: new Date(now).toISOString() };
    }

    pruneRetired() {
        for (const [key, entry] of Array.from(this.entries.entries())) {
            if (entry.inPool === false) this.entries.delete(key);
        }
        this.flush();
        bus.emit('model:scores', this.getSnapshot());
    }

    reset() {
        this.entries.clear();
        try {
            if (fs.existsSync(this.filePath)) fs.unlinkSync(this.filePath);
        } catch {}
        bus.emit('model:scores', this.getSnapshot());
    }
}

export const modelScoreManager = new ModelScoreManager();
export default modelScoreManager;
