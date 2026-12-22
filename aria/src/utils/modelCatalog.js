export function rankModelsByReliability(models, scores, role) {
    const roleScores = new Map(
        (scores || [])
            .filter(score => score.role === role)
            .map(score => [`${score.provider}:${score.model}`, score])
    );
    const getScore = model => {
        const provider = model?.provider || (model?.format === 'nvidia-nim' ? 'nvidia' : 'ollama');
        return roleScores.get(`${provider}:${model?.name || model}`) || null;
    };
    const entries = (models || []).map((model, index) => ({ model, index, score: getScore(model) }));

    entries.sort((a, b) => {
        const aCooling = (a.score?.cooldownRemainingSec || 0) > 0;
        const bCooling = (b.score?.cooldownRemainingSec || 0) > 0;
        if (aCooling !== bCooling) return aCooling ? 1 : -1;

        const aHasSuccess = (a.score?.successes || 0) > 0;
        const bHasSuccess = (b.score?.successes || 0) > 0;
        if (aHasSuccess !== bHasSuccess) return aHasSuccess ? -1 : 1;
        const aScore = Number.isFinite(a.score?.score) ? a.score.score : 0;
        const bScore = Number.isFinite(b.score?.score) ? b.score.score : 0;
        if (aHasSuccess && bHasSuccess && aScore !== bScore) {
            return bScore - aScore;
        }

        const aOnlyFailed = Boolean(a.score && !aHasSuccess);
        const bOnlyFailed = Boolean(b.score && !bHasSuccess);
        if (aOnlyFailed !== bOnlyFailed) return aOnlyFailed ? 1 : -1;
        if (aOnlyFailed && bOnlyFailed && aScore !== bScore) {
            return bScore - aScore;
        }
        return a.index - b.index;
    });

    return entries.map(entry => entry.model);
}
