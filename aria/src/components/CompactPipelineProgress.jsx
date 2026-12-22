import { MessageSquare, Database, GitBranch, Cpu, Eye, Send } from './animated-icons/lucide';

const stages = [
    { id: 'input', label: 'Receiving prompt', icon: MessageSquare },
    { id: 'context', label: 'Preparing context', icon: Database },
    { id: 'router', label: 'Thinking', icon: GitBranch },
    { id: 'exec', label: 'Processing', icon: Cpu },
    { id: 'reflect', label: 'Reviewing', icon: Eye },
    { id: 'output', label: 'Responding', icon: Send },
];

export default function CompactPipelineProgress({ pipelineState }) {
    if (!pipelineState) return null;

    const activeStage = stages.find(stage => pipelineState[stage.id]?.status === 'active') || stages[0];
    const ActiveIcon = activeStage.icon;

    return (
        <div className="chat-current-step" role="status" aria-live="polite">
            <ActiveIcon size={17} active animate />
            <span>{activeStage.label}</span>
        </div>
    );
}
