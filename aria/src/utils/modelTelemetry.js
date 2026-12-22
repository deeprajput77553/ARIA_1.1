export function getRecordedSuccessfulModelRtt(scores = []) {
    const samples = scores.filter(row =>
        row.inPool !== false
        && Number(row.avgLatencyMs) > 0
        && Number(row.successes) > 0
    );
    const successfulCalls = samples.reduce((total, row) => total + Number(row.successes), 0);
    if (!successfulCalls) return null;

    const weightedLatency = samples.reduce(
        (total, row) => total + Number(row.avgLatencyMs) * Number(row.successes),
        0
    );
    return Math.round(weightedLatency / successfulCalls);
}
