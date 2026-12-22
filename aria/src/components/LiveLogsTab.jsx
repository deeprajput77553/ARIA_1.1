import { useState } from 'react';
import { Search, Terminal, Copy, Check, Info, AlertTriangle, Layers, Wrench } from './animated-icons/lucide';
import { LogIcon, getLogMeta } from './LogIcon';

function LiveLogsTab({ logs = [] }) {
    const [logFilter, setLogFilter] = useState('all');
    const [logSearch, setLogSearch] = useState('');
    const [copied, setCopied] = useState(false);

    const filteredLogs = logs.filter(l => {
        const lvl = String(l.level || 'info').toLowerCase();
        const matchesLevel = logFilter === 'all' ||
            (logFilter === 'info' && (lvl === 'info' || lvl === 'success')) ||
            (logFilter === 'error' && (lvl === 'error' || lvl === 'warn' || lvl === 'fail')) ||
            (logFilter === 'stage' && (lvl === 'debug' || lvl === 'stage' || lvl === 'trace')) ||
            (logFilter === 'tool' && lvl === 'tool');

        const matchesSearch = !logSearch ||
            String(l.message || '').toLowerCase().includes(logSearch.toLowerCase()) ||
            lvl.includes(logSearch.toLowerCase());

        return matchesLevel && matchesSearch;
    });

    const handleCopy = async () => {
        if (!filteredLogs.length) return;
        const text = filteredLogs
            .map(l => `[${l.time}] [${getLogMeta(l.level).label}] ${l.message}`)
            .join('\n');
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {}
    };

    return (
        <div className="workbench-logs-layout">
            <div className="logs-header-toolbar">
                <div className="search-bar">
                    <Search size={14} className="search-icon" />
                    <input
                        type="text"
                        className="search-input"
                        placeholder="Search logs contents..."
                        value={logSearch}
                        onChange={(e) => setLogSearch(e.target.value)}
                    />
                </div>
                <div className="logs-filters">
                    <button className={`log-filter-btn ${logFilter === 'all' ? 'active' : ''}`} onClick={() => setLogFilter('all')}>
                        All ({logs.length})
                    </button>
                    <button className={`log-filter-btn info ${logFilter === 'info' ? 'active' : ''}`} onClick={() => setLogFilter('info')}>
                        <Info size={12} /> Info
                    </button>
                    <button className={`log-filter-btn error ${logFilter === 'error' ? 'active' : ''}`} onClick={() => setLogFilter('error')}>
                        <AlertTriangle size={12} /> Warnings & Errors
                    </button>
                    <button className={`log-filter-btn stage ${logFilter === 'stage' ? 'active' : ''}`} onClick={() => setLogFilter('stage')}>
                        <Layers size={12} /> Stages
                    </button>
                    <button className={`log-filter-btn tool ${logFilter === 'tool' ? 'active' : ''}`} onClick={() => setLogFilter('tool')}>
                        <Wrench size={12} /> Tools
                    </button>
                    <button className="log-filter-btn copy-logs-btn" onClick={handleCopy} disabled={!filteredLogs.length} title="Copy filtered logs">
                        {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy'}
                    </button>
                </div>
            </div>

            <div className="logs-viewer-body">
                {filteredLogs.length === 0 ? (
                    <div className="logs-empty">
                        <Terminal size={32} className="text-slate" />
                        <span>No matching log outputs found.</span>
                    </div>
                ) : (
                    <div className="logs-scroller">
                        {filteredLogs.map((log) => {
                            const { key, label } = getLogMeta(log.level);
                            return (
                                <div key={log.id} className={`log-line-item level-${key}`}>
                                    <span className="log-time">{log.time}</span>
                                    <span className={`log-badge level-${key}`}>
                                        <LogIcon level={key} size={11} />
                                        <span>{label}</span>
                                    </span>
                                    <span className="log-text">{log.message}</span>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}

export default LiveLogsTab;
