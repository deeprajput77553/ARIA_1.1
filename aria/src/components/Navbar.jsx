import {
    Orbit,
    MessageSquare,
    Cpu,
    GitBranch,
    Settings,
    FolderOpen,
    Wifi,
    WifiOff,
    Eye,
    EyeOff,
    MousePointerClick,
    ShieldCheck,
    Zap,
    ChevronLeft,
} from './animated-icons/lucide';

function Navbar({
    activePage,
    setActivePage,
    connected,
    workspaceDir,
    visionStatus,
    onToggleVision,
    desktopStatus,
    onToggleDesktop,
    onTogglePermission,
    collapsed = false,
    onToggleCollapse,
}) {
    const requireConfirm = desktopStatus?.requireConfirmation !== false;
    const navItems = [
        { id: 'orb', label: 'Orb', Icon: Orbit },
        { id: 'chat', label: 'Messages', Icon: MessageSquare },
        { id: 'workbench', label: 'Workbench', Icon: Cpu },
        { id: 'history', label: 'Traces & History', Icon: GitBranch },
        { id: 'settings', label: 'Settings', Icon: Settings },
    ];

    const workspaceName = workspaceDir ? workspaceDir.split(/[\\/]/).pop() || workspaceDir : 'Not Set';

    return (
        <aside className={`navbar-sidebar${collapsed ? ' collapsed' : ''}`}>
            <div className="navbar-brand brand-image-mode">
                {collapsed ? (
                    <img src="/star.svg?v=4" alt="Aria" className="navbar-logo-compact" />
                ) : (
                    <img src="/aria_logo.svg" alt="Aria Logo" className="navbar-logo-image" />
                )}
                <button
                    type="button"
                    className="navbar-collapse-inline-btn"
                    onClick={() => {
                        window.playUISound?.('click');
                        onToggleCollapse?.();
                    }}
                    title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    aria-expanded={!collapsed}
                >
                    <ChevronLeft
                        size={14}
                        strokeWidth={2.3}
                        style={{ transform: collapsed ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.25s ease' }}
                    />
                </button>
            </div>

            <nav className="navbar-menu" aria-label="Main navigation">
                {navItems.map(({ id, label, Icon }) => {
                    const isActive = activePage === id;
                    return (
                        <button
                            key={id}
                            type="button"
                            className={`navbar-item ${isActive ? 'active' : ''}`}
                            aria-current={isActive ? 'page' : undefined}
                            title={collapsed ? label : undefined}
                            onClick={() => {
                                window.playUISound('click');
                                setActivePage(id);
                            }}
                        >
                            <span className="navbar-icon">
                                <Icon size={17} strokeWidth={isActive ? 2.2 : 1.8} />
                            </span>
                            {!collapsed && <span className="navbar-label">{label}</span>}
                        </button>
                    );
                })}
            </nav>

            <div className="navbar-footer">
                <div className="workspace-badge" title={workspaceDir ? `Workspace: ${workspaceDir}` : 'Workspace: Not Set'}>
                    {collapsed ? (
                        <span className="workspace-compact-icon">
                            <FolderOpen size={15} strokeWidth={2} />
                        </span>
                    ) : (
                        <>
                            <span className="workspace-badge-head">
                                <FolderOpen size={11} strokeWidth={2} />
                                <span className="badge-title">Workspace</span>
                            </span>
                            <span className="badge-value">{workspaceName}</span>
                        </>
                    )}
                </div>

                <div className="nav-controls-group">
                    <button
                        type="button"
                        onClick={onToggleVision}
                        disabled={!connected}
                        title={visionStatus?.enabled ? 'Screen Eyes: ON (click to turn OFF)' : 'Screen Eyes: OFF (click to turn ON)'}
                        className={`nav-toggle-btn ${visionStatus?.enabled ? 'is-on' : 'is-off'}`}
                    >
                        <span className="nav-toggle-left">
                            {visionStatus?.enabled ? <Eye size={14} strokeWidth={2} /> : <EyeOff size={14} strokeWidth={1.9} />}
                            {!collapsed && <span className="status-text">Screen Eyes</span>}
                        </span>
                        {!collapsed && <span className="nav-toggle-pill">{visionStatus?.enabled ? 'ON' : 'OFF'}</span>}
                    </button>

                    <button
                        type="button"
                        onClick={onToggleDesktop}
                        disabled={!connected}
                        title={desktopStatus?.enabled ? 'Control: ON (click to turn OFF)' : 'Control: OFF (click to allow clicking/typing/opening apps)'}
                        className={`nav-toggle-btn ${desktopStatus?.enabled ? 'is-on' : 'is-off'}`}
                    >
                        <span className="nav-toggle-left">
                            <MousePointerClick size={14} strokeWidth={2} />
                            {!collapsed && <span className="status-text">Control</span>}
                        </span>
                        {!collapsed && <span className="nav-toggle-pill">{desktopStatus?.enabled ? 'ON' : 'OFF'}</span>}
                    </button>

                    <button
                        type="button"
                        onClick={() => onTogglePermission?.()}
                        disabled={!connected}
                        title={requireConfirm ? 'Ask First (SAFE) — click for Run Direct' : 'Run Direct (AUTO) — click for Ask First'}
                        className={`nav-toggle-btn ${requireConfirm ? 'policy-ask' : 'policy-direct'}`}
                    >
                        <span className="nav-toggle-left">
                            {requireConfirm ? <ShieldCheck size={14} strokeWidth={2} /> : <Zap size={14} strokeWidth={2} />}
                            {!collapsed && <span className="status-text">{requireConfirm ? 'Ask First' : 'Run Direct'}</span>}
                        </span>
                        {!collapsed && <span className="nav-toggle-pill">{requireConfirm ? 'SAFE' : 'AUTO'}</span>}
                    </button>
                </div>

                <div
                    className={`nav-status-pill ${connected ? 'connected' : 'disconnected'}`}
                    title={connected ? 'Connected (Live)' : 'Reconnecting...'}
                >
                    <span className={`nav-status-dot ${connected ? 'live' : 'offline'}`} aria-hidden="true" />
                    {!collapsed && (
                        <>
                            {connected ? <Wifi size={12} strokeWidth={2} /> : <WifiOff size={12} strokeWidth={2} />}
                            <span className="status-text">{connected ? 'Connected (Live)' : 'Reconnecting...'}</span>
                        </>
                    )}
                </div>
            </div>
        </aside>
    );
}

export default Navbar;
