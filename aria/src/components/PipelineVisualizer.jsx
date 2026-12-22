import { useEffect, useState } from 'react';
import { MessageSquare, Database, GitBranch, Cpu, Eye, Send, Workflow, CheckCircle2, AlertCircle, Clock3, RotateCw, Wrench } from './animated-icons/lucide';

const stages = [
    { id: 'input', num: '01', title: 'Input', action: 'Receiving prompt', level: 'Receive', icon: MessageSquare },
    { id: 'context', num: '02', title: 'Context', action: 'Preparing context', level: 'Prepare', icon: Database },
    { id: 'router', num: '03', title: 'Router', action: 'Thinking', level: 'Decide', icon: GitBranch },
    { id: 'exec', num: '04', title: 'Execution', action: 'Processing', level: 'Act', icon: Cpu },
    { id: 'reflect', num: '05', title: 'Reflection', action: 'Reviewing', level: 'Review', icon: Eye },
    { id: 'output', num: '06', title: 'Output', action: 'Responding', level: 'Deliver', icon: Send }
];

function PipelineVisualizer({ pipelineState }) {
    const [now, setNow] = useState(Date.now());
    const running = pipelineState?.runStatus === 'running';

    useEffect(() => {
        if (!running) return undefined;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [running]);

    if (!pipelineState) return null;

    const completedStages = stages.filter(stage => pipelineState[stage.id]?.status === 'done').length;
    const activeStage = stages.some(stage => pipelineState[stage.id]?.status === 'active');
    const progress = pipelineState.runStatus === 'completed'
        ? 100
        : Math.round(((completedStages + (activeStage ? 0.45 : 0)) / stages.length) * 100);
    const startedAt = pipelineState.startedAt;
    const elapsedMs = startedAt ? Math.max(0, (pipelineState.completedAt || now) - startedAt) : 0;
    const elapsedLabel = elapsedMs < 60_000
        ? `${(elapsedMs / 1000).toFixed(1)}s`
        : `${Math.floor(elapsedMs / 60_000)}m ${Math.floor((elapsedMs % 60_000) / 1000)}s`;

    return (
        <div className="pipeline-container">
            <div className="pipeline-heading">
                <h3 className="pipeline-section-title">
                    <Workflow size={16} /> Current Pipeline Run
                </h3>
                <span className={`pipeline-run-status ${pipelineState.runStatus || 'idle'}`}>
                    <span className="pipeline-run-status-dot" />
                    {pipelineState.runStatus || 'idle'}
                </span>
            </div>
            <div className="pipeline-progress-summary">
                <div className="pipeline-progress-copy">
                    <span>{completedStages} / {stages.length} levels complete</span>
                    <span className="pipeline-elapsed"><Clock3 size={12} /> {elapsedLabel}</span>
                </div>
                <div
                    className="pipeline-progress-track"
                    role="progressbar"
                    aria-label="Pipeline progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress}
                >
                    <div className="pipeline-progress-fill" style={{ width: `${progress}%` }} />
                </div>
            </div>
            {pipelineState.execution && (
                <div className="pipeline-execution-summary">
                    <span><Cpu size={12} /> Mode: <strong>{pipelineState.execution.mode || '—'}</strong></span>
                    <span><Wrench size={12} /> Tools: <strong>{pipelineState.execution.toolsCompleted || 0}/{pipelineState.execution.toolsCalled || 0}</strong></span>
                    <span><RotateCw size={12} /> Retries: <strong>{pipelineState.execution.retries || 0}</strong></span>
                </div>
            )}
            <div className="pipeline-flow">
                {stages.map(stage => {
                    const data = pipelineState[stage.id] || { status: '', detail: '-', badge: '-' };
                    const status = data.status || 'idle';
                    const Icon = stage.icon;
                    return (
                        <div
                            key={stage.id}
                            className={`pipeline-stage-card ${status}`}
                            id={`stage-${stage.id}`}
                            aria-current={status === 'active' ? 'step' : undefined}
                            style={{ '--stage-index': stages.indexOf(stage) }}
                        >
                            <div className="stage-card-header">
                                <span className="stage-card-title-text">
                                    <span className="stage-num-chip">{stage.num}</span>
                                    <span className="stage-icon-wrap">
                                        <Icon size={15} active={status === 'active'} animate={status === 'active'} />
                                    </span>
                                    <span className="stage-name-group">
                                        <span>{stage.title}</span>
                                        <span className="stage-level-label">{stage.level} level</span>
                                    </span>
                                </span>
                                <span className={`stage-card-badge ${status}`}>
                                    {status === 'active' && <span className="stage-pulse-dot" />}
                                    {status === 'done' && <CheckCircle2 size={10} />}
                                    {status === 'error' && <AlertCircle size={10} />}
                                    <span>{data.badge || 'IDLE'}</span>
                                </span>
                            </div>
                            <div className="stage-card-detail" title={data.detail}>
                                {data.detail || '-'}
                            </div>
                            {data.phase && <div className="stage-phase-label">{data.phase}</div>}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

export default PipelineVisualizer;
