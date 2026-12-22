const NON_CHAT_MODEL_PATTERN = /embed|nvclip|guard|safety|topic-control|gliner|video-detector|riva-translate|ising-calibration/i;

export function classifyNvidiaModelRole(id) {
    const low = id.toLowerCase();
    if (/embed|nvclip|arctic-embed/.test(low)) return 'embedding';
    if (/super-vl|omni|cosmos-reason|vlm|video-detector/.test(low)) return 'vision';
    if (/guard|pii|safety/.test(low)) return 'safety';
    if (/starcoder|coder|laguna/.test(low)) return 'coding';
    return 'chat';
}

export function isNvidiaChatModel(id) {
    return typeof id === 'string' && id.length > 0 && !NON_CHAT_MODEL_PATTERN.test(id);
}

export function createNvidiaModelEntries(response, catalogSource = 'api') {
    const ids = Array.isArray(response)
        ? response.map(model => typeof model === 'string' ? model : model?.id)
        : (Array.isArray(response?.data) ? response.data.map(model => model?.id) : []);
    return [...new Set(ids
        .filter(id => typeof id === 'string' && id.trim())
        .map(id => id.trim()))]
        .sort()
        .map(name => ({
            name,
            size: 0,
            format: 'nvidia-nim',
            provider: 'nvidia',
            parameterSize: classifyNvidiaModelRole(name),
            quantizationLevel: 'cloud-api',
            supportsChat: isNvidiaChatModel(name),
            catalogSource,
        }));
}

export function limitCandidatesByProvider(candidates, limits = {}) {
    const counts = new Map();
    return candidates.filter(candidate => {
        const limit = limits[candidate.provider];
        if (limit === undefined) return true;
        const count = counts.get(candidate.provider) || 0;
        if (count >= limit) return false;
        counts.set(candidate.provider, count + 1);
        return true;
    });
}
