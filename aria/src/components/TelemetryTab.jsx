import { Network, Shield, Activity, AlertTriangle, CheckCircle2, Gauge, RotateCcw, Clock, X } from './animated-icons/lucide';
import PipelineVisualizer from './PipelineVisualizer';
import { getRecordedSuccessfulModelRtt } from '../utils/modelTelemetry';

function TelemetryTab({ pipelineState, connected, workspaceDir, installedModels = [], profile = {}, modelScores = { scores: [] }, triggers = [], wsRef }) {
    const recordedModelRtt = getRecordedSuccessfulModelRtt(modelScores?.scores);

    const isInstalled = (modelName) => {
        if (!modelName) return false;
        return installedModels.some(m => {
            const mName = typeof m === 'string' ? m : m.name;
            return mName === modelName || mName.split(':')[0] === modelName.split(':')[0];
        });
    };

    const formatSize = (bytes) => {
        if (!bytes) return isCloudProvider ? 'Cloud API (Hosted)' : '0.00 GB';
        const gb = bytes / (1024 * 1024 * 1024);
        return `${gb.toFixed(2)} GB`;
    };

    const isCloudProvider = installedModels.some(m => typeof m === 'object' && m?.format === 'nvidia-nim');
    const routerModel = profile?.agent_models?.ROUTER || 'poolside/laguna-xs-2.1';
    const reactiveModel = profile?.agent_models?.REACTIVE || 'nvidia/nemotron-3.5-lightning-30b-a3b';
    const complexModel = profile?.agent_models?.COMPLEX || 'qwen/qwen4-35b-a3b';
    const verifyModel = profile?.agent_models?.VERIFY || 'qwen/qwen4-35b-a3b';

    // Calculate sum of active models file sizes if they are installed
    const activeModels = [routerModel, reactiveModel, complexModel, verifyModel];
    let totalActiveSize = 0;
    installedModels.forEach(m => {
        const mName = typeof m === 'string' ? m : m.name;
        const mSize = typeof m === 'string' ? 0 : (m.size || 0);
        if (activeModels.includes(mName) || activeModels.some(am => am.split(':')[0] === mName.split(':')[0])) {
            totalActiveSize += mSize;
        }
    });

    return (
        <div className="workbench-telemetry-layout">
            <div className="telemetry-top-row">
                <PipelineVisualizer pipelineState={pipelineState} />
            </div>

            <div className="telemetry-details-grid">
                {/* Active Websocket Status Card */}
                <div className="system-status-card">
                    <h3 className="section-title"><Network size={16} /> Active Websocket Status</h3>
                    <div className="topology-list">
                        <div className="topology-item">
                            <span className="topo-label">WebSocket Host:</span>
                            <span className="topo-value">ws://localhost:4200</span>
                        </div>
                        <div className="topology-item">
                            <span className="topo-label">Client Handshake:</span>
                            <span className="topo-value text-green">101 Switching Protocols</span>
                        </div>
                        <div className="topology-item">
                            <span className="topo-label">Status Connection:</span>
                            <span className={`topo-value ${connected ? 'text-green' : 'text-red'}`}>
                                {connected ? 'CONNECTED (LIVE)' : 'OFFLINE (RECONNECTING)'}
                            </span>
                        </div>
                        <div className="topology-item">
                            <span className="topo-label">Workspace Folder:</span>
                            <span className="topo-value" title={workspaceDir}>{workspaceDir || 'Loading...'}</span>
                        </div>
                    </div>
                </div>

                {/* Agent Role Mappings Card */}
                <div className="system-status-card">
                    <h3 className="section-title"><Shield size={16} /> Active Agent Model Mappings</h3>
                    <div className="topology-list">
                        <div className="topology-item">
                            <span className="topo-label">Router Model:</span>
                            <div className="topo-mapping-value">
                                <span className="mapping-model-name">{routerModel}</span>
                                {isInstalled(routerModel) ? (
                                    <span className="telemetry-badge active"><CheckCircle2 size={10} /> Active</span>
                                ) : (
                                    <span className="telemetry-badge fallback"><AlertTriangle size={10} /> Fallback</span>
                                )}
                            </div>
                        </div>
                        <div className="topology-item">
                            <span className="topo-label">Reactive Model:</span>
                            <div className="topo-mapping-value">
                                <span className="mapping-model-name">{reactiveModel}</span>
                                {isInstalled(reactiveModel) ? (
                                    <span className="telemetry-badge active"><CheckCircle2 size={10} /> Active</span>
                                ) : (
                                    <span className="telemetry-badge fallback"><AlertTriangle size={10} /> Fallback</span>
                                )}
                            </div>
                        </div>
                        <div className="topology-item">
                            <span className="topo-label">Complex Planner:</span>
                            <div className="topo-mapping-value">
                                <span className="mapping-model-name">{complexModel}</span>
                                {isInstalled(complexModel) ? (
                                    <span className="telemetry-badge active"><CheckCircle2 size={10} /> Active</span>
                                ) : (
                                    <span className="telemetry-badge fallback"><AlertTriangle size={10} /> Fallback</span>
                                )}
                            </div>
                        </div>
                        <div className="topology-item">
                            <span className="topo-label">Code Auditor:</span>
                            <div className="topo-mapping-value">
                                <span className="mapping-model-name">{verifyModel}</span>
                                {isInstalled(verifyModel) ? (
                                    <span className="telemetry-badge active"><CheckCircle2 size={10} /> Active</span>
                                ) : (
                                    <span className="telemetry-badge fallback"><AlertTriangle size={10} /> Fallback</span>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Model Provider Metrics Card */}
                <div className="system-status-card">
                    <h3 className="section-title"><Activity size={16} /> Model Provider Metrics</h3>
                    <div className="topology-list">
                        <div className="topology-item">
                            <span className="topo-label">Active Provider:</span>
                            <span className={`topo-value ${installedModels.length > 0 ? 'text-green' : 'text-yellow'}`}>
                                {installedModels.length > 0
                                    ? (isCloudProvider ? `NVIDIA NIM (${installedModels.length} models)` : `OLLAMA LOCAL (${installedModels.length} models)`)
                                    : 'NO MODELS DETECTED'}
                            </span>
                        </div>
                        <div className="topology-item">
                            <span className="topo-label">Successful Model RTT:</span>
                            <span className={`topo-value ${recordedModelRtt ? 'text-green' : ''}`}>
                                {recordedModelRtt ? `${recordedModelRtt} ms` : 'No successful calls yet'}
                            </span>
                        </div>
                        <div className="topology-item">
                            <span className="topo-label">Model Footprint:</span>
                            <span className="topo-value text-purple">{formatSize(totalActiveSize)}</span>
                        </div>
                        <div className="topology-item">
                            <span className="topo-label">Safe Paths Sandbox:</span>
                            <span className="topo-value text-green">Active (Isolation Enabled)</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Live Model Health Scoreboard */}
            <div className="system-status-card scoreboard-card">
                <div className="scoreboard-header">
                    <div>
                        <h3 className="section-title" style={{ marginBottom: '4px' }}>
                            <Gauge size={16} /> Model Health Scoreboard
                        </h3>
                        <p className="scoreboard-subtitle">
                            Higher scores run first. Failures apply weighted penalties &amp; cooldowns; healthy models recover automatically.
                        </p>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            className="scoreboard-reset-btn"
                            disabled={!connected || !(modelScores?.scores?.some(s => s.inPool === false))}
                            onClick={() => {
                                if (wsRef?.current?.readyState === WebSocket.OPEN) {
                                    wsRef.current.send(JSON.stringify({ type: 'telemetry:prune_retired' }));
                                }
                            }}
                        >
                            Clean Retired
                        </button>
                        <button
                            type="button"
                            className="scoreboard-reset-btn"
                            disabled={!connected || !(modelScores?.scores?.length)}
                            onClick={() => {
                                if (wsRef?.current?.readyState === WebSocket.OPEN) {
                                    wsRef.current.send(JSON.stringify({ type: 'telemetry:reset_scores' }));
                                }
                            }}
                        >
                            <RotateCcw size={13} /> Reset Scores
                        </button>
                    </div>
                </div>

                {(!modelScores?.scores || modelScores.scores.length === 0) ? (
                    <div className="scoreboard-empty">
                        No model execution scores recorded yet. Run a prompt to start adaptive health ranking.
                    </div>
                ) : (
                    <div className="scoreboard-table-wrap">
                        <table className="scoreboard-table">
                            <thead>
                                <tr>
                                    <th>Role</th>
                                    <th>Model</th>
                                    <th>Provider</th>
                                    <th>Score</th>
                                    <th>Win %</th>
                                    <th>W / F / JSON</th>
                                    <th>Avg RTT</th>
                                    <th>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {modelScores.scores.map((row) => (
                                    <tr key={`${row.provider}-${row.role}-${row.model}`} title={row.lastError || ''}>
                                        <td><span className="sb-role-pill">{row.role}</span></td>
                                        <td className="sb-model-cell" title={row.model}>{row.model}</td>
                                        <td><span className="sb-provider-tag">{row.provider}</span></td>
                                        <td>
                                            <div className="sb-score-cell">
                                                <div className="sb-score-bar-track">
                                                    <div
                                                        className={`sb-score-bar-fill status-${row.status}`}
                                                        style={{ width: `${Math.max(4, Math.min(100, row.score))}%` }}
                                                    />
                                                </div>
                                                <span className="sb-score-num">{Math.round(row.score)}</span>
                                            </div>
                                        </td>
                                        <td className="sb-mono-cell">
                                            {typeof row.winRate === 'number' ? `${row.winRate}%` : '—'}
                                        </td>
                                        <td className="sb-mono-cell">
                                            <span className="text-green">{row.successes}</span> /{' '}
                                            <span className={row.failures > 0 ? 'text-red' : ''}>{row.failures}</span> /{' '}
                                            <span className={row.jsonFailures > 0 ? 'text-yellow' : ''}>{row.jsonFailures}</span>
                                        </td>
                                        <td className="sb-mono-cell">
                                            {row.avgLatencyMs ? `${row.avgLatencyMs}ms` : '—'}
                                        </td>
                                        <td>
                                            <span className={`sb-status-pill status-${row.status}`}>
                                                {row.status === 'cooldown'
                                                    ? `Cooldown ${row.cooldownRemainingSec}s`
                                                    : row.status}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Scheduled Triggers & Condition Watchers */}
            <div className="system-status-card" style={{ marginTop: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '12px', flexWrap: 'wrap' }}>
                    <div>
                        <h3 className="section-title" style={{ margin: 0 }}>
                            <Clock size={16} /> Scheduled Triggers &amp; Condition Watchers
                        </h3>
                        <p className="sb-subtitle" style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                            Time delays, intervals, and condition watchers that wake Aria and execute actions automatically.
                        </p>
                    </div>
                    <button
                        type="button"
                        className="sb-refresh-btn"
                        disabled={!connected}
                        onClick={() => {
                            if (wsRef?.current?.readyState === 1) {
                                wsRef.current.send(JSON.stringify({ type: 'trigger:list' }));
                            }
                        }}
                    >
                        <RotateCcw size={13} /> Refresh
                    </button>
                </div>

                {(!triggers || triggers.length === 0) ? (
                    <div className="sb-empty-state">
                        No triggers armed yet. Try asking Aria: &ldquo;send me a notification after 10 sec&rdquo; or &ldquo;when notepad opens, notify me&rdquo;.
                    </div>
                ) : (
                    <div className="sb-table-wrap">
                        <table className="sb-table">
                            <thead>
                                <tr>
                                    <th>Label</th>
                                    <th>Kind</th>
                                    <th>Action</th>
                                    <th>Schedule / Condition</th>
                                    <th>Status</th>
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody>
                                {triggers.map((t) => {
                                    const etaSec = t.nextFireAt ? Math.max(0, Math.round((t.nextFireAt - Date.now()) / 1000)) : null;
                                    const scheduleDesc = t.kind === 'condition' && t.condition
                                        ? `${t.condition.type}(${t.condition.target})`
                                        : etaSec !== null && t.status === 'active'
                                            ? `in ${etaSec}s${t.intervalMs ? ` (every ${Math.round(t.intervalMs / 1000)}s)` : ''}`
                                            : t.delayMs
                                                ? `${Math.round(t.delayMs / 1000)}s`
                                                : '—';
                                    return (
                                        <tr key={t.id}>
                                            <td className="sb-model-cell" title={t.id}>{t.label}</td>
                                            <td><span className="sb-role-tag">{t.kind}</span></td>
                                            <td><span className="sb-provider-tag">{t.actionType}</span></td>
                                            <td className="sb-mono-cell">{scheduleDesc}</td>
                                            <td>
                                                <span className={`sb-status-pill status-${t.status === 'active' ? 'healthy' : t.status === 'cancelled' ? 'retired' : 'recovering'}`}>
                                                    {t.status}
                                                </span>
                                            </td>
                                            <td style={{ textAlign: 'right' }}>
                                                {t.status === 'active' && (
                                                    <button
                                                        type="button"
                                                        className="sb-refresh-btn"
                                                        disabled={!connected}
                                                        title="Cancel trigger"
                                                        onClick={() => {
                                                            if (wsRef?.current?.readyState === 1) {
                                                                wsRef.current.send(JSON.stringify({ type: 'trigger:cancel', triggerId: t.id }));
                                                            }
                                                        }}
                                                    >
                                                        <X size={12} /> Cancel
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}

export default TelemetryTab;
