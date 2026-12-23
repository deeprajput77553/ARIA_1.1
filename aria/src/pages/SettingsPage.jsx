import { useState, useEffect } from 'react';
import {
    User, Folder, Download, ShieldAlert, CheckCircle, RefreshCw,
    Palette, Sparkles, Volume2, Cpu, AlertTriangle, Database,
    Eye, EyeOff, Globe, Monitor, ShieldCheck, ChevronDown, ChevronUp,
} from '../components/animated-icons/lucide';
import { rankModelsByReliability } from '../utils/modelCatalog.js';
import { getBackendHttpBase, isTauriRuntime } from '../utils/backendUrl';

const SETTINGS_TABS = [
    { id: 'general', label: 'General', Icon: Monitor },
    { id: 'providers', label: 'Providers & Keys', Icon: Globe },
    { id: 'models', label: 'Models', Icon: Cpu },
    { id: 'appearance', label: 'Appearance', Icon: Palette },
];

const ACCENT_SWATCHES = [
    { id: 'cyan', label: 'Midnight Cyan', primary: '#22d3ee', secondary: '#a855f7', rgb: '34, 211, 238' },
    { id: 'violet', label: 'Electric Violet', primary: '#818cf8', secondary: '#c084fc', rgb: '129, 140, 248' },
    { id: 'pink', label: 'Rose Pink', primary: '#ec4899', secondary: '#a855f7', rgb: '236, 72, 153' },
    { id: 'green', label: 'Emerald', primary: '#10b981', secondary: '#14b8a6', rgb: '16, 185, 129' },
    { id: 'orange', label: 'Amber', primary: '#f59e0b', secondary: '#f43f5e', rgb: '245, 158, 11' },
];

function SettingsPage({ profile, workspaceDir, wsRef, connected, installedModels = [], modelCatalogStatus = {}, modelScores = { scores: [] } }) {
    const [activeTab, setActiveTab] = useState('general');
    const [showCatalog, setShowCatalog] = useState(false);

    const [userName, setUserName] = useState(profile?.user_name || 'Deep Rajput');
    const [osName, setOsName] = useState(profile?.operating_system || 'Windows');
    const [workspacePath, setWorkspacePath] = useState(workspaceDir || '');
    const [modelToPull, setModelToPull] = useState('');
    const [pulling, setPulling] = useState(false);
    const [pullStatus, setPullStatus] = useState(null);
    const [profileSaved, setProfileSaved] = useState(false);
    const [workspaceSaved, setWorkspaceSaved] = useState(false);
    const [prefSaved, setPrefSaved] = useState(false);
    const [mappingsSaved, setMappingsSaved] = useState(false);

    // Multi-provider API keys & endpoints
    const [activeProvider, setActiveProvider] = useState('nvidia');
    const [nvidiaKey, setNvidiaKey] = useState('');
    const [openaiKey, setOpenaiKey] = useState('');
    const [openrouterKey, setOpenrouterKey] = useState('');
    const [groqKey, setGroqKey] = useState('');
    const [customBaseUrl, setCustomBaseUrl] = useState('');
    const [customApiKey, setCustomApiKey] = useState('');
    const [ollamaUrl, setOllamaUrl] = useState('http://127.0.0.1:11434/api/chat');
    const [keyStatusMap, setKeyStatusMap] = useState({});
    const [showKeys, setShowKeys] = useState(false);
    const [savingProviders, setSavingProviders] = useState(false);
    const [providerSaveMsg, setProviderSaveMsg] = useState('');
    const [providerSaveErr, setProviderSaveErr] = useState('');

    // Windows Desktop App preferences (Tauri only)
    const [inTauri] = useState(() => isTauriRuntime());
    const [autostart, setAutostart] = useState(false);
    const [closeToTray, setCloseToTray] = useState(true);
    const [packageIdentity, setPackageIdentity] = useState(false);
    const [winNotifAccess, setWinNotifAccess] = useState(null);
    const [desktopPrefMsg, setDesktopPrefMsg] = useState('');

    // Appearance & Voice
    const [themeMode, setThemeMode] = useState(profile?.preferences?.theme || 'dark');
    const [glowIntensity, setGlowIntensity] = useState(profile?.preferences?.glow || 'subtle');
    const [density, setDensity] = useState(profile?.preferences?.density || 'normal');
    const [interfaceFont, setInterfaceFont] = useState(profile?.preferences?.font || 'Plus Jakarta Sans');
    const [accentColor, setAccentColor] = useState(profile?.preferences?.accent || 'cyan');
    const [soundEffects, setSoundEffects] = useState(profile?.preferences?.soundEffects ?? false);
    const [voiceRate, setVoiceRate] = useState(profile?.preferences?.voiceRate ?? 1.0);
    const [voicePitch, setVoicePitch] = useState(profile?.preferences?.voicePitch ?? 1.0);
    const [taskNotifications, setTaskNotifications] = useState(profile?.preferences?.taskNotifications ?? false);
    const [taskSpeech, setTaskSpeech] = useState(profile?.preferences?.taskSpeech ?? false);
    const [defaultWindowsNotification, setDefaultWindowsNotification] = useState(
        profile?.preferences?.defaultWindowsNotification ?? true
    );
    const [notificationPermission, setNotificationPermission] = useState(() => (
        typeof window !== 'undefined' && 'Notification' in window
            ? window.Notification.permission
            : 'unsupported'
    ));
    const [refreshingModels, setRefreshingModels] = useState(false);
    const [refreshRequestId, setRefreshRequestId] = useState(null);
    const [modelRefreshError, setModelRefreshError] = useState('');

    // Model role mappings
    const [routerModel, setRouterModel] = useState(profile?.agent_models?.ROUTER || 'qwen/qwen4-35b-a3b');
    const [reactiveModel, setReactiveModel] = useState(profile?.agent_models?.REACTIVE || 'nvidia/nemotron-3.5-lightning-30b-a3b');
    const [complexModelName, setComplexModelName] = useState(profile?.agent_models?.COMPLEX || 'qwen/qwen4-35b-a3b');
    const [verifyModelName, setVerifyModelName] = useState(profile?.agent_models?.VERIFY || 'qwen/qwen4-35b-a3b');

    useEffect(() => {
        if (profile?.agent_models) {
            setTimeout(() => {
                setRouterModel(profile.agent_models.ROUTER || 'qwen/qwen4-35b-a3b');
                setReactiveModel(profile.agent_models.REACTIVE || 'nvidia/nemotron-3.5-lightning-30b-a3b');
                setComplexModelName(profile.agent_models.COMPLEX || 'qwen/qwen4-35b-a3b');
                setVerifyModelName(profile.agent_models.VERIFY || 'qwen/qwen4-35b-a3b');
            }, 0);
        }
    }, [profile]);

    useEffect(() => {
        const handleModelsRefreshed = (event) => {
            const result = event.detail || {};
            if (refreshRequestId && result.requestId !== refreshRequestId) return;
            if (!refreshRequestId && result.requestId) return;
            setRefreshingModels(false);
            setRefreshRequestId(null);
            setModelRefreshError(result.refreshError || '');
        };
        window.addEventListener('settings:models_refreshed', handleModelsRefreshed);
        return () => window.removeEventListener('settings:models_refreshed', handleModelsRefreshed);
    }, [refreshRequestId]);

    useEffect(() => {
        if (!profile?.preferences) return;
        const p = profile.preferences;
        setTimeout(() => {
            setThemeMode(p.theme || 'dark');
            setGlowIntensity(p.glow || 'subtle');
            setDensity(p.density || 'normal');
            setInterfaceFont(p.font || 'Plus Jakarta Sans');
            setAccentColor(p.accent || 'cyan');
            setSoundEffects(p.soundEffects ?? false);
            setVoiceRate(p.voiceRate ?? 1.0);
            setVoicePitch(p.voicePitch ?? 1.0);
            setTaskNotifications(p.taskNotifications ?? false);
            setTaskSpeech(p.taskSpeech ?? false);
            setDefaultWindowsNotification(p.defaultWindowsNotification ?? true);
        }, 0);
    }, [profile]);

    useEffect(() => {
        const root = document.documentElement;
        root.setAttribute('data-theme', themeMode || 'dark');
        root.setAttribute('data-accent', accentColor || 'cyan');
        root.setAttribute('data-glow', glowIntensity || 'subtle');
        root.setAttribute('data-density', density || 'normal');
        const font = interfaceFont || 'Plus Jakarta Sans';
        root.style.setProperty('--font-family-interface', font === 'JetBrains Mono' ? "'JetBrains Mono', monospace" : `'${font}', sans-serif`);
    }, [themeMode, accentColor, glowIntensity, density, interfaceFont]);

    useEffect(() => {
        const handlePullDone = (e) => {
            setPulling(false);
            setPullStatus(e.detail.success ? 'Model installed.' : `Pull failed: ${e.detail.error}`);
            setTimeout(() => setPullStatus(null), 5000);
        };
        window.addEventListener('settings:pull_done', handlePullDone);
        return () => window.removeEventListener('settings:pull_done', handlePullDone);
    }, []);

    useEffect(() => {
        if (!connected) return;
        fetch(`${getBackendHttpBase()}/api/settings/providers`, { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (!data) return;
                if (data.activeProvider) setActiveProvider(data.activeProvider);
                if (typeof data.customBaseUrl === 'string') setCustomBaseUrl(data.customBaseUrl);
                if (typeof data.ollamaUrl === 'string' && data.ollamaUrl) setOllamaUrl(data.ollamaUrl);
                if (data.keys) setKeyStatusMap(data.keys);
            })
            .catch(() => {});
    }, [connected]);

    useEffect(() => {
        if (!inTauri) return;
        import('@tauri-apps/api/core')
            .then(({ invoke }) => invoke('get_desktop_app_settings'))
            .then((res) => {
                if (!res) return;
                setAutostart(Boolean(res.autostart));
                setCloseToTray(res.closeToTray !== false);
                setPackageIdentity(Boolean(res.packageIdentity));
            })
            .catch(() => {});
    }, [inTauri]);

    const isInstalled = (modelName) => {
        if (!modelName) return false;
        return installedModels.some((m) => {
            const mName = typeof m === 'string' ? m : m.name;
            return mName === modelName || mName.split(':')[0] === modelName.split(':')[0];
        });
    };

    const getOptionsForRole = (currentValue, role) => {
        const chatModels = installedModels.filter((model) => typeof model === 'string' || model.supportsChat !== false);
        const names = rankModelsByReliability(chatModels, modelScores?.scores, role)
            .map((model) => (typeof model === 'string' ? model : model.name));
        if (currentValue && !names.includes(currentValue)) return [currentValue, ...names];
        return names.length > 0 ? names : [currentValue];
    };

    const getModelOptionLabel = (name, role) => {
        const model = installedModels.find((item) => (typeof item === 'string' ? item : item.name) === name);
        const provider = model?.provider || (name?.includes('/') ? 'nvidia' : 'ollama');
        const score = modelScores?.scores?.find((item) =>
            item.provider === provider && item.role === role && item.model === name
        );
        if ((score?.cooldownRemainingSec || 0) > 0) return `${name} (cooling down)`;
        if ((score?.successes || 0) > 0 && score.winRate != null) return `${name} (${score.winRate}%)`;
        return name;
    };

    const handleRefreshModels = () => {
        if (!connected || !wsRef?.current) return;
        const requestId = `${Date.now()}`;
        setRefreshingModels(true);
        setRefreshRequestId(requestId);
        setModelRefreshError('');
        try {
            wsRef.current.send(JSON.stringify({ type: 'settings:refresh_models', requestId }));
        } catch (error) {
            setRefreshingModels(false);
            setRefreshRequestId(null);
            setModelRefreshError(error instanceof Error ? error.message : String(error));
        }
    };

    const handleSaveGeneral = (e) => {
        e.preventDefault();
        if (!connected) return;
        wsRef.current.send(JSON.stringify({
            type: 'settings:update_profile',
            profile: {
                ...profile,
                user_name: userName,
                operating_system: osName,
                preferences: {
                    ...profile?.preferences,
                    voiceRate,
                    voicePitch,
                    taskNotifications,
                    taskSpeech,
                    defaultWindowsNotification,
                },
            },
        }));
        if (workspacePath.trim() && workspacePath !== workspaceDir) {
            wsRef.current.send(JSON.stringify({ type: 'settings:update_workspace', path: workspacePath }));
            setWorkspaceSaved(true);
            setTimeout(() => setWorkspaceSaved(false), 2500);
        }
        setProfileSaved(true);
        setTimeout(() => setProfileSaved(false), 2500);
    };

    const handleSaveAppearance = (e) => {
        e.preventDefault();
        if (!connected) return;
        wsRef.current.send(JSON.stringify({
            type: 'settings:update_profile',
            profile: {
                ...profile,
                preferences: {
                    ...profile?.preferences,
                    theme: themeMode,
                    glow: glowIntensity,
                    density,
                    font: interfaceFont,
                    accent: accentColor,
                    soundEffects,
                },
            },
        }));
        setPrefSaved(true);
        setTimeout(() => setPrefSaved(false), 2500);
    };

    const handleSaveProviders = async (e) => {
        e.preventDefault();
        setSavingProviders(true);
        setProviderSaveMsg('');
        setProviderSaveErr('');
        try {
            const payload = { activeProvider, customBaseUrl, ollamaUrl };
            if (nvidiaKey.trim()) payload.nvidiaKey = nvidiaKey.trim();
            if (openaiKey.trim()) payload.openaiKey = openaiKey.trim();
            if (openrouterKey.trim()) payload.openrouterKey = openrouterKey.trim();
            if (groqKey.trim()) payload.groqKey = groqKey.trim();
            if (customApiKey.trim()) payload.customApiKey = customApiKey.trim();

            const res = await fetch(`${getBackendHttpBase()}/api/settings/providers`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
            if (data.settings?.keys) setKeyStatusMap(data.settings.keys);
            setNvidiaKey('');
            setOpenaiKey('');
            setOpenrouterKey('');
            setGroqKey('');
            setCustomApiKey('');
            setProviderSaveMsg(`Saved (${data.installedCount ?? 0} models available)`);
            setTimeout(() => setProviderSaveMsg(''), 4000);
        } catch (err) {
            setProviderSaveErr(err instanceof Error ? err.message : String(err));
        } finally {
            setSavingProviders(false);
        }
    };

    const handleSaveModelMappings = (e) => {
        e.preventDefault();
        if (!connected) return;
        wsRef.current.send(JSON.stringify({
            type: 'settings:update_profile',
            profile: {
                ...profile,
                agent_models: {
                    ROUTER: routerModel,
                    REACTIVE: reactiveModel,
                    COMPLEX: complexModelName,
                    VERIFY: verifyModelName,
                },
            },
        }));
        setMappingsSaved(true);
        setTimeout(() => setMappingsSaved(false), 2500);
    };

    const handlePullModel = (e) => {
        e.preventDefault();
        if (!modelToPull.trim() || !connected) return;
        setPulling(true);
        setPullStatus(`Pulling ${modelToPull}...`);
        wsRef.current.send(JSON.stringify({ type: 'settings:pull_model', model: modelToPull }));
        setModelToPull('');
    };

    const updateWindowsAppSetting = async (patch) => {
        if (!inTauri) return;
        try {
            const { invoke } = await import('@tauri-apps/api/core');
            const updated = await invoke('set_desktop_app_settings', patch);
            setAutostart(Boolean(updated.autostart));
            setCloseToTray(updated.closeToTray !== false);
            setDesktopPrefMsg('Saved');
            setTimeout(() => setDesktopPrefMsg(''), 2000);
        } catch {
            // ignore outside desktop runtime
        }
    };

    const requestNotificationPermission = async () => {
        if (!('Notification' in window)) {
            setNotificationPermission('unsupported');
            return;
        }
        try {
            setNotificationPermission(await window.Notification.requestPermission());
        } catch {
            // ignore
        }
    };

    const catalogBadgeText = {
        api: `${installedModels.length} live models`,
        stale: `${installedModels.length} cached`,
        bundled: 'Bundled catalog',
        local: `${installedModels.length} local`,
        unavailable: 'Unavailable',
    }[modelCatalogStatus.source] || `${installedModels.length} models`;

    return (
        <div className="settings-page-container settings-clean-shell">
            {pulling && (
                <div className="glass-pulling-overlay">
                    <div className="overlay-content">
                        <RefreshCw className="spin" size={32} />
                        <h4>Downloading Ollama Model</h4>
                        <p>{pullStatus}</p>
                    </div>
                </div>
            )}

            <header className="settings-clean-header">
                <div>
                    <h2 className="page-title">Settings</h2>
                    <p className="page-subtitle">Keep it simple — configure only what you need.</p>
                </div>
                <nav className="settings-tab-bar" role="tablist" aria-label="Settings sections">
                    {SETTINGS_TABS.map(({ id, label, Icon }) => (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === id}
                            className={`settings-tab-btn ${activeTab === id ? 'active' : ''}`}
                            onClick={() => setActiveTab(id)}
                        >
                            <Icon size={14} />
                            <span>{label}</span>
                        </button>
                    ))}
                </nav>
            </header>

            <div className="settings-clean-body">
                {activeTab === 'general' && (
                    <div className="settings-stack">
                        <form onSubmit={handleSaveGeneral} className="settings-card-item">
                            <h3 className="settings-card-title"><User size={15} /> Profile &amp; Workspace</h3>
                            <div className="settings-form-grid-2">
                                <div className="form-group">
                                    <label className="form-label">Name</label>
                                    <input className="form-input" value={userName} onChange={(e) => setUserName(e.target.value)} required />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">System</label>
                                    <select className="form-input" value={osName} onChange={(e) => setOsName(e.target.value)}>
                                        <option value="Windows">Windows</option>
                                        <option value="Linux">Linux</option>
                                        <option value="macOS">macOS</option>
                                    </select>
                                </div>
                            </div>
                            <div className="form-group">
                                <label className="form-label"><Folder size={13} /> Workspace Folder</label>
                                <input className="form-input" value={workspacePath} onChange={(e) => setWorkspacePath(e.target.value)} />
                            </div>

                            <div className="settings-sub-divider" />

                            <h3 className="settings-card-title"><Volume2 size={15} /> Voice &amp; Alerts</h3>
                            <div className="settings-form-grid-2">
                                <div className="form-group">
                                    <label className="form-label">Speech Speed ({voiceRate}x)</label>
                                    <input type="range" min="0.8" max="1.8" step="0.1" className="form-range-input" value={voiceRate} onChange={(e) => setVoiceRate(parseFloat(e.target.value))} />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Speech Pitch ({voicePitch})</label>
                                    <input type="range" min="0.5" max="1.5" step="0.1" className="form-range-input" value={voicePitch} onChange={(e) => setVoicePitch(parseFloat(e.target.value))} />
                                </div>
                                <label className="settings-inline-switch">
                                    <span>Native Windows Toast Notifications</span>
                                    <input type="checkbox" checked={defaultWindowsNotification} onChange={(e) => setDefaultWindowsNotification(e.target.checked)} />
                                </label>
                                <label className="settings-inline-switch">
                                    <span>Spoken Task Completion Updates</span>
                                    <input type="checkbox" checked={taskSpeech} onChange={(e) => setTaskSpeech(e.target.checked)} />
                                </label>
                                <label className="settings-inline-switch">
                                    <span>Background Task Alerts ({notificationPermission})</span>
                                    <input
                                        type="checkbox"
                                        checked={taskNotifications}
                                        onChange={(e) => {
                                            setTaskNotifications(e.target.checked);
                                            if (e.target.checked && notificationPermission !== 'granted') requestNotificationPermission();
                                        }}
                                    />
                                </label>
                            </div>

                            <div className="settings-actions-row">
                                <button type="submit" className="save-settings-btn" disabled={!connected}>Save Changes</button>
                                {(profileSaved || workspaceSaved) && <span className="success-badge"><CheckCircle size={13} /> Saved</span>}
                            </div>
                        </form>

                        {inTauri && (
                            <div className="settings-card-item">
                                <h3 className="settings-card-title"><Monitor size={15} /> Windows App</h3>
                                <div className="settings-form-grid-2">
                                    <label className="settings-inline-switch">
                                        <span>Launch on Windows Startup</span>
                                        <input type="checkbox" checked={autostart} onChange={(e) => updateWindowsAppSetting({ autostart: e.target.checked })} />
                                    </label>
                                    <label className="settings-inline-switch">
                                        <span>Minimize to Tray on Close</span>
                                        <input type="checkbox" checked={closeToTray} onChange={(e) => updateWindowsAppSetting({ close_to_tray: e.target.checked })} />
                                    </label>
                                </div>
                                <div className="settings-actions-row">
                                    <button
                                        type="button"
                                        className="pull-recommended-btn"
                                        onClick={async () => {
                                            const { invoke } = await import('@tauri-apps/api/core');
                                            await invoke('toggle_mini_orb');
                                        }}
                                    >
                                        <Sparkles size={13} /> Toggle Mini-Orb
                                    </button>
                                    <button
                                        type="button"
                                        className="pull-recommended-btn"
                                        onClick={async () => {
                                            try {
                                                const { invoke } = await import('@tauri-apps/api/core');
                                                setWinNotifAccess(await invoke('get_windows_notifications', { limit: 1 }));
                                            } catch (err) {
                                                setWinNotifAccess({ available: false, reason: String(err) });
                                            }
                                        }}
                                    >
                                        {packageIdentity ? 'Check Notification Access' : 'Verify Identity'}
                                    </button>
                                    <button
                                        type="button"
                                        className="danger-action-btn"
                                        onClick={async () => {
                                            const { invoke } = await import('@tauri-apps/api/core');
                                            await invoke('quit_aria_app');
                                        }}
                                    >
                                        <ShieldCheck size={13} /> Quit Aria
                                    </button>
                                    {desktopPrefMsg && <span className="success-badge"><CheckCircle size={13} /> {desktopPrefMsg}</span>}
                                </div>
                                {winNotifAccess && (
                                    <p className={`form-help ${winNotifAccess.available ? 'text-green' : 'text-red'}`}>
                                        {winNotifAccess.available
                                            ? `Notification access enabled (${winNotifAccess.count ?? 0} recent external toast(s)).`
                                            : (winNotifAccess.reason || `Status: ${winNotifAccess.status || 'unavailable'}`)}
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {activeTab === 'providers' && (
                    <form onSubmit={handleSaveProviders} className="settings-card-item">
                        <h3 className="settings-card-title"><Globe size={15} /> AI Providers &amp; API Keys</h3>
                        <div className="settings-form-grid-2">
                            <div className="form-group">
                                <label className="form-label">Active Provider</label>
                                <select className="form-input" value={activeProvider} onChange={(e) => setActiveProvider(e.target.value)}>
                                    <option value="nvidia">NVIDIA NIM</option>
                                    <option value="openai">OpenAI</option>
                                    <option value="openrouter">OpenRouter</option>
                                    <option value="groq">Groq</option>
                                    <option value="custom">Custom OpenAI-Compatible</option>
                                </select>
                            </div>
                            <div className="form-group">
                                <label className="form-label">Local Ollama URL</label>
                                <input className="form-input" value={ollamaUrl} onChange={(e) => setOllamaUrl(e.target.value)} placeholder="http://127.0.0.1:11434/api/chat" />
                            </div>
                            <div className="form-group">
                                <label className="form-label">NVIDIA {keyStatusMap.nvidia?.configured ? `· ${keyStatusMap.nvidia.masked}` : '· not set'}</label>
                                <input type={showKeys ? 'text' : 'password'} className="form-input" value={nvidiaKey} onChange={(e) => setNvidiaKey(e.target.value)} placeholder="nvapi-..." />
                            </div>
                            <div className="form-group">
                                <label className="form-label">OpenAI {keyStatusMap.openai?.configured ? `· ${keyStatusMap.openai.masked}` : '· not set'}</label>
                                <input type={showKeys ? 'text' : 'password'} className="form-input" value={openaiKey} onChange={(e) => setOpenaiKey(e.target.value)} placeholder="sk-..." />
                            </div>
                            <div className="form-group">
                                <label className="form-label">OpenRouter {keyStatusMap.openrouter?.configured ? `· ${keyStatusMap.openrouter.masked}` : '· not set'}</label>
                                <input type={showKeys ? 'text' : 'password'} className="form-input" value={openrouterKey} onChange={(e) => setOpenrouterKey(e.target.value)} placeholder="sk-or-..." />
                            </div>
                            <div className="form-group">
                                <label className="form-label">Groq {keyStatusMap.groq?.configured ? `· ${keyStatusMap.groq.masked}` : '· not set'}</label>
                                <input type={showKeys ? 'text' : 'password'} className="form-input" value={groqKey} onChange={(e) => setGroqKey(e.target.value)} placeholder="gsk_..." />
                            </div>
                            {activeProvider === 'custom' && (
                                <>
                                    <div className="form-group">
                                        <label className="form-label">Custom Base URL</label>
                                        <input className="form-input" value={customBaseUrl} onChange={(e) => setCustomBaseUrl(e.target.value)} placeholder="http://localhost:1234/v1" />
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Custom Key {keyStatusMap.custom?.configured ? `· ${keyStatusMap.custom.masked}` : '(optional)'}</label>
                                        <input type={showKeys ? 'text' : 'password'} className="form-input" value={customApiKey} onChange={(e) => setCustomApiKey(e.target.value)} placeholder="Bearer key..." />
                                    </div>
                                </>
                            )}
                        </div>
                        <div className="settings-actions-row">
                            <button type="submit" className="save-settings-btn" disabled={!connected || savingProviders}>
                                {savingProviders ? 'Saving...' : 'Save & Refresh Models'}
                            </button>
                            <button type="button" className="pull-recommended-btn" onClick={() => setShowKeys((s) => !s)}>
                                {showKeys ? <><EyeOff size={13} /> Hide</> : <><Eye size={13} /> Reveal</>}
                            </button>
                            {providerSaveMsg && <span className="success-badge"><CheckCircle size={13} /> {providerSaveMsg}</span>}
                            {providerSaveErr && <span className="form-help text-red"><AlertTriangle size={13} /> {providerSaveErr}</span>}
                        </div>
                    </form>
                )}

                {activeTab === 'models' && (
                    <div className="settings-stack">
                        <form onSubmit={handleSaveModelMappings} className="settings-card-item">
                            <div className="model-catalog-heading">
                                <h3 className="settings-card-title"><Cpu size={15} /> Agent Role Models</h3>
                                <button type="button" className="pull-recommended-btn" onClick={handleRefreshModels} disabled={!connected || refreshingModels}>
                                    <RefreshCw className={refreshingModels ? 'spin' : ''} size={13} />
                                    <span>{refreshingModels ? 'Refreshing...' : catalogBadgeText}</span>
                                </button>
                            </div>
                            {modelRefreshError && <p className="form-help text-red">{modelRefreshError}</p>}

                            <div className="settings-form-grid-2">
                                {[
                                    { label: 'Router (fast intent)', value: routerModel, setter: setRouterModel, role: 'ROUTER' },
                                    { label: 'Chat / Reactive', value: reactiveModel, setter: setReactiveModel, role: 'REACTIVE' },
                                    { label: 'Planner / Complex', value: complexModelName, setter: setComplexModelName, role: 'COMPLEX' },
                                    { label: 'Verification', value: verifyModelName, setter: setVerifyModelName, role: 'VERIFY' },
                                ].map(({ label, value, setter, role }) => (
                                    <div key={role} className="form-group">
                                        <label className="form-label">
                                            {label} {isInstalled(value) ? '' : '· fallback active'}
                                        </label>
                                        <select className="form-input" value={value} onChange={(e) => setter(e.target.value)}>
                                            {getOptionsForRole(value, role).map((name) => (
                                                <option key={name} value={name}>{getModelOptionLabel(name, role)}</option>
                                            ))}
                                        </select>
                                    </div>
                                ))}
                            </div>

                            <div className="settings-actions-row">
                                <button type="submit" className="save-settings-btn" disabled={!connected}>Save Models</button>
                                {mappingsSaved && <span className="success-badge"><CheckCircle size={13} /> Updated</span>}
                            </div>
                        </form>

                        <div className="settings-card-item">
                            <form onSubmit={handlePullModel} className="settings-form">
                                <label className="form-label"><Download size={13} /> Pull Local Ollama Model</label>
                                <div className="input-with-button">
                                    <input
                                        className="form-input"
                                        placeholder="e.g. llama3.2:3b, qwen2.5-coder:7b"
                                        value={modelToPull}
                                        onChange={(e) => setModelToPull(e.target.value)}
                                        disabled={pulling}
                                    />
                                    <button type="submit" className="pull-recommended-btn" disabled={pulling || !modelToPull.trim() || !connected}>
                                        <Download size={13} /> Pull
                                    </button>
                                </div>
                            </form>

                            <div className="settings-sub-divider" />

                            <button
                                type="button"
                                className="settings-disclosure-btn"
                                onClick={() => setShowCatalog((v) => !v)}
                            >
                                <span><Database size={14} /> Installed &amp; API Models ({installedModels.length})</span>
                                {showCatalog ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                            </button>

                            {showCatalog && (
                                <div className="settings-compact-model-list">
                                    {installedModels.length === 0 ? (
                                        <p className="form-help">No models loaded yet. Add a provider key or start Ollama.</p>
                                    ) : (
                                        installedModels.map((model) => (
                                            <div key={model.name} className="settings-compact-model-row">
                                                <span className="model-card-name" title={model.name}>{model.name}</span>
                                                <span className="model-card-badge">{model.provider === 'nvidia' ? 'Cloud' : (model.parameterSize || 'Local')}</span>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {activeTab === 'appearance' && (
                    <div className="settings-stack">
                        <form onSubmit={handleSaveAppearance} className="settings-card-item">
                            <h3 className="settings-card-title"><Palette size={15} /> Appearance</h3>
                            <div className="settings-form-grid-2">
                                <div className="form-group">
                                    <label className="form-label">Theme</label>
                                    <select className="form-input" value={themeMode} onChange={(e) => setThemeMode(e.target.value)}>
                                        <option value="dark">Midnight Glass (Dark)</option>
                                        <option value="light">Light</option>
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Font</label>
                                    <select className="form-input" value={interfaceFont} onChange={(e) => setInterfaceFont(e.target.value)}>
                                        <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                                        <option value="Outfit">Outfit</option>
                                        <option value="JetBrains Mono">JetBrains Mono</option>
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Density</label>
                                    <select className="form-input" value={density} onChange={(e) => setDensity(e.target.value)}>
                                        <option value="normal">Comfortable</option>
                                        <option value="compact">Compact</option>
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Accent Glow</label>
                                    <select className="form-input" value={glowIntensity} onChange={(e) => setGlowIntensity(e.target.value)}>
                                        <option value="subtle">Subtle (Recommended)</option>
                                        <option value="normal">Normal</option>
                                        <option value="glowing">Vibrant</option>
                                    </select>
                                </div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Accent Color</label>
                                <div className="accent-swatch-grid" role="group" aria-label="Accent Color">
                                    {ACCENT_SWATCHES.map((swatch) => (
                                        <button
                                            key={swatch.id}
                                            type="button"
                                            className={`accent-swatch-btn ${accentColor === swatch.id ? 'active' : ''}`}
                                            style={{ '--swatch-rgb': swatch.rgb }}
                                            aria-pressed={accentColor === swatch.id}
                                            onClick={() => setAccentColor(swatch.id)}
                                        >
                                            <span className="accent-swatch-dot" style={{ background: `linear-gradient(135deg, ${swatch.primary}, ${swatch.secondary})` }} />
                                            <span>{swatch.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <label className="settings-inline-switch">
                                <span>Subtle UI Sound Effects</span>
                                <input type="checkbox" checked={soundEffects} onChange={(e) => setSoundEffects(e.target.checked)} />
                            </label>

                            <div className="settings-actions-row">
                                <button type="submit" className="save-settings-btn" disabled={!connected}>Save Appearance</button>
                                {prefSaved && <span className="success-badge"><CheckCircle size={13} /> Saved</span>}
                            </div>
                        </form>

                        <div className="settings-card-item settings-danger-compact">
                            <div>
                                <h3 className="settings-card-title text-red"><ShieldAlert size={15} /> Reset Memory</h3>
                                <p className="form-help">Clears conversation history, memory cache, and extracted profile facts.</p>
                            </div>
                            <button
                                type="button"
                                className="danger-action-btn"
                                disabled={!connected}
                                onClick={() => {
                                    if (confirm('Clear all memory and profiles?')) {
                                        wsRef.current.send(JSON.stringify({ type: 'settings:clear_memory' }));
                                    }
                                }}
                            >
                                Reset Context
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

export default SettingsPage;
