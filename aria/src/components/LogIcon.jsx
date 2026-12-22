import {
    Bug,
    Info,
    AlertTriangle,
    XCircle,
    Wrench,
    CheckCircle2,
    Layers,
    GitBranch,
} from './animated-icons/lucide';

export function getLogMeta(level = 'info') {
    const key = String(level || 'info').toLowerCase();
    switch (key) {
        case 'success':
            return { key: 'success', label: 'SUCCESS', Icon: CheckCircle2 };
        case 'warn':
        case 'warning':
            return { key: 'warn', label: 'WARN', Icon: AlertTriangle };
        case 'error':
            return { key: 'error', label: 'ERROR', Icon: XCircle };
        case 'fail':
            return { key: 'fail', label: 'FAIL', Icon: XCircle };
        case 'stage':
            return { key: 'stage', label: 'STAGE', Icon: Layers };
        case 'tool':
            return { key: 'tool', label: 'TOOL', Icon: Wrench };
        case 'trace':
            return { key: 'trace', label: 'TRACE', Icon: GitBranch };
        case 'debug':
            return { key: 'debug', label: 'DEBUG', Icon: Bug };
        case 'info':
        default:
            return { key: 'info', label: 'INFO', Icon: Info };
    }
}

export function LogIcon({ level = 'info', size = 12, strokeWidth = 2.2 }) {
    const { Icon } = getLogMeta(level);
    return <Icon size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}

export default LogIcon;
