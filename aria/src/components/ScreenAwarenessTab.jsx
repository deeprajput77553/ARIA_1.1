import { useState, useEffect } from 'react';
import { Eye, EyeOff, Camera, ScanText, Sparkles, Monitor, Search, AlertTriangle, CheckCircle2, Trash2, MousePointerClick, Layers } from './animated-icons/lucide';
import { getBackendHttpBase } from '../utils/backendUrl';

function ScreenAwarenessTab({ connected, wsRef, visionStatus, desktopStatus }) {
    const [enabled, setEnabled] = useState(!!visionStatus?.enabled);
    const [ctrlEnabled, setCtrlEnabled] = useState(!!desktopStatus?.enabled);
    const [requireConfirm, setRequireConfirm] = useState(desktopStatus?.requireConfirmation ?? true);
    const [uiaElements, setUiaElements] = useState([]);
    const [uiaTitle, setUiaTitle] = useState('');
    const [activeWindow, setActiveWindow] = useState(visionStatus?.latestWindow || null);
    const [screenshot, setScreenshot] = useState(visionStatus?.latestContext?.screenshot || null);
    const [ocr, setOcr] = useState(visionStatus?.latestContext?.ocr || null);
    const [vision, setVision] = useState(visionStatus?.latestContext?.vision || null);
    const [question, setQuestion] = useState('What is visible on my screen and are there any errors?');
    const [ocrSearch, setOcrSearch] = useState('');
    const [busy, setBusy] = useState('');
    const [errorMsg, setErrorMsg] = useState('');
    const [allowLocalOcr, setAllowLocalOcr] = useState(visionStatus?.allowLocalOcr ?? true);
    const [allowCloudOcr, setAllowCloudOcr] = useState(visionStatus?.allowCloudOcr ?? true);
    const [allowCloudVision, setAllowCloudVision] = useState(visionStatus?.allowCloudVision ?? true);
    const [captureMode, setCaptureMode] = useState(visionStatus?.captureMode || 'active_window');
    const [persistCaptures, setPersistCaptures] = useState(visionStatus?.persistCaptures ?? false);

    const apiBase = getBackendHttpBase();

    useEffect(() => {
        if (!desktopStatus) return;
        setCtrlEnabled(!!desktopStatus.enabled);
        if (typeof desktopStatus.requireConfirmation === 'boolean') {
            setRequireConfirm(desktopStatus.requireConfirmation);
        }
    }, [desktopStatus]);

    useEffect(() => {
        if (!visionStatus) return;
        setEnabled(!!visionStatus.enabled);
        if (typeof visionStatus.allowLocalOcr === 'boolean') setAllowLocalOcr(visionStatus.allowLocalOcr);
        if (typeof visionStatus.allowCloudOcr === 'boolean') setAllowCloudOcr(visionStatus.allowCloudOcr);
        if (typeof visionStatus.allowCloudVision === 'boolean') setAllowCloudVision(visionStatus.allowCloudVision);
        if (visionStatus.captureMode) setCaptureMode(visionStatus.captureMode);
        if (typeof visionStatus.persistCaptures === 'boolean') setPersistCaptures(visionStatus.persistCaptures);
        if (visionStatus.latestWindow) setActiveWindow(visionStatus.latestWindow);
        if (visionStatus.latestContext?.screenshot) setScreenshot(visionStatus.latestContext.screenshot);
        if (visionStatus.latestContext?.ocr) setOcr(visionStatus.latestContext.ocr);
        if (visionStatus.latestContext?.vision) setVision(visionStatus.latestContext.vision);
    }, [visionStatus]);

    useEffect(() => {
        const onWindow = (e) => {
            if (e.detail?.activeWindow) setActiveWindow(e.detail.activeWindow);
            setBusy('');
        };
        const onCapture = (e) => {
            if (e.detail?.screenshot) setScreenshot(e.detail.screenshot);
            if (e.detail?.activeWindow) setActiveWindow(e.detail.activeWindow);
            setErrorMsg('');
            setBusy('');
        };
        const onOcr = (e) => {
            if (e.detail?.screenshot) setScreenshot(e.detail.screenshot);
            if (e.detail?.activeWindow) setActiveWindow(e.detail.activeWindow);
            if (e.detail?.ocr) setOcr(e.detail.ocr);
            setErrorMsg('');
            setBusy('');
        };
        const onResult = (e) => {
            if (e.detail?.screenshot) setScreenshot(e.detail.screenshot);
            if (e.detail?.activeWindow) setActiveWindow(e.detail.activeWindow);
            if (e.detail?.ocr) setOcr(e.detail.ocr);
            if (e.detail?.vision) setVision(e.detail.vision);
            setErrorMsg('');
            setBusy('');
        };
        const onError = (e) => {
            setErrorMsg(e.detail?.error || 'Vision operation failed.');
            setBusy('');
        };
        const onStatus = (e) => {
            if (typeof e.detail?.enabled === 'boolean') setEnabled(e.detail.enabled);
        };
        const onUia = (e) => {
            setUiaElements(e.detail?.elements || []);
            setUiaTitle(e.detail?.windowTitle || '');
            setBusy('');
        };
        const onDesktopErr = (e) => {
            setErrorMsg(e.detail?.error || 'Desktop action failed.');
            setBusy('');
        };

        window.addEventListener('vision:window', onWindow);
        window.addEventListener('vision:captured', onCapture);
        window.addEventListener('vision:ocr', onOcr);
        window.addEventListener('vision:result', onResult);
        window.addEventListener('vision:error', onError);
        window.addEventListener('vision:status', onStatus);
        window.addEventListener('desktop:uia_result', onUia);
        window.addEventListener('desktop:error', onDesktopErr);

        return () => {
            window.removeEventListener('vision:window', onWindow);
            window.removeEventListener('vision:captured', onCapture);
            window.removeEventListener('vision:ocr', onOcr);
            window.removeEventListener('vision:result', onResult);
            window.removeEventListener('vision:error', onError);
            window.removeEventListener('vision:status', onStatus);
            window.removeEventListener('desktop:uia_result', onUia);
            window.removeEventListener('desktop:error', onDesktopErr);
        };
    }, []);

    const send = (payload, busyLabel = '') => {
        if (!connected || !wsRef?.current) return;
        setErrorMsg('');
        if (busyLabel) setBusy(busyLabel);
        wsRef.current.send(JSON.stringify(payload));
    };

    const toggleAwareness = () => {
        if (enabled) {
            send({ type: 'vision:stop', deleteTemp: false });
        } else {
            send({
                type: 'vision:start',
                options: { allowLocalOcr, allowCloudOcr, allowCloudVision, captureMode, persistCaptures },
            });
        }
    };

    const filteredOcrLines = (ocr?.text || '')
        .split('\n')
        .filter(line => !ocrSearch.trim() || line.toLowerCase().includes(ocrSearch.toLowerCase()));

    const cardStyle = {
        background: 'rgba(11, 17, 34, 0.72)',
        border: '1px solid rgba(148, 163, 184, 0.16)',
        borderRadius: '14px',
        padding: '16px 18px',
        boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 10px 26px rgba(0, 0, 0, 0.28)',
        backdropFilter: 'blur(14px)',
    };

    const btnStyle = (accent = false) => ({
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '8px 14px',
        borderRadius: '9px',
        border: accent ? '1px solid rgba(0, 242, 254, 0.5)' : '1px solid rgba(148, 163, 184, 0.22)',
        background: accent ? 'linear-gradient(135deg, rgba(0, 242, 254, 0.18), rgba(56, 189, 248, 0.1))' : 'rgba(20, 29, 49, 0.78)',
        color: accent ? '#ecfeff' : '#e2e8f0',
        fontSize: '12.5px',
        fontWeight: 600,
        cursor: connected && !busy ? 'pointer' : 'not-allowed',
        opacity: connected && !busy ? 1 : 0.55,
        transition: 'all 0.16s ease',
    });

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '18px 20px 24px', height: '100%', overflowY: 'auto', boxSizing: 'border-box' }}>
            {/* Control Header */}
            {visionStatus?.vlmCircuit?.open && (
                <div style={{
                    background: 'rgba(245, 158, 11, 0.1)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    borderRadius: '10px',
                    padding: '10px 14px',
                    fontSize: '12.5px',
                    color: '#fcd34d',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                }}>
                    <AlertTriangle size={15} />
                    <span>
                        Cloud VLM safety-screening outage detected — circuit breaker active ({visionStatus.vlmCircuit.cooldownRemainingSec}s remaining). Using fast local WinOCR + text reasoning fallback instead of stalling.
                    </span>
                </div>
            )}
            <div style={{ ...cardStyle, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    {enabled ? <Eye size={20} color="#22d3ee" /> : <EyeOff size={20} color="#94a3b8" />}
                    <div>
                        <div style={{ fontWeight: 600, fontSize: '15px', color: '#f8fafc' }}>
                            Screen Awareness: <span style={{ color: enabled ? '#22d3ee' : '#94a3b8' }}>{enabled ? 'ON (Opt-In Active)' : 'OFF'}</span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                            Strictly opt-in. Sensitive apps & password/incognito titles are blocked automatically. Captures are temporary unless you choose to keep them.
                        </div>
                    </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button style={btnStyle(enabled)} onClick={toggleAwareness} disabled={!connected}>
                        {enabled ? <EyeOff size={14} /> : <Eye size={14} />}
                        {enabled ? 'Turn OFF' : 'Turn ON'}
                    </button>
                    {enabled && (
                        <button style={btnStyle(false)} onClick={() => send({ type: 'vision:stop', deleteTemp: true })} disabled={!connected}>
                            <Trash2 size={14} /> Stop & Clear Captures
                        </button>
                    )}
                </div>
            </div>

            <div style={{ ...cardStyle, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#cbd5e1' }}>
                    <input type="checkbox" checked={allowLocalOcr} onChange={(e) => {
                        const next = e.target.checked;
                        setAllowLocalOcr(next);
                        send({ type: 'vision:set_permissions', permissions: { allowLocalOcr: next } });
                    }} />
                    Local OCR
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#cbd5e1' }}>
                    <input type="checkbox" checked={allowCloudOcr} onChange={(e) => {
                        const next = e.target.checked;
                        setAllowCloudOcr(next);
                        send({ type: 'vision:set_permissions', permissions: { allowCloudOcr: next } });
                    }} />
                    Cloud OCR
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#cbd5e1' }}>
                    <input type="checkbox" checked={allowCloudVision} onChange={(e) => {
                        const next = e.target.checked;
                        setAllowCloudVision(next);
                        send({ type: 'vision:set_permissions', permissions: { allowCloudVision: next } });
                    }} />
                    Cloud Vision
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#cbd5e1' }}>
                    Capture
                    <select
                        className="form-input"
                        value={captureMode}
                        onChange={(e) => {
                            const next = e.target.value;
                            setCaptureMode(next);
                            send({ type: 'vision:set_permissions', permissions: { captureMode: next } });
                        }}
                        style={{ width: '150px', padding: '6px 8px' }}
                    >
                        <option value="active_window">Active window</option>
                        <option value="full_screen">Full screen</option>
                        <option value="monitor">Current monitor</option>
                    </select>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#cbd5e1' }}>
                    <input type="checkbox" checked={persistCaptures} onChange={(e) => {
                        const next = e.target.checked;
                        setPersistCaptures(next);
                        send({ type: 'vision:set_permissions', permissions: { persistCaptures: next } });
                    }} />
                    Keep captures in workspace
                </label>
            </div>

            {/* Desktop Control & UI Automation Header */}
            <div style={{ ...cardStyle, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <MousePointerClick size={20} color={ctrlEnabled ? '#4ade80' : '#94a3b8'} />
                    <div>
                        <div style={{ fontWeight: 600, fontSize: '15px', color: '#f8fafc' }}>
                            Desktop Control: <span style={{ color: ctrlEnabled ? '#4ade80' : '#94a3b8' }}>{ctrlEnabled ? 'ON (Mouse / Keys / Apps)' : 'OFF'}</span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                            Allows ARIA to open apps, click UI elements using OCR/UIA coordinates, type text, and scroll.
                        </div>
                    </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#cbd5e1', cursor: 'pointer' }}>
                        <input
                            type="checkbox"
                            checked={requireConfirm}
                            onChange={(e) => {
                                const next = e.target.checked;
                                setRequireConfirm(next);
                                send({ type: 'desktop:set_policy', policy: { requireConfirmation: next } });
                            }}
                        />
                        Require Confirmation
                    </label>
                    <button
                        style={btnStyle(ctrlEnabled)}
                        onClick={() => send(ctrlEnabled ? { type: 'desktop:disable' } : { type: 'desktop:enable', options: { requireConfirmation: requireConfirm } })}
                        disabled={!connected}
                    >
                        <MousePointerClick size={14} /> {ctrlEnabled ? 'Turn Control OFF' : 'Turn Control ON'}
                    </button>
                    <button style={btnStyle(false)} onClick={() => send({ type: 'desktop:uia' }, 'uia')} disabled={!connected || !!busy}>
                        <Layers size={14} /> Inspect UI Controls
                    </button>
                </div>
            </div>

            {uiaElements.length > 0 && (
                <div style={cardStyle}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                        <h3 className="section-title" style={{ margin: 0 }}><Layers size={16} /> Windows UI Automation Controls ({uiaElements.length})</h3>
                        <span style={{ fontSize: '12px', color: '#22d3ee' }}>{uiaTitle}</span>
                    </div>
                    <div style={{ maxHeight: '180px', overflowY: 'auto', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {uiaElements.map((el, i) => (
                            <span key={i} style={{ fontSize: '11px', padding: '4px 8px', borderRadius: '6px', background: 'rgba(30,41,59,0.85)', border: '1px solid rgba(148,163,184,0.2)', color: '#e2e8f0' }}>
                                <strong>{el.controlType}</strong>: {el.name || '(unnamed)'} <span style={{ color: '#38bdf8' }}>({el.centerX},{el.centerY})</span>
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* Action Bar */}
            <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    <button style={btnStyle(false)} onClick={() => send({ type: 'vision:window' }, 'window')} disabled={!connected || !!busy}>
                        <Monitor size={14} /> Analyze Active Window
                    </button>
                    <button style={btnStyle(false)} onClick={() => send({ type: 'vision:capture' }, 'capture')} disabled={!connected || !!busy}>
                        <Camera size={14} /> Capture Screenshot
                    </button>
                    <button style={btnStyle(false)} onClick={() => send({ type: 'vision:ocr' }, 'ocr')} disabled={!connected || !!busy}>
                        <ScanText size={14} /> Extract Text (OCR)
                    </button>
                    <button style={btnStyle(true)} onClick={() => send({ type: 'vision:analyze', question, includeVision: true }, 'analyze')} disabled={!connected || !!busy}>
                        <Sparkles size={14} /> Vision Analysis
                    </button>
                    {busy && <span style={{ fontSize: '12px', color: '#22d3ee', alignSelf: 'center' }}>Running {busy}...</span>}
                </div>
                <input
                    type="text"
                    className="form-input"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask a question about your screen (e.g. What's wrong with my code?)"
                />
                {errorMsg && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#f87171', fontSize: '13px' }}>
                        <AlertTriangle size={14} /> {errorMsg}
                    </div>
                )}
            </div>

            {/* Info Grid: Active Window + Last Capture */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
                <div style={cardStyle}>
                    <h3 className="section-title" style={{ marginBottom: '10px' }}><Monitor size={16} /> Current Application</h3>
                    {activeWindow ? (
                        <div style={{ fontSize: '13px', color: '#e2e8f0', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <div><strong>App:</strong> {activeWindow.application}</div>
                            <div><strong>Title:</strong> {activeWindow.title || '(untitled)'}</div>
                            <div><strong>PID:</strong> {activeWindow.pid ?? 'N/A'}</div>
                            <div><strong>Bounds:</strong> {activeWindow.bounds?.width || 0}×{activeWindow.bounds?.height || 0} at ({activeWindow.bounds?.x || 0}, {activeWindow.bounds?.y || 0})</div>
                        </div>
                    ) : (
                        <div style={{ fontSize: '13px', color: '#94a3b8' }}>No window detected yet. Click &quot;Analyze Active Window&quot;.</div>
                    )}
                </div>

                <div style={cardStyle}>
                    <h3 className="section-title" style={{ marginBottom: '10px' }}><Camera size={16} /> Last Capture</h3>
                    {screenshot ? (
                        <div style={{ fontSize: '13px', color: '#e2e8f0', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <div><strong>ID:</strong> {screenshot.id}</div>
                            <div><strong>Resolution:</strong> {screenshot.width}×{screenshot.height} (VLM: {screenshot.vlmWidth}×{screenshot.vlmHeight})</div>
                            <div><strong>Size:</strong> {Math.round((screenshot.sizeBytes || 0) / 1024)} KB PNG / {Math.round((screenshot.vlmSizeBytes || 0) / 1024)} KB JPG</div>
                            <div><strong>Time:</strong> {new Date(screenshot.timestamp).toLocaleTimeString()}</div>
                        </div>
                    ) : (
                        <div style={{ fontSize: '13px', color: '#94a3b8' }}>No screenshot captured yet.</div>
                    )}
                </div>
            </div>

            {/* Screenshot Preview */}
            {screenshot?.previewUrl && (
                <div style={cardStyle}>
                    <h3 className="section-title" style={{ marginBottom: '10px' }}><Camera size={16} /> Screenshot Preview</h3>
                    <img
                        src={`${apiBase}${screenshot.previewUrl}?t=${screenshot.timestamp}`}
                        alt="Latest screen capture"
                        style={{ width: '100%', maxHeight: '420px', objectFit: 'contain', borderRadius: '8px', border: '1px solid rgba(148,163,184,0.2)', background: '#020617' }}
                    />
                </div>
            )}

            {/* OCR + Vision Results */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
                <div style={cardStyle}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px' }}>
                        <h3 className="section-title" style={{ margin: 0 }}><ScanText size={16} /> Extracted Text (OCR)</h3>
                        {ocr?.provider && (
                            <span style={{ fontSize: '11px', color: '#22d3ee' }}>
                                {ocr.provider} · {ocr.elementCount || 0} words
                            </span>
                        )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                        <Search size={14} color="#94a3b8" />
                        <input
                            type="text"
                            className="form-input"
                            style={{ padding: '6px 10px', fontSize: '12px' }}
                            value={ocrSearch}
                            onChange={(e) => setOcrSearch(e.target.value)}
                            placeholder="Search extracted screen text..."
                        />
                    </div>
                    <pre style={{ margin: 0, maxHeight: '280px', overflowY: 'auto', whiteSpace: 'pre-wrap', fontSize: '12px', color: '#cbd5e1', background: 'rgba(2,6,23,0.65)', padding: '10px', borderRadius: '8px' }}>
                        {ocr?.text ? (filteredOcrLines.join('\n') || '(No matches for search query)') : 'No OCR text extracted yet.'}
                    </pre>
                </div>

                <div style={cardStyle}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px' }}>
                        <h3 className="section-title" style={{ margin: 0 }}><Sparkles size={16} /> Visual Analysis Results</h3>
                        {vision?.model && (
                            <span style={{ fontSize: '11px', color: vision.ok ? '#4ade80' : '#f87171', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                {vision.ok ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />} {vision.model}
                            </span>
                        )}
                    </div>
                    {vision ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px', color: '#e2e8f0' }}>
                            <div><strong>Summary:</strong> {vision.description}</div>
                            {vision.mode && (
                                <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                                    Provider: {vision.provider} ({vision.mode}){typeof vision.confidence === 'number' ? ` · Confidence: ${Math.round(vision.confidence * 100)}%` : ''}
                                </div>
                            )}
                            {vision.errorsVisible?.length > 0 && (
                                <div>
                                    <strong style={{ color: '#f87171' }}>Errors Visible:</strong>
                                    <ul style={{ margin: '4px 0 0 18px', color: '#fca5a5' }}>
                                        {vision.errorsVisible.map((err, i) => <li key={i}>{err}</li>)}
                                    </ul>
                                </div>
                            )}
                            {vision.detectedElements?.length > 0 && (
                                <div>
                                    <strong>Detected Elements:</strong>
                                    <ul style={{ margin: '4px 0 0 18px', color: '#cbd5e1' }}>
                                        {vision.detectedElements.map((el, i) => <li key={i}>{el}</li>)}
                                    </ul>
                                </div>
                            )}
                            {vision.suggestedAction && (
                                <div><strong>Suggested Action:</strong> {vision.suggestedAction}</div>
                            )}
                        </div>
                    ) : (
                        <div style={{ fontSize: '13px', color: '#94a3b8' }}>No visual analysis run yet. Click &quot;Vision Analysis&quot;.</div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default ScreenAwarenessTab;
