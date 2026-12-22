import { useEffect, useRef, useState, useMemo } from 'react';
import { Terminal, Trash2, ChevronsDown, ChevronUp, Copy, Check, AlertTriangle, AlertCircle } from './animated-icons/lucide';
import { LogIcon, getLogMeta } from './LogIcon';

const FILTER_OPTIONS = [
    { id: 'all', label: 'All' },
    { id: 'stage', label: 'Stage' },
    { id: 'success', label: 'Success' },
    { id: 'warn', label: 'Warn' },
    { id: 'error', label: 'Error' },
];

function LogTerminal({ logs, setLogs }) {
    const [isOpen, setIsOpen] = useState(false);
    const [autoScroll, setAutoScroll] = useState(true);
    const [copied, setCopied] = useState(false);
    const [levelFilter, setLevelFilter] = useState('all');
    const terminalRef = useRef(null);

    const counts = useMemo(() => {
        const map = { all: logs.length, stage: 0, success: 0, warn: 0, error: 0 };
        for (const l of logs) {
            if (l.type === 'token') continue;
            const k = getLogMeta(l.level).key;
            if (k in map) map[k] += 1;
        }
        return map;
    }, [logs]);

    const filteredLogs = useMemo(() => {
        if (levelFilter === 'all') return logs;
        return logs.filter(l => l.type !== 'token' && getLogMeta(l.level).key === levelFilter);
    }, [logs, levelFilter]);

    useEffect(() => {
        if (autoScroll && terminalRef.current) {
            terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
        }
    }, [filteredLogs, autoScroll, isOpen]);

    const handleCopyLogs = async () => {
        if (!filteredLogs.length) return;
        const text = filteredLogs
            .map(l => (l.type === 'token' ? l.text : `[${l.time}] [${getLogMeta(l.level).label}] ${l.message}`))
            .join('\n');
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {}
    };

    return (
        <div className={`terminal-drawer ${isOpen ? 'open' : 'collapsed'}`}>
            <div className="terminal-header" onClick={() => setIsOpen(!isOpen)}>
                <span className="terminal-header-title">
                    <Terminal size={15} strokeWidth={2.2} />
                    <span>Developer Logs</span>
                    <span className="terminal-count-pill">{logs.length}</span>
                    {counts.warn > 0 && (
                        <span className="terminal-status-chip is-warn" title={`${counts.warn} warnings`}>
                            <AlertTriangle size={11} /> {counts.warn}
                        </span>
                    )}
                    {counts.error > 0 && (
                        <span className="terminal-status-chip is-error" title={`${counts.error} errors`}>
                            <AlertCircle size={11} /> {counts.error}
                        </span>
                    )}
                </span>
                <div className="terminal-header-controls" onClick={(e) => e.stopPropagation()}>
                    <button className="control-btn" title="Copy visible logs" onClick={handleCopyLogs} disabled={filteredLogs.length === 0}>
                        {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}
                    </button>
                    <button className="control-btn clear-btn" title="Clear logs" onClick={() => setLogs([])}>
                        <Trash2 size={13} /> Clear
                    </button>
                    <button className={`control-btn scroll-btn ${autoScroll ? 'active' : ''}`} title="Toggle Auto Scroll" onClick={() => setAutoScroll(!autoScroll)}>
                        <ChevronsDown size={13} /> Auto-Scroll
                    </button>
                    <button className="toggle-btn" onClick={() => setIsOpen(!isOpen)} aria-label={isOpen ? 'Collapse logs' : 'Expand logs'}>
                        <ChevronUp size={16} style={{ transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }} />
                    </button>
                </div>
            </div>

            {isOpen && (
                <>
                    <div className="terminal-filter-strip">
                        {FILTER_OPTIONS.map(opt => (
                            <button
                                key={opt.id}
                                type="button"
                                className={`terminal-filter-pill level-${opt.id} ${levelFilter === opt.id ? 'active' : ''}`}
                                onClick={() => setLevelFilter(opt.id)}
                            >
                                <span>{opt.label}</span>
                                <span className="tf-count">{counts[opt.id] || 0}</span>
                            </button>
                        ))}
                    </div>
                    <div className="terminal-body" ref={terminalRef}>
                        {filteredLogs.length === 0 ? (
                            <div className="terminal-empty-text">
                                {logs.length === 0
                                    ? 'No execution logs yet. Logs will stream in as tasks run.'
                                    : `No "${levelFilter}" log entries captured.`}
                            </div>
                        ) : (
                            filteredLogs.map((log) => {
                                if (log.type === 'token') {
                                    return <div key={log.id} className="log-line token">{log.text}</div>;
                                }

                                const { key, label } = getLogMeta(log.level);

                                return (
                                    <div key={log.id} className={`log-line row-${key}`}>
                                        <span className="log-time">{log.time}</span>
                                        <span className={`log-badge level-${key}`}>
                                            <LogIcon level={key} size={11} />
                                            <span>{label}</span>
                                        </span>
                                        <span className="log-content">{log.message}</span>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </>
            )}
        </div>
    );
}

export default LogTerminal;
