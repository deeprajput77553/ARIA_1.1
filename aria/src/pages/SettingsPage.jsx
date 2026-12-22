import { useState, useEffect } from 'react';
import { User, Folder, Download, ShieldAlert, CheckCircle, RefreshCw, Palette, Sparkles, Layers, Type, Volume2, Cpu, AlertTriangle, Database, Eye, EyeOff, Globe, Monitor, ShieldCheck } from '../components/animated-icons/lucide';
import { rankModelsByReliability } from '../utils/modelCatalog.js';
import { getBackendHttpBase, isTauriRuntime } from '../utils/backendUrl';

function SettingsPage({ profile, workspaceDir, wsRef, connected, installedModels = [], modelCatalogStatus = {}, modelScores = { scores: [] } }) {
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
    const [desktopPrefMsg, setDesktopPrefMsg] = useState('');
 
    const [themeMode, setThemeMode] = useState(profile?.preferences?.theme || 'dark');
    const [glowIntensity, setGlowIntensity] = useState(profile?.preferences?.glow || 'normal');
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
    const [notificationPermissionError, setNotificationPermissionError] = useState('');
    const [refreshingModels, setRefreshingModels] = useState(false);
    const [refreshRequestId, setRefreshRequestId] = useState(null);
    const [modelRefreshError, setModelRefreshError] = useState('');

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
        if (profile) {
            setTimeout(() => {
                setThemeMode(prev => {
                    const newVal = profile.preferences?.theme || 'dark';
                    return prev !== newVal ? newVal : prev;
                });
                setGlowIntensity(prev => {
                    const newVal = profile.preferences?.glow || 'normal';
                    return prev !== newVal ? newVal : prev;
                });
                setDensity(prev => {
                    const newVal = profile.preferences?.density || 'normal';
                    return prev !== newVal ? newVal : prev;
                });
                setInterfaceFont(prev => {
                    const newVal = profile.preferences?.font || 'Plus Jakarta Sans';
                    return prev !== newVal ? newVal : prev;
                });
                setAccentColor(prev => {
                    const newVal = profile.preferences?.accent || 'cyan';
                    return prev !== newVal ? newVal : prev;
                });
                setSoundEffects(prev => {
                    const newVal = profile.preferences?.soundEffects ?? false;
                    return prev !== newVal ? newVal : prev;
                });
                setVoiceRate(prev => {
                    const newVal = profile.preferences?.voiceRate ?? 1.0;
                    return prev !== newVal ? newVal : prev;
                });
                setVoicePitch(prev => {
                    const newVal = profile.preferences?.voicePitch ?? 1.0;
                    return prev !== newVal ? newVal : prev;
                });
                setTaskNotifications(prev => {
                    const newVal = profile.preferences?.taskNotifications ?? false;
                    return prev !== newVal ? newVal : prev;
                });
                setTaskSpeech(prev => {
                    const newVal = profile.preferences?.taskSpeech ?? false;
                    return prev !== newVal ? newVal : prev;
                });
                setDefaultWindowsNotification(prev => {
                    const newVal = profile.preferences?.defaultWindowsNotification ?? true;
                    return prev !== newVal ? newVal : prev;
                });
            }, 0);
        }
    }, [profile]);

    useEffect(() => {
        const root = document.documentElement;
        root.setAttribute('data-theme', themeMode || 'dark');
        root.setAttribute('data-accent', accentColor || 'cyan');
        root.setAttribute('data-glow', glowIntensity || 'normal');
        root.setAttribute('data-density', density || 'normal');
        const font = interfaceFont || 'Plus Jakarta Sans';
        root.style.setProperty('--font-family-interface', font === 'JetBrains Mono' ? "'JetBrains Mono', monospace" : `'${font}', sans-serif`);
    }, [themeMode, accentColor, glowIntensity, density, interfaceFont]);

    useEffect(() => {
        return () => {
            const prefs = profile?.preferences || {};
            const root = document.documentElement;
            root.setAttribute('data-theme', prefs.theme || 'dark');
            root.setAttribute('data-accent', prefs.accent || 'cyan');
            root.setAttribute('data-glow', prefs.glow || 'normal');
            root.setAttribute('data-density', prefs.density || 'normal');
            const font = prefs.font || 'Plus Jakarta Sans';
            root.style.setProperty('--font-family-interface', font === 'JetBrains Mono' ? "'JetBrains Mono', monospace" : `'${font}', sans-serif`);
        };
    }, [profile]);

    const handlePullRecommendedModel = (modelName) => {
        if (!connected) return;
        setPulling(true);
        setPullStatus(`Pulling recommended model: ${modelName}...`);
        wsRef.current.send(JSON.stringify({
            type: 'settings:pull_model',
            model: modelName
        }));
    };

    const isInstalled = (modelName) => {
        if (!modelName) return false;
        return installedModels.some(m => {
            const mName = typeof m === 'string' ? m : m.name;
            return mName === modelName || mName.split(':')[0] === modelName.split(':')[0];
        });
    };

    const getOptionsForRole = (currentValue, role) => {
        const chatModels = installedModels.filter(model => typeof model === 'string' || model.supportsChat !== false);
        const names = rankModelsByReliability(chatModels, modelScores?.scores, role)
            .map(model => typeof model === 'string' ? model : model.name);
        if (currentValue && !names.includes(currentValue)) {
            return [currentValue, ...names];
        }
        return names.length > 0 ? names : [currentValue];
    };

    const getModelOptionLabel = (name, role) => {
        const model = installedModels.find(item => (typeof item === 'string' ? item : item.name) === name);
        const provider = model?.provider || (name?.includes('/') ? 'nvidia' : 'ollama');
        const score = modelScores?.scores?.find(item =>
            item.provider === provider && item.role === role && item.model === name
        );
        if ((score?.cooldownRemainingSec || 0) > 0) return `${name} - cooling down`;
        if ((score?.successes || 0) > 0) {
            const rate = score.winRate == null ? '—' : `${score.winRate}%`;
            return `${name} - ${rate} success`;
        }
        if ((score?.failures || 0) > 0) return `${name} - ${score.failures} recent failures`;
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

    const catalogDescription = {
        api: 'Live NVIDIA API catalog; model scores improve fallback ordering over time.',
        stale: `Showing the last cached NVIDIA catalog. ${modelCatalogStatus.error || 'The latest refresh failed.'}`,
        bundled: `NVIDIA API is unavailable; showing the bundled catalog. ${modelCatalogStatus.error || ''}`,
        local: 'Showing models currently available from local Ollama.',
        unavailable: modelCatalogStatus.error || 'No NVIDIA API key or local Ollama models were detected.',
    }[modelCatalogStatus.source] || 'Catalog source has not been checked yet.';

    const formatSize = (bytes) => {
        if (!bytes) return 'N/A';
        const gb = bytes / (1024 * 1024 * 1024);
        return `${gb.toFixed(2)} GB`;
    };
 
    const handleSavePreferences = (e) => {
        e.preventDefault();
        if (!connected) return;
 
        const updatedProfile = {
            ...profile,
            preferences: {
                ...profile.preferences,
                theme: themeMode,
                glow: glowIntensity,
                density: density,
                font: interfaceFont,
                accent: accentColor,
                soundEffects: soundEffects,
                voiceRate: voiceRate,
                voicePitch: voicePitch,
                taskNotifications,
                taskSpeech,
                defaultWindowsNotification
            }
        };
 
        wsRef.current.send(JSON.stringify({
            type: 'settings:update_profile',
            profile: updatedProfile
        }));
 
        setPrefSaved(true);
        setTimeout(() => setPrefSaved(false), 3000);
    };

    const requestNotificationPermission = async () => {
        setNotificationPermissionError('');
        if (!('Notification' in window)) {
            setNotificationPermission('unsupported');
            return;
        }

        try {
            setNotificationPermission(await window.Notification.requestPermission());
        } catch (error) {
            setNotificationPermissionError(error.message || 'Notification permission request failed.');
        }
    };
 
    const handleSaveProfile = (e) => {
        e.preventDefault();
        if (!connected) return;

        const updatedProfile = {
            ...profile,
            user_name: userName,
            operating_system: osName
        };

        wsRef.current.send(JSON.stringify({
            type: 'settings:update_profile',
            profile: updatedProfile
        }));

        setProfileSaved(true);
        setTimeout(() => setProfileSaved(false), 3000);
    };

    const handleSaveWorkspace = (e) => {
        e.preventDefault();
        if (!workspacePath.trim() || !connected) return;

        wsRef.current.send(JSON.stringify({
            type: 'settings:update_workspace',
            path: workspacePath
        }));

        setWorkspaceSaved(true);
        setTimeout(() => setWorkspaceSaved(false), 3000);
    };

    const handlePullModel = (e) => {
        e.preventDefault();
        if (!modelToPull.trim() || !connected) return;

        setPulling(true);
        setPullStatus('Pulling model from Ollama registry...');

        wsRef.current.send(JSON.stringify({
            type: 'settings:pull_model',
            model: modelToPull
        }));

        // Reset text field
        setModelToPull('');
    };

    const handleSaveModelMappings = (e) => {
        e.preventDefault();
        if (!connected) return;

        const updatedProfile = {
            ...profile,
            agent_models: {
                ROUTER: routerModel,
                REACTIVE: reactiveModel,
                COMPLEX: complexModelName,
                VERIFY: verifyModelName
            }
        };

        wsRef.current.send(JSON.stringify({
            type: 'settings:update_profile',
            profile: updatedProfile
        }));

        setMappingsSaved(true);
        setTimeout(() => setMappingsSaved(false), 3000);
    };

    useEffect(() => {
        const handlePullDone = (e) => {
            setPulling(false);
            setPullStatus(e.detail.success ? 'Model successfully installed!' : `Failed to pull model: ${e.detail.error}`);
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
            })
            .catch(() => {});
    }, [inTauri]);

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
            setProviderSaveMsg(`Saved! Loaded ${data.installedCount ?? 0} model(s) from ${activeProvider.toUpperCase()}.`);
            setTimeout(() => setProviderSaveMsg(''), 5000);
        } catch (err) {
            setProviderSaveErr(err instanceof Error ? err.message : String(err));
        } finally {
            setSavingProviders(false);
        }
    };

    const updateWindowsAppSetting = async (patch) => {
        if (!inTauri) return;
        try {
            const { invoke } = await import('@tauri-apps/api/core');
            const updated = await invoke('set_desktop_app_settings', patch);
            setAutostart(Boolean(updated.autostart));
            setCloseToTray(updated.closeToTray !== false);
            setDesktopPrefMsg('Windows app setting saved');
            setTimeout(() => setDesktopPrefMsg(''), 2500);
        } catch {
            // ignore Tauri invoke failure outside desktop runtime
        }
    };

    return (
        <div className="settings-page-container">
            {pulling && (
                <div className="glass-pulling-overlay">
                    <div className="overlay-content">
                        <RefreshCw className="spin text-purple" size={40} />
                        <h4>Downloading Ollama Model</h4>
                        <p>{pullStatus}</p>
                    </div>
                </div>
            )}
            
            <header className="page-section-header">
                <h2 className="page-title">Configuration & Settings</h2>
                <p className="page-subtitle">Configure user preferences, change folders, and manage models.</p>
            </header>

            <div className="settings-cards-grid">

                <div className="settings-card-item col-span-2">
                    <h3 className="settings-card-title"><Globe size={16} /> AI Providers &amp; API Keys</h3>
                    <form onSubmit={handleSaveProviders} className="settings-form">
                        <div className="custom-grid-2">
                            <div className="form-group">
                                <label className="form-label">Active Cloud Provider</label>
                                <select
                                    className="form-input"
                                    value={activeProvider}
                                    onChange={(e) => setActiveProvider(e.target.value)}
                                >
                                    <option value="nvidia">NVIDIA NIM (integrate.api.nvidia.com)</option>
                                    <option value="openai">OpenAI (api.openai.com/v1)</option>
                                    <option value="openrouter">OpenRouter (openrouter.ai/api/v1)</option>
                                    <option value="groq">Groq (api.groq.com/openai/v1)</option>
                                    <option value="custom">Custom OpenAI-Compatible Endpoint</option>
                                </select>
                                <span className="form-help">Choose which provider key Aria uses for chat, routing, planning, and model discovery.</span>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Local Ollama Endpoint URL</label>
                                <input
                                    type="text"
                                    className="form-input"
                                    value={ollamaUrl}
                                    onChange={(e) => setOllamaUrl(e.target.value)}
                                    placeholder="http://127.0.0.1:11434/api/chat"
                                />
                                <span className="form-help">Used as offline local fallback or primary when no cloud key is set.</span>
                            </div>

                            <div className="form-group">
                                <label className="form-label">
                                    NVIDIA API Key {keyStatusMap.nvidia?.configured ? `(${keyStatusMap.nvidia.masked})` : '(not set)'}
                                </label>
                                <input
                                    type={showKeys ? 'text' : 'password'}
                                    className="form-input"
                                    value={nvidiaKey}
                                    onChange={(e) => setNvidiaKey(e.target.value)}
                                    placeholder={keyStatusMap.nvidia?.configured ? 'Saved — enter new key to replace' : 'nvapi-...'}
                                />
                            </div>

                            <div className="form-group">
                                <label className="form-label">
                                    OpenAI API Key {keyStatusMap.openai?.configured ? `(${keyStatusMap.openai.masked})` : '(not set)'}
                                </label>
                                <input
                                    type={showKeys ? 'text' : 'password'}
                                    className="form-input"
                                    value={openaiKey}
                                    onChange={(e) => setOpenaiKey(e.target.value)}
                                    placeholder={keyStatusMap.openai?.configured ? 'Saved — enter new key to replace' : 'sk-...'}
                                />
                            </div>

                            <div className="form-group">
                                <label className="form-label">
                                    OpenRouter API Key {keyStatusMap.openrouter?.configured ? `(${keyStatusMap.openrouter.masked})` : '(not set)'}
                                </label>
                                <input
                                    type={showKeys ? 'text' : 'password'}
                                    className="form-input"
                                    value={openrouterKey}
                                    onChange={(e) => setOpenrouterKey(e.target.value)}
                                    placeholder={keyStatusMap.openrouter?.configured ? 'Saved — enter new key to replace' : 'sk-or-...'}
                                />
                            </div>

                            <div className="form-group">
                                <label className="form-label">
                                    Groq API Key {keyStatusMap.groq?.configured ? `(${keyStatusMap.groq.masked})` : '(not set)'}
                                </label>
                                <input
                                    type={showKeys ? 'text' : 'password'}
                                    className="form-input"
                                    value={groqKey}
                                    onChange={(e) => setGroqKey(e.target.value)}
                                    placeholder={keyStatusMap.groq?.configured ? 'Saved — enter new key to replace' : 'gsk_...'}
                                />
                            </div>

                            {activeProvider === 'custom' && (
                                <>
                                    <div className="form-group">
                                        <label className="form-label">Custom OpenAI-Compatible Base URL</label>
                                        <input
                                            type="text"
                                            className="form-input"
                                            value={customBaseUrl}
                                            onChange={(e) => setCustomBaseUrl(e.target.value)}
                                            placeholder="https://api.together.xyz/v1 or http://localhost:1234/v1"
                                        />
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">
                                            Custom API Key {keyStatusMap.custom?.configured ? `(${keyStatusMap.custom.masked})` : '(optional)'}
                                        </label>
                                        <input
                                            type={showKeys ? 'text' : 'password'}
                                            className="form-input"
                                            value={customApiKey}
                                            onChange={(e) => setCustomApiKey(e.target.value)}
                                            placeholder="Enter custom bearer key..."
                                        />
                                    </div>
                                </>
                            )}
                        </div>

                        <div className="settings-actions-row">
                            <button type="submit" className="save-settings-btn" disabled={!connected || savingProviders}>
                                {savingProviders ? 'Saving & Testing...' : 'Save & Refresh Models'}
                            </button>
                            <button
                                type="button"
                                className="pull-recommended-btn"
                                onClick={() => setShowKeys((s) => !s)}
                            >
                                {showKeys ? <><EyeOff size={13} /> Hide Keys</> : <><Eye size={13} /> Show Typed Keys</>}
                            </button>
                            {providerSaveMsg && <span className="success-badge"><CheckCircle size={14} /> {providerSaveMsg}</span>}
                            {providerSaveErr && <span className="form-help text-red"><AlertTriangle size={13} /> {providerSaveErr}</span>}
                        </div>
                    </form>
                </div>

                <div className="settings-card-item col-span-2">
                    <h3 className="settings-card-title"><Monitor size={16} /> Windows App &amp; Background Service</h3>
                    <div className="custom-grid-2">
                        <div className="form-group">
                            <div className="settings-toggle-row">
                                <div className="settings-toggle-copy">
                                    <label className="form-label" htmlFor="win-autostart">Launch Aria on Windows Startup</label>
                                    <span className="form-help">Automatically start Aria in the background when you sign in to Windows.</span>
                                </div>
                                <label className="settings-switch">
                                    <input
                                        id="win-autostart"
                                        type="checkbox"
                                        checked={autostart}
                                        disabled={!inTauri}
                                        onChange={(e) => updateWindowsAppSetting({ autostart: e.target.checked })}
                                    />
                                    <span className="settings-switch-track" />
                                </label>
                            </div>
                        </div>

                        <div className="form-group">
                            <div className="settings-toggle-row">
                                <div className="settings-toggle-copy">
                                    <label className="form-label" htmlFor="win-close-tray">Minimize to Tray When Closing Window (X)</label>
                                    <span className="form-help">Keep Ctrl+Space hotkey, Mini-Orb, and triggers running in tray; off exits completely on close.</span>
                                </div>
                                <label className="settings-switch">
                                    <input
                                        id="win-close-tray"
                                        type="checkbox"
                                        checked={closeToTray}
                                        disabled={!inTauri}
                                        onChange={(e) => updateWindowsAppSetting({ close_to_tray: e.target.checked })}
                                    />
                                    <span className="settings-switch-track" />
                                </label>
                            </div>
                        </div>
                    </div>

                    <div className="settings-actions-row">
                        <button
                            type="button"
                            className="pull-recommended-btn"
                            disabled={!inTauri}
                            onClick={async () => {
                                if (!inTauri) return;
                                try {
                                    const { invoke } = await import('@tauri-apps/api/core');
                                    await invoke('toggle_mini_orb');
                                } catch {
            // ignore Tauri invoke failure outside desktop runtime
        }
                            }}
                        >
                            <Sparkles size={13} /> Toggle Floating Mini-Orb
                        </button>
                        <button
                            type="button"
                            className="danger-action-btn"
                            disabled={!inTauri}
                            onClick={async () => {
                                if (!inTauri) return;
                                try {
                                    const { invoke } = await import('@tauri-apps/api/core');
                                    await invoke('quit_aria_app');
                                } catch {
            // ignore Tauri invoke failure outside desktop runtime
        }
                            }}
                        >
                            <ShieldCheck size={13} /> Stop Background &amp; Quit Aria
                        </button>
                        {desktopPrefMsg && <span className="success-badge"><CheckCircle size={14} /> {desktopPrefMsg}</span>}
                        {!inTauri && <span className="form-help">Open the standalone Aria desktop app to control Windows tray and startup behavior.</span>}
                    </div>
                </div>
                
                <div className="settings-card-item">
                    <h3 className="settings-card-title"><User size={16} /> User Profile Information</h3>
                    <form onSubmit={handleSaveProfile} className="settings-form">
                        <div className="form-group">
                            <label className="form-label">User Name</label>
                            <input 
                                type="text" 
                                className="form-input" 
                                value={userName} 
                                onChange={(e) => setUserName(e.target.value)} 
                                required
                            />
                        </div>
                        <div className="form-group">
                            <label className="form-label">Operating System</label>
                            <select 
                                className="form-input" 
                                value={osName} 
                                onChange={(e) => setOsName(e.target.value)}
                            >
                                <option value="Windows">Windows</option>
                                <option value="Linux">Linux</option>
                                <option value="macOS">macOS</option>
                            </select>
                        </div>
                        <button type="submit" className="save-settings-btn" disabled={!connected}>
                            Save Profile
                        </button>
                        {profileSaved && (
                            <span className="success-badge"><CheckCircle size={14} /> Profile updated successfully!</span>
                        )}
                    </form>
                </div>

                <div className="settings-card-item">
                    <h3 className="settings-card-title"><Folder size={16} /> Workspace Directory Path</h3>
                    <form onSubmit={handleSaveWorkspace} className="settings-form">
                        <div className="form-group">
                            <label className="form-label">Workspace Folder Absolute Path</label>
                            <input 
                                type="text" 
                                className="form-input" 
                                value={workspacePath} 
                                onChange={(e) => setWorkspacePath(e.target.value)} 
                                required
                            />
                            <span className="form-help">Where Aria reads and writes project files.</span>
                        </div>
                        <button type="submit" className="save-settings-btn" disabled={!connected}>
                            Change Workspace
                        </button>
                        {workspaceSaved && (
                            <span className="success-badge"><CheckCircle size={14} /> Workspace directory updated!</span>
                        )}
                    </form>
                </div>

                {/* Model Hub Control Center */}
                <div className="settings-card-item col-span-2 model-hub-card">
                    <h3 className="settings-card-title"><Cpu size={16} /> Model Hub Control Center</h3>
                    
                    <form onSubmit={handleSaveModelMappings} className="settings-form">
                        <p className="settings-section-desc">Assign specific local models to each agent role. If a configured model is missing, the system dynamically routes execution to an active fallback model.</p>
                        
                        <div className="model-roles-list">
                            {/* Router Role */}
                            <div className="model-role-row">
                                <div className="role-info">
                                    <span className="role-name">Router Role</span>
                                    <span className="role-desc">Classifies inputs and decides agent execution paths.</span>
                                </div>
                                <div className="role-controls">
                                    <select 
                                        className="form-input role-select" 
                                        value={routerModel} 
                                        onChange={(e) => setRouterModel(e.target.value)}
                                    >
                                        {getOptionsForRole(routerModel, 'ROUTER').map(name => (
                                            <option key={name} value={name}>{getModelOptionLabel(name, 'ROUTER')}</option>
                                        ))}
                                    </select>
                                    
                                    <div className="role-status-badge">
                                        {isInstalled(routerModel) ? (
                                            <span className="badge-status installed"><CheckCircle size={12} /> Installed</span>
                                        ) : (
                                            <span className="badge-status fallback"><AlertTriangle size={12} /> Fallback Active</span>
                                        )}
                                    </div>
                                    
                                    {!isInstalled('llama3.2:1b') && (
                                        <button 
                                            type="button" 
                                            className="pull-recommended-btn"
                                            disabled={pulling}
                                            onClick={() => handlePullRecommendedModel('llama3.2:1b')}
                                        >
                                            <Download size={10} /> Pull 1.3B Rec
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Reactive Role */}
                            <div className="model-role-row">
                                <div className="role-info">
                                    <span className="role-name">Reactive Role</span>
                                    <span className="role-desc">Handles simple queries, general chats, and quick answers.</span>
                                </div>
                                <div className="role-controls">
                                    <select 
                                        className="form-input role-select" 
                                        value={reactiveModel} 
                                        onChange={(e) => setReactiveModel(e.target.value)}
                                    >
                                        {getOptionsForRole(reactiveModel, 'REACTIVE').map(name => (
                                            <option key={name} value={name}>{getModelOptionLabel(name, 'REACTIVE')}</option>
                                        ))}
                                    </select>
                                    
                                    <div className="role-status-badge">
                                        {isInstalled(reactiveModel) ? (
                                            <span className="badge-status installed"><CheckCircle size={12} /> Installed</span>
                                        ) : (
                                            <span className="badge-status fallback"><AlertTriangle size={12} /> Fallback Active</span>
                                        )}
                                    </div>
                                    
                                    {!isInstalled('llama3:latest') && (
                                        <button 
                                            type="button" 
                                            className="pull-recommended-btn"
                                            disabled={pulling}
                                            onClick={() => handlePullRecommendedModel('llama3:latest')}
                                        >
                                            <Download size={10} /> Pull 8B Rec
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Complex Planner Role */}
                            <div className="model-role-row">
                                <div className="role-info">
                                    <span className="role-name">Complex Planner Role</span>
                                    <span className="role-desc">Orchestrates multi-step code generation and reasoning.</span>
                                </div>
                                <div className="role-controls">
                                    <select 
                                        className="form-input role-select" 
                                        value={complexModelName} 
                                        onChange={(e) => setComplexModelName(e.target.value)}
                                    >
                                        {getOptionsForRole(complexModelName, 'COMPLEX').map(name => (
                                            <option key={name} value={name}>{getModelOptionLabel(name, 'COMPLEX')}</option>
                                        ))}
                                    </select>
                                    
                                    <div className="role-status-badge">
                                        {isInstalled(complexModelName) ? (
                                            <span className="badge-status installed"><CheckCircle size={12} /> Installed</span>
                                        ) : (
                                            <span className="badge-status fallback"><AlertTriangle size={12} /> Fallback Active</span>
                                        )}
                                    </div>
                                    
                                    {!isInstalled('qwen2.5-coder:7b') && (
                                        <button 
                                            type="button" 
                                            className="pull-recommended-btn"
                                            disabled={pulling}
                                            onClick={() => handlePullRecommendedModel('qwen2.5-coder:7b')}
                                        >
                                            <Download size={10} /> Pull 7B Rec
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Code Auditor Role */}
                            <div className="model-role-row">
                                <div className="role-info">
                                    <span className="role-name">Code Auditor Role</span>
                                    <span className="role-desc">Performs code verification, lint audits, and logic checks.</span>
                                </div>
                                <div className="role-controls">
                                    <select 
                                        className="form-input role-select" 
                                        value={verifyModelName} 
                                        onChange={(e) => setVerifyModelName(e.target.value)}
                                    >
                                        {getOptionsForRole(verifyModelName, 'VERIFY').map(name => (
                                            <option key={name} value={name}>{getModelOptionLabel(name, 'VERIFY')}</option>
                                        ))}
                                    </select>
                                    
                                    <div className="role-status-badge">
                                        {isInstalled(verifyModelName) ? (
                                            <span className="badge-status installed"><CheckCircle size={12} /> Installed</span>
                                        ) : (
                                            <span className="badge-status fallback"><AlertTriangle size={12} /> Fallback Active</span>
                                        )}
                                    </div>
                                    
                                    {!isInstalled('codellama:latest') && (
                                        <button 
                                            type="button" 
                                            className="pull-recommended-btn"
                                            disabled={pulling}
                                            onClick={() => handlePullRecommendedModel('codellama:latest')}
                                        >
                                            <Download size={10} /> Pull 7B Rec
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="settings-actions-row">
                            <button type="submit" className="save-settings-btn" disabled={!connected}>
                                Save Role Mappings
                            </button>
                            {mappingsSaved && (
                                <span className="success-badge"><CheckCircle size={14} /> Agent model mappings updated successfully!</span>
                            )}
                        </div>
                    </form>

                    <div className="divider-line" />

                    <h4 className="model-hub-subtitle"><Download size={14} /> Pull Custom Model from Registry</h4>
                    <form onSubmit={handlePullModel} className="settings-form horizontal-form">
                        <div className="form-group flex-grow">
                            <div className="input-with-button">
                                <input 
                                    type="text" 
                                    className="form-input" 
                                    placeholder="e.g. mistral:latest, llama3.2:3b" 
                                    value={modelToPull} 
                                    onChange={(e) => setModelToPull(e.target.value)} 
                                    disabled={pulling}
                                />
                                <button type="submit" className="pull-model-btn" disabled={pulling || !modelToPull.trim() || !connected}>
                                    {pulling ? <RefreshCw className="spin" size={14} /> : <Download size={14} />} Pull Model
                                </button>
                            </div>
                            <span className="form-help">Pulls any model directly from the Ollama repository to your local server.</span>
                        </div>
                    </form>
                </div>

                {/* Local Installed Models Library */}
                <div className="settings-card-item col-span-2 library-card">
                    <div className="model-catalog-heading">
                        <h3 className="settings-card-title"><Database size={16} /> Model Catalog</h3>
                        <button type="button" className="pull-model-btn" onClick={handleRefreshModels} disabled={!connected || refreshingModels}>
                            <RefreshCw className={refreshingModels ? 'spin' : ''} size={14} />
                            {refreshingModels ? 'Refreshing...' : 'Refresh Catalog'}
                        </button>
                    </div>
                    <p className="settings-section-desc">{catalogDescription}</p>
                    {modelRefreshError && <p className="form-help text-yellow">{`Catalog refresh failed: ${modelRefreshError}`}</p>}
                    
                    {installedModels.length === 0 ? (
                        <div className="empty-library-warning">
                            <AlertTriangle size={24} className="text-yellow" />
                            <div className="warning-text-container">
                                <span className="warning-title">No Models Detected</span>
                                <span className="warning-desc">Configure an NVIDIA API key or start Ollama to load available models.</span>
                            </div>
                        </div>
                    ) : (
                        <div className="model-library-grid">
                            {installedModels.map((model) => (
                                <div key={model.name} className="model-library-card">
                                    <div className="model-card-header">
                                        <span className="model-card-name" title={model.name}>{model.name}</span>
                                        <span className="model-card-badge">{model.supportsChat === false ? 'Non-chat' : model.parameterSize}</span>
                                    </div>
                                    <div className="model-card-details">
                                        <div className="detail-row">
                                            <span className="detail-label">File Size:</span>
                                            <span className="detail-value">{formatSize(model.size)}</span>
                                        </div>
                                        <div className="detail-row">
                                            <span className="detail-label">Format:</span>
                                            <span className="detail-value text-blue">{model.provider === 'nvidia' ? 'NVIDIA API' : model.format}</span>
                                        </div>
                                        <div className="detail-row">
                                            <span className="detail-label">Quantization:</span>
                                            <span className="detail-value text-purple">{model.quantizationLevel}</span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="settings-card-item col-span-2">
                    <h3 className="settings-card-title"><Palette size={16} /> Appearance & Accessibility</h3>
                    <form onSubmit={handleSavePreferences} className="settings-form">
                        <div className="settings-form-grid-2">
                            <div className="form-group">
                                <label className="form-label"><Palette size={14} style={{ marginRight: '6px' }} /> Theme Color Mode</label>
                                <select 
                                    className="form-input" 
                                    value={themeMode} 
                                    onChange={(e) => setThemeMode(e.target.value)}
                                >
                                    <option value="dark">Dark Theme (Futuristic Neon Cyan & Purple)</option>
                                    <option value="light">Light Theme (Sunset White, Pink, Orange & Yellow)</option>
                                </select>
                                <span className="form-help">Customize the master interface theme mode.</span>
                            </div>
 
                            <div className="form-group">
                                <label className="form-label"><Palette size={14} style={{ marginRight: '6px' }} /> Brand Accent Theme</label>
                                <div className="accent-swatch-grid" role="group" aria-label="Brand Accent Theme">
                                    {[
                                        { id: 'cyan', label: 'Cyber Cyan', primary: '#00f2fe', secondary: '#a855f7', rgb: '0, 242, 254' },
                                        { id: 'pink', label: 'Electric Pink', primary: '#ec4899', secondary: '#a855f7', rgb: '236, 72, 153' },
                                        { id: 'green', label: 'Emerald Green', primary: '#10b981', secondary: '#14b8a6', rgb: '16, 185, 129' },
                                        { id: 'violet', label: 'Electric Violet', primary: '#a855f7', secondary: '#e879f9', rgb: '168, 85, 247' },
                                        { id: 'orange', label: 'Sunset Orange', primary: '#f97316', secondary: '#f43f5e', rgb: '249, 115, 22' },
                                    ].map((swatch) => (
                                        <button
                                            key={swatch.id}
                                            type="button"
                                            className={`accent-swatch-btn ${accentColor === swatch.id ? 'active' : ''}`}
                                            style={{ '--swatch-rgb': swatch.rgb }}
                                            aria-pressed={accentColor === swatch.id}
                                            onClick={() => setAccentColor(swatch.id)}
                                        >
                                            <span
                                                className="accent-swatch-dot"
                                                style={{ background: `linear-gradient(135deg, ${swatch.primary}, ${swatch.secondary})` }}
                                            />
                                            <span>{swatch.label}</span>
                                        </button>
                                    ))}
                                </div>
                                <span className="form-help">Live previews highlights, active borders, neon glows, and animated icons.</span>
                            </div>

                            <div className="form-group">
                                <label className="form-label"><Sparkles size={14} style={{ marginRight: '6px' }} /> Accent Glow Level</label>
                                <select 
                                    className="form-input" 
                                    value={glowIntensity} 
                                    onChange={(e) => setGlowIntensity(e.target.value)}
                                >
                                    <option value="subtle">Subtle (Soft Shadows & Borders)</option>
                                    <option value="normal">Normal (Standard Glassmorphism Glow)</option>
                                    <option value="glowing">Glowing (Vibrant Sci-Fi Laser Glow)</option>
                                </select>
                                <span className="form-help">Adjust the intensity of active neon accent glows.</span>
                            </div>
 
                            <div className="form-group">
                                <label className="form-label"><Layers size={14} style={{ marginRight: '6px' }} /> Interface Layout Density</label>
                                <select 
                                    className="form-input" 
                                    value={density} 
                                    onChange={(e) => setDensity(e.target.value)}
                                >
                                    <option value="normal">Normal (Default spacing)</option>
                                    <option value="compact">Compact (Smaller padding & font size)</option>
                                </select>
                                <span className="form-help">Optimize screen space utilization.</span>
                            </div>
 
                            <div className="form-group">
                                <label className="form-label"><Type size={14} style={{ marginRight: '6px' }} /> Master Typography Font</label>
                                <select 
                                    className="form-input" 
                                    value={interfaceFont} 
                                    onChange={(e) => setInterfaceFont(e.target.value)}
                                >
                                    <option value="Plus Jakarta Sans">Plus Jakarta Sans (Sleek Sans)</option>
                                    <option value="Outfit">Outfit (Geometric & Modern)</option>
                                    <option value="JetBrains Mono">JetBrains Mono (Developer Tech)</option>
                                </select>
                                <span className="form-help">Choose the primary interface font style.</span>
                            </div>

                            <div className="form-group">
                                <label className="form-label"><Volume2 size={14} style={{ marginRight: '6px' }} /> UI Sonic Interactions</label>
                                <select 
                                    className="form-input" 
                                    value={soundEffects ? 'on' : 'off'} 
                                    onChange={(e) => setSoundEffects(e.target.value === 'on')}
                                >
                                    <option value="off">Off (Silent UI)</option>
                                    <option value="on">On (Subtle Chimes & Click Feedback)</option>
                                </select>
                                <span className="form-help">Enable synthesized sound effects on interactions.</span>
                            </div>

                            <div className="form-group">
                                <label className="form-label"><Volume2 size={14} style={{ marginRight: '6px' }} /> Voice Speech Speed ({voiceRate}x)</label>
                                <input 
                                    type="range" 
                                    min="0.8" 
                                    max="1.8" 
                                    step="0.1" 
                                    className="form-range-input" 
                                    value={voiceRate} 
                                    onChange={(e) => setVoiceRate(parseFloat(e.target.value))}
                                />
                                <span className="form-help">Adjust speech synthesis playback speed on the Orb page.</span>
                            </div>

                            <div className="form-group">
                                <label className="form-label"><Volume2 size={14} style={{ marginRight: '6px' }} /> Voice Speech Pitch ({voicePitch})</label>
                                <input 
                                    type="range" 
                                    min="0.5" 
                                    max="1.5" 
                                    step="0.1" 
                                    className="form-range-input" 
                                    value={voicePitch} 
                                    onChange={(e) => setVoicePitch(parseFloat(e.target.value))}
                                />
                                <span className="form-help">Adjust speech synthesis voice pitch on the Orb page.</span>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Desktop Task Notifications</label>
                                <select
                                    className="form-input"
                                    value={taskNotifications ? 'on' : 'off'}
                                    onChange={(e) => setTaskNotifications(e.target.value === 'on')}
                                >
                                    <option value="off">Off</option>
                                    <option value="on">On</option>
                                </select>
                                <span className="form-help">Show an operating-system notification when Aria finishes or fails a task while this page is in the background.</span>
                                <span className="form-help">Browser permission: {notificationPermission}.</span>
                                <button
                                    type="button"
                                    className="pull-recommended-btn"
                                    onClick={requestNotificationPermission}
                                    disabled={notificationPermission === 'granted'}
                                >
                                    Allow desktop notifications
                                </button>
                                {notificationPermissionError && (
                                    <span className="form-help text-red">{notificationPermissionError}</span>
                                )}
                            </div>

                            <div className="form-group">
                                <div className="settings-toggle-row">
                                    <div className="settings-toggle-copy">
                                        <label className="form-label" htmlFor="default-windows-notification">
                                            Default Windows Notification
                                        </label>
                                        <span className="form-help">
                                            For notification requests, on uses the standard Windows toast with Aria's star logo; off uses the custom Aria popup.
                                        </span>
                                    </div>
                                    <label className="settings-switch">
                                        <input
                                            id="default-windows-notification"
                                            type="checkbox"
                                            role="switch"
                                            aria-label="Default Windows Notification"
                                            checked={defaultWindowsNotification}
                                            onChange={(event) => setDefaultWindowsNotification(event.target.checked)}
                                        />
                                        <span className="settings-switch-track" />
                                    </label>
                                </div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Spoken Task Updates</label>
                                <select
                                    className="form-input"
                                    value={taskSpeech ? 'on' : 'off'}
                                    onChange={(e) => setTaskSpeech(e.target.value === 'on')}
                                >
                                    <option value="off">Off</option>
                                    <option value="on">On</option>
                                </select>
                                <span className="form-help">Speak a short completion or failure announcement when tasks finish (uses Aria's neural voice with browser speech fallback, whether the app is focused or in the background).</span>
                                <span className="form-help">To announce other apps, run the packaged Windows companion in windows/AriaNotificationCompanion and grant it notification access.</span>
                            </div>
                        </div>
 
                        <div className="settings-actions-row">
                            <button type="submit" className="save-settings-btn" disabled={!connected}>
                                Save Customizations
                            </button>
                            {prefSaved && (
                                <span className="success-badge"><CheckCircle size={14} /> Preferences updated successfully!</span>
                            )}
                        </div>
                    </form>
                </div>
 
                <div className="settings-card-item col-span-2 warning-card">
                    <h3 className="settings-card-title text-red"><ShieldAlert size={16} /> Danger Zone</h3>
                    <div className="danger-zone-body">
                        <div className="danger-info">
                            <span className="danger-title">Reset Memory and Context Cache</span>
                            <span className="danger-desc">This will erase all conversation logs, memory indices, and extracted profile facts. This action is irreversible.</span>
                        </div>
                        <button 
                            className="danger-action-btn"
                            onClick={() => {
                                if (confirm("Clear all memory and profiles?")) {
                                    wsRef.current.send(JSON.stringify({ type: 'settings:clear_memory' }));
                                    alert("Memory cleared!");
                                }
                            }}
                            disabled={!connected}
                        >
                            Reset System Context
                        </button>
                    </div>
                </div>

            </div>
        </div>
    );
}

export default SettingsPage;
