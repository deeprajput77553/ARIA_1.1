import { MessageSquare, Database, GitBranch, Cpu, Eye, Send } from './animated-icons/lucide';

const stages = [
    { id: 'input', label: 'Receiving prompt', icon: MessageSquare },
    { id: 'context', label: 'Preparing context', icon: Database },
    { id: 'router', label: 'Thinking', icon: GitBranch },
    { id: 'exec', label: 'Processing', icon: Cpu },
    { id: 'reflect', label: 'Reviewing', icon: Eye },
    { id: 'output', label: 'Responding', icon: Send },
];

export default function CompactPipelineProgress({ pipelineState, autoTag = null }) {
    if (!pipelineState) return null;

    const activeStage = stages.find(stage => pipelineState[stage.id]?.status === 'active') || stages[0];
    const ActiveIcon = activeStage.icon;
    const stageData = pipelineState[activeStage.id] || {};
    const phaseLabel = stageData.phase || activeStage.label;
    const rawDetail = String(stageData.detail || '').trim();
    const showDetail = Boolean(rawDetail && rawDetail !== '-' && rawDetail !== phaseLabel);
    const badge = stageData.badge && !['ACTIVE', 'IDLE', '-', 'DONE'].includes(String(stageData.badge).toUpperCase())
        ? String(stageData.badge).toUpperCase()
        : null;

    return (
        <div className="chat-current-step" role="status" aria-live="polite">
            <ActiveIcon size={16} active animate />
            <span className="chat-current-step-phase">{phaseLabel}</span>
            {badge && <span className="chat-current-step-badge">{badge}</span>}
            {(showDetail || autoTag) && (
                <span className="chat-current-step-detail" title={rawDetail || autoTag}>
                    · {showDetail ? rawDetail : autoTag}
                </span>
            )}
        </div>
    );
}
