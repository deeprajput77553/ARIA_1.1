import { useState } from 'react';
import { Database, Blocks, Activity, ScrollText, X, Eye } from '../components/animated-icons/lucide';
import MemoryConsoleTab from '../components/MemoryConsoleTab';
import PluginWorkbenchTab from '../components/PluginWorkbenchTab';
import TelemetryTab from '../components/TelemetryTab';
import LiveLogsTab from '../components/LiveLogsTab';
import ScreenAwarenessTab from '../components/ScreenAwarenessTab';
import { getBackendHttpBase } from '../utils/backendUrl';

function WorkbenchPage({ pipelineState, connected, workspaceDir, profile, logs, wsRef, installedModels, visionStatus, desktopStatus, modelScores, triggers = [] }) {
    const [activeTab, setActiveTab] = useState('memory');
    const [generatedImgPath, setGeneratedImgPath] = useState(null);
    const [showZoomImage, setShowZoomImage] = useState(false);

    return (
        <div className="workbench-page-container">
            <header className="page-section-header">
                <div className="header-title-row">
                    <h2 className="page-title">Developer Studio & Workbench</h2>
                    <span className={`status-pill ${connected ? 'live' : 'offline'}`}>
                        {connected ? 'CONNECTED (LIVE)' : 'OFFLINE (RECONNECTING)'}
                    </span>
                </div>
                <p className="page-subtitle">AI memory database console, interactive plugin tester, pipeline monitoring, and diagnostic logs.</p>
            </header>

            {/* --- Workbench Tabs --- */}
            <div className="workbench-tab-row">
                <button
                    className={`workbench-tab ${activeTab === 'memory' ? 'active' : ''}`}
                    onClick={() => setActiveTab('memory')}
                >
                    <Database size={15} />
                    <span>AI Memory Console</span>
                    <span className="workbench-tab-count">{profile?.known_facts?.length || 0}</span>
                </button>
                <button
                    className={`workbench-tab ${activeTab === 'tools' ? 'active' : ''}`}
                    onClick={() => setActiveTab('tools')}
                >
                    <Blocks size={15} />
                    <span>Plugin Workbench</span>
                </button>
                <button
                    className={`workbench-tab ${activeTab === 'diagnostics' ? 'active' : ''}`}
                    onClick={() => setActiveTab('diagnostics')}
                >
                    <Activity size={15} />
                    <span>Telemetry & Pipeline</span>
                </button>
                <button
                    className={`workbench-tab ${activeTab === 'logs' ? 'active' : ''}`}
                    onClick={() => setActiveTab('logs')}
                >
                    <ScrollText size={15} />
                    <span>Live Logs</span>
                    <span className="workbench-tab-count">{logs.length}</span>
                </button>
                <button
                    className={`workbench-tab ${activeTab === 'vision' ? 'active' : ''}`}
                    onClick={() => setActiveTab('vision')}
                >
                    <Eye size={15} />
                    <span>Screen Awareness</span>
                    <span className={`nav-status-dot ${visionStatus?.enabled ? 'live' : 'offline'}`} aria-hidden="true" />
                </button>
            </div>

            {/* --- TAB PANELS --- */}
            <div className="workbench-content-viewport">
                {activeTab === 'memory' && (
                    <MemoryConsoleTab 
                        profile={profile} 
                        connected={connected} 
                        wsRef={wsRef} 
                    />
                )}

                {activeTab === 'tools' && (
                    <PluginWorkbenchTab 
                        connected={connected} 
                        wsRef={wsRef} 
                        profile={profile}
                        generatedImgPath={generatedImgPath}
                        setGeneratedImgPath={setGeneratedImgPath}
                        setShowZoomImage={setShowZoomImage}
                    />
                )}

                {activeTab === 'diagnostics' && (
                    <TelemetryTab 
                        pipelineState={pipelineState} 
                        connected={connected} 
                        workspaceDir={workspaceDir} 
                        installedModels={installedModels}
                        profile={profile}
                        modelScores={modelScores}
                        triggers={triggers}
                        wsRef={wsRef}
                    />
                )}

                {activeTab === 'logs' && (
                    <LiveLogsTab 
                        logs={logs} 
                    />
                )}

                {activeTab === 'vision' && (
                    <ScreenAwarenessTab
                        connected={connected}
                        wsRef={wsRef}
                        visionStatus={visionStatus}
                        desktopStatus={desktopStatus}
                    />
                )}
            </div>

            {/* --- ZOOM IMAGE MODAL OVERLAY --- */}
            {showZoomImage && generatedImgPath && (
                <div className="zoom-image-overlay" onClick={() => setShowZoomImage(false)}>
                    <div className="zoom-image-container" onClick={(e) => e.stopPropagation()}>
                        <button className="zoom-close-btn" onClick={() => setShowZoomImage(false)}>
                            <X size={20} />
                        </button>
                        <img
                            src={(() => {
                                if (generatedImgPath.startsWith('http://') || generatedImgPath.startsWith('https://') || generatedImgPath.startsWith('data:')) {
                                    return generatedImgPath;
                                }
                                const serverUrl = getBackendHttpBase();
                                return `${serverUrl}/workspace/${encodeURIComponent(generatedImgPath)}`;
                            })()}
                            alt="Visualizer zoom view"
                            className="zoomed-image"
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

export default WorkbenchPage;
