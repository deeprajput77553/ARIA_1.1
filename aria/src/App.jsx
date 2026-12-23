import { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { Moon } from './components/animated-icons/lucide';
import Navbar from './components/Navbar';
import OrbPage from './pages/OrbPage';
import MiniOrbWidget from './components/MiniOrbWidget';
import { announceTaskUpdate } from './utils/taskNotifications';
import { formatTextForSpeech } from './utils/speechText';
import { getBackendHttpBase, getBackendWsBase, isTauriRuntime } from './utils/backendUrl';
import './index.css';

const ChatPage = lazy(() => import('./pages/ChatPage'));
const WorkbenchPage = lazy(() => import('./pages/WorkbenchPage'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const LogTerminal = lazy(() => import('./components/LogTerminal'));
const SleepClock = lazy(() => import('./components/SleepClock'));

if (typeof window !== 'undefined') {
    window.playUISound = () => {};
}

function App() {
    const [activePage, setActivePage] = useState('orb');
    const [orbSentPrompt, setOrbSentPrompt] = useState(false);
    const [connected, setConnected] = useState(false);
    const [logs, setLogs] = useState([]);
    const [workspaceDir, setWorkspaceDir] = useState('');
    const [installedModels, setInstalledModels] = useState([]);
    const [modelCatalogStatus, setModelCatalogStatus] = useState({ provider: 'unknown', source: 'unknown' });
    const [visionStatus, setVisionStatus] = useState({ enabled: false, paused: false, latestWindow: null, latestContext: null });
    const [desktopStatus, setDesktopStatus] = useState({ enabled: false, requireConfirmation: true, pending: [] });
    const [pendingAction, setPendingAction] = useState(null);
    const [modelScores, setModelScores] = useState({ scores: [], updatedAt: null });
    const [triggers, setTriggers] = useState([]);
    const [profile, setProfile] = useState({
        user_name: 'Deep Rajput',
        operating_system: 'Windows',
        preferred_programming_languages: ['javascript', 'python'],
        preferences: { theme: 'dark', defaultWindowsNotification: true },
        known_facts: []
    });
    const profileRef = useRef(profile);
    const activePageRef = useRef(activePage);
    const chatAudioRef = useRef(null);
    const activeChatTtsReqRef = useRef(null);

    const [chatVoiceOutput, setChatVoiceOutput] = useState(() => {
        try { return localStorage.getItem('aria_chat_voice_output') === '1'; } catch { return false; }
    });
    const chatVoiceOutputRef = useRef(chatVoiceOutput);

    useEffect(() => {
        profileRef.current = profile;
    }, [profile]);

    useEffect(() => {
        activePageRef.current = activePage;
    }, [activePage]);

    useEffect(() => {
        chatVoiceOutputRef.current = chatVoiceOutput;
        try { localStorage.setItem('aria_chat_voice_output', chatVoiceOutput ? '1' : '0'); } catch {}
    }, [chatVoiceOutput]);

    const toggleChatVoiceOutput = () => {
        setChatVoiceOutput(prev => {
            const next = !prev;
            if (!next) {
                activeChatTtsReqRef.current = null;
                if (chatAudioRef.current) {
                    try { chatAudioRef.current.pause(); } catch {}
                    chatAudioRef.current = null;
                }
                try { window.speechSynthesis?.cancel(); } catch {}
            }
            return next;
        });
    };

    const sanitizeTextForSpeech = (rawText) => formatTextForSpeech(rawText, { maxChars: 520 });

    const emitMiniOrbStatus = (status, detail = '') => {
        const payload = { status, detail, connected: true };
        try { localStorage.setItem('aria_live_orb_status', JSON.stringify(payload)); } catch {}
        if (isTauriRuntime()) {
            import('@tauri-apps/api/event')
                .then(({ emit }) => emit('aria:orb-status', payload))
                .catch(() => {});
        }
    };

    const speakWithAriaVoice = (rawText, { allowOnOrb = false } = {}) => {
        const cleanText = sanitizeTextForSpeech(rawText);
        if (!cleanText || (!allowOnOrb && activePageRef.current === 'orb')) return;

        const prefs = profileRef.current?.preferences || {};
        const rate = prefs.voiceRate ?? 1.0;
        const pitch = prefs.voicePitch ?? 1.0;
        const voice = prefs.voiceName || 'en-US-AvaNeural';

        if (chatAudioRef.current) {
            try { chatAudioRef.current.pause(); } catch {}
            chatAudioRef.current = null;
        }
        try { window.speechSynthesis?.cancel(); } catch {}

        const fallbackBrowserSpeak = () => {
            if (typeof window !== 'undefined' && window.speechSynthesis && window.SpeechSynthesisUtterance) {
                const u = new window.SpeechSynthesisUtterance(cleanText);
                u.rate = rate;
                u.pitch = pitch;
                u.onstart = () => emitMiniOrbStatus('SPEAKING', 'Speaking...');
                u.onend = () => emitMiniOrbStatus('LISTENING', 'Ready');
                u.onerror = () => emitMiniOrbStatus('LISTENING', 'Ready');
                window.speechSynthesis.speak(u);
            }
        };

        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            const reqId = `chat_tts_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            activeChatTtsReqRef.current = reqId;
            let settled = false;
            const cleanup = () => {
                clearTimeout(timeoutId);
                window.removeEventListener('tts:audio', onAudio);
                window.removeEventListener('tts:error', onErr);
            };
            const onAudio = (e) => {
                if (e.detail?.requestId !== reqId) return;
                settled = true;
                cleanup();
                if (activeChatTtsReqRef.current !== reqId || !e.detail?.audio) return;
                try {
                    const bin = atob(e.detail.audio);
                    const bytes = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                    const url = URL.createObjectURL(new Blob([bytes], { type: e.detail.mimeType || 'audio/mpeg' }));
                    const audio = new Audio(url);
                    chatAudioRef.current = audio;
                    audio.onplay = () => emitMiniOrbStatus('SPEAKING', 'Speaking...');
                    audio.onended = () => {
                        URL.revokeObjectURL(url);
                        if (chatAudioRef.current === audio) chatAudioRef.current = null;
                        emitMiniOrbStatus('LISTENING', 'Ready');
                    };
                    audio.onerror = () => {
                        URL.revokeObjectURL(url);
                        if (chatAudioRef.current === audio) chatAudioRef.current = null;
                        fallbackBrowserSpeak();
                    };
                    audio.play().catch(() => { URL.revokeObjectURL(url); fallbackBrowserSpeak(); });
                } catch {
                    fallbackBrowserSpeak();
                }
            };
            const onErr = (e) => {
                if (e.detail?.requestId && e.detail.requestId !== reqId) return;
                settled = true;
                cleanup();
                fallbackBrowserSpeak();
            };
            const timeoutId = setTimeout(() => {
                if (settled) return;
                cleanup();
                fallbackBrowserSpeak();
            }, 10_000);
            window.addEventListener('tts:audio', onAudio);
            window.addEventListener('tts:error', onErr);
            try {
                wsRef.current.send(JSON.stringify({ type: 'tts:speak', requestId: reqId, text: cleanText, voice, rate, pitch }));
                return;
            } catch {
                cleanup();
            }
        }
        fallbackBrowserSpeak();
    };

    const announcePipelineUpdate = (completed, outputText = '', spokenText = '') => {
        if (isMiniOrbMode) return;
        const preferences = profileRef.current?.preferences || {};
        const isOrbActive = activePageRef.current === 'orb';
        const wantsChatVoice = Boolean(chatVoiceOutputRef.current) && !isOrbActive;
        const wantsTaskSpeech = Boolean(preferences.taskSpeech) && !isOrbActive;

        const shortNotice = completed
            ? 'Aria finished your task.'
            : 'Aria could not complete your task. Check the app for details.';

        // Desktop notification only when tab is hidden; browser speech only as fallback if WS TTS isn't speaking
        const result = announceTaskUpdate({
            title: completed ? 'Aria task complete' : 'Aria needs attention',
            body: shortNotice,
            desktopNotifications: preferences.taskNotifications ?? false,
            spokenAlerts: false,
            rate: preferences.voiceRate ?? 1,
            pitch: preferences.voicePitch ?? 1,
        });

        if (wantsChatVoice) {
            speakWithAriaVoice(spokenText || outputText || shortNotice);
        } else if (wantsTaskSpeech) {
            speakWithAriaVoice(spokenText || shortNotice);
        }

        if (result.speechUnavailable) {
            console.warn('[Task notifications] Speech synthesis is unavailable in this browser.');
        }
    };

    const [pipelineState, setPipelineState] = useState({
        runStatus: 'idle',
        startedAt: null,
        completedAt: null,
        execution: { mode: null, toolsCalled: 0, toolsCompleted: 0, retries: 0 },
        input: { status: 'idle', detail: 'Waiting for a run...', badge: 'IDLE' },
        context: { status: '', detail: '-', badge: '-' },
        router: { status: '', detail: '-', badge: '-' },
        exec: { status: '', detail: '-', badge: '-' },
        reflect: { status: '', detail: '-', badge: '-' },
        output: { status: '', detail: '-', badge: '-' }
    });

    // Keep Mini-Orb synced when tasks run from Chat or background triggers (even when Orb is paused)
    useEffect(() => {
        if (isMiniOrbMode) return;
        const broadcastStatus = (payload) => {
            try { localStorage.setItem('aria_live_orb_status', JSON.stringify(payload)); } catch {}
            if (isTauriRuntime()) {
                import('@tauri-apps/api/event')
                    .then(({ emit }) => emit('aria:orb-status', payload))
                    .catch(() => {});
            }
        };

        if (!connected) {
            broadcastStatus({ status: 'OFFLINE', detail: 'Connecting', connected: false });
            return;
        }

        if (pipelineState.runStatus === 'running') {
            let detail = 'Working...';
            if (pipelineState.exec?.status === 'active') {
                const mode = pipelineState.execution?.mode;
                detail = mode ? `Working · ${String(mode).toUpperCase()}` : (pipelineState.exec.phase || 'Executing...');
            } else if (pipelineState.router?.status === 'active') {
                detail = 'Routing...';
            } else if (pipelineState.context?.status === 'active') {
                detail = 'Context...';
            } else if (pipelineState.reflect?.status === 'active') {
                detail = 'Saving...';
            }
            broadcastStatus({ status: 'WORKING', detail, connected: true });
        } else if (activePage !== 'orb') {
            broadcastStatus({
                status: 'PAUSED',
                detail: pipelineState.runStatus === 'completed' ? 'Done' : pipelineState.runStatus === 'failed' ? 'Failed' : 'Ready (Chat)',
                connected: true,
            });
        }
    }, [pipelineState, connected, activePage]);

    const [sessions, setSessions] = useState(() => {
        const saved = localStorage.getItem('aria_chat_sessions');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (Array.isArray(parsed) && parsed.length > 0) return parsed;
            } catch (e) { }
        }
        return [
            {
                id: 'welcome',
                title: 'Welcome Chat',
                messages: [
                    {
                        id: 'welcome',
                        sender: 'ai',
                        text: 'Hello! I am Aria, your local workflow AI agent. How can I assist you today?',
                        timestamp: new Date().toLocaleTimeString(),
                        pipeline: null
                    }
                ]
            }
        ];
    });

    const [activeSessionId, setActiveSessionId] = useState(() => {
        const saved = localStorage.getItem('aria_active_session_id');
        if (saved && sessions.some(s => s.id === saved)) return saved;
        return sessions[0].id;
    });

    const activeSessionIdRef = useRef(activeSessionId);
    useEffect(() => {
        activeSessionIdRef.current = activeSessionId;
    }, [activeSessionId]);

    const activeSession = sessions.find(s => s.id === activeSessionId) || sessions[0];
    const messages = activeSession.messages;

    const inferSessionCategory = (text = '') => {
        const t = String(text || '').toLowerCase();
        if (/\b(image|picture|draw|generate.*img|wallpaper|flux)\b/.test(t)) return 'image';
        if (/\b(search|web|google|youtube|find online|news)\b/.test(t)) return 'search';
        if (/\b(window|tab|tabs|chrome|brave|spotify|open |click|type|app)\b/.test(t)) return 'desktop';
        if (/\b(timer|notify|notification|remind|trigger|schedule|sec|minute|wake)\b/.test(t)) return 'timer';
        if (/\b(code|script|python|node|npm|git|terminal|bug|fix)\b/.test(t)) return 'code';
        if (/\b(setting|theme|model|profile|config)\b/.test(t)) return 'settings';
        return 'chat';
    };

    const isPlaceholderTitle = (t = '') => {
        const s = String(t || '').trim().toLowerCase();
        return !s || s === 'new chat' || s === 'welcome chat' || /^(hi+|hey+|hello+|yo|sup)[!.?]*$/.test(s);
    };

    const setMessages = (update) => {
        const currentActiveId = activeSessionIdRef.current;
        let pendingNamingPayload = null;
        setSessions(prev => {
            const updated = prev.map(s => {
                if (s.id === currentActiveId) {
                    const newMessages = typeof update === 'function' ? update(s.messages) : update;
                    let title = s.title;
                    let iconCategory = s.iconCategory || 'chat';
                    const meaningfulUserMsg = newMessages.find(m => m.sender === 'user' && !isPlaceholderTitle(m.text))
                        || newMessages.find(m => m.sender === 'user');
                    if (isPlaceholderTitle(s.title) && meaningfulUserMsg) {
                        title = meaningfulUserMsg.text.slice(0, 28) + (meaningfulUserMsg.text.length > 28 ? '...' : '');
                        iconCategory = inferSessionCategory(meaningfulUserMsg.text);
                    } else if (!s.iconCategory && meaningfulUserMsg) {
                        iconCategory = inferSessionCategory(meaningfulUserMsg.text);
                    }

                    const finishedExchange = newMessages.some(m => m.sender === 'user') &&
                        newMessages.some(m => m.sender === 'ai' && m.id !== 'welcome' && m.id !== 'ai-pending');
                    if (!s.aiNamed && finishedExchange && meaningfulUserMsg && !isPlaceholderTitle(meaningfulUserMsg.text)) {
                        pendingNamingPayload = {
                            sessionId: s.id,
                            messages: newMessages
                                .filter(m => m.id !== 'welcome' && m.id !== 'ai-pending')
                                .slice(0, 4)
                                .map(m => ({ sender: m.sender, text: m.text })),
                        };
                    }

                    return {
                        ...s,
                        title,
                        iconCategory,
                        aiNamed: pendingNamingPayload ? true : Boolean(s.aiNamed),
                        messages: newMessages
                    };
                }
                return s;
            });
            localStorage.setItem('aria_chat_sessions', JSON.stringify(updated));
            return updated;
        });

        if (pendingNamingPayload && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            try {
                wsRef.current.send(JSON.stringify({
                    type: 'chat:name_session',
                    sessionId: pendingNamingPayload.sessionId,
                    messages: pendingNamingPayload.messages,
                }));
            } catch {}
        }
    };

    const createNewSession = () => {
        const newId = 'session_' + Date.now();
        const newSess = {
            id: newId,
            title: 'New Chat',
            messages: [
                {
                    id: 'welcome',
                    sender: 'ai',
                    text: 'Hello! I am Aria, your local workflow AI agent. How can I assist you today?',
                    timestamp: new Date().toLocaleTimeString(),
                    pipeline: null
                }
            ]
        };
        setSessions(prev => {
            const updated = [...prev, newSess];
            localStorage.setItem('aria_chat_sessions', JSON.stringify(updated));
            return updated;
        });
        setActiveSessionId(newId);
        localStorage.setItem('aria_active_session_id', newId);

        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({
                type: 'chat:sync_history',
                history: []
            }));
        }
    };

    const changeActiveSession = (sessionId) => {
        setActiveSessionId(sessionId);
        localStorage.setItem('aria_active_session_id', sessionId);
        const session = sessions.find(s => s.id === sessionId);
        if (session && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({
                type: 'chat:sync_history',
                history: session.messages
                    .filter(m => m.id !== 'welcome' && m.id !== 'ai-pending')
                    .map(m => ({
                        role: m.sender === 'ai' ? 'assistant' : 'user',
                        content: m.text,
                        ts: typeof m.id === 'number' ? m.id : Date.now()
                    }))
            }));
        }
    };

    const deleteSession = (sessionId) => {
        if (sessions.length <= 1) return;
        setSessions(prev => {
            const updated = prev.filter(s => s.id !== sessionId);
            localStorage.setItem('aria_chat_sessions', JSON.stringify(updated));
            return updated;
        });
        if (activeSessionId === sessionId) {
            const remaining = sessions.filter(s => s.id !== sessionId);
            const nextActiveId = remaining[0].id;
            setActiveSessionId(nextActiveId);
            localStorage.setItem('aria_active_session_id', nextActiveId);

            const session = remaining[0];
            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({
                    type: 'chat:sync_history',
                    history: session.messages
                        .filter(m => m.id !== 'welcome' && m.id !== 'ai-pending')
                        .map(m => ({
                            role: m.sender === 'ai' ? 'assistant' : 'user',
                            content: m.text,
                            ts: typeof m.id === 'number' ? m.id : Date.now()
                        }))
                }));
            }
        }
    };

    const wsRef = useRef(null);
    const activeMessageLogsRef = useRef([]);

    const appendLog = (logItem) => {
        setLogs(prev => [...prev, logItem]);
    };

    const resetStages = () => {
        const initialPipeline = {
            runStatus: 'running',
            startedAt: Date.now(),
            completedAt: null,
            execution: { mode: null, toolsCalled: 0, toolsCompleted: 0, retries: 0 },
            input: { status: 'active', detail: 'Waiting...', badge: 'ACTIVE', startedAt: Date.now() },
            context: { status: '', detail: '-', badge: '-' },
            router: { status: '', detail: '-', badge: '-' },
            exec: { status: '', detail: '-', badge: '-' },
            reflect: { status: '', detail: '-', badge: '-' },
            output: { status: '', detail: '-', badge: '-' }
        };
        setPipelineState(initialPipeline);
        setMessages(prev => prev.map(m => m.id === 'ai-pending' ? {
            ...m,
            pipeline: initialPipeline
        } : m));
    };

    const setStage = (name, detail, status, meta = {}) => {
        const badge = meta.badge || status.toUpperCase();
        const updateStage = (previous) => {
            const current = previous[name] || {};
            const startedAt = status === 'active'
                ? (current.startedAt || Date.now())
                : current.startedAt;
            return {
                ...current,
                ...meta,
                status,
                detail: detail || current.detail || '-',
                badge,
                startedAt,
                durationMs: status === 'done' || status === 'error'
                    ? (startedAt ? Date.now() - startedAt : current.durationMs)
                    : current.durationMs,
            };
        };
        setPipelineState(prev => ({ ...prev, [name]: updateStage(prev) }));

        setMessages(prev => prev.map(m => m.id === 'ai-pending' ? {
            ...m,
            pipeline: m.pipeline ? { ...m.pipeline, [name]: updateStage(m.pipeline) } : null
        } : m));
    };

    const updatePipelineMeta = (updates) => {
        setPipelineState(prev => ({ ...prev, ...updates }));
        setMessages(prev => prev.map(m => m.id === 'ai-pending' && m.pipeline
            ? { ...m, pipeline: { ...m.pipeline, ...updates } }
            : m));
    };

    useEffect(() => {
        const theme = profile?.preferences?.theme || 'dark';
        document.documentElement.setAttribute('data-theme', theme);

        const glow = profile?.preferences?.glow || 'normal';
        document.documentElement.setAttribute('data-glow', glow);

        const density = profile?.preferences?.density || 'normal';
        document.documentElement.setAttribute('data-density', density);

        const accent = profile?.preferences?.accent || 'cyan';
        document.documentElement.setAttribute('data-accent', accent);

        const font = profile?.preferences?.font || 'Plus Jakarta Sans';
        document.documentElement.style.setProperty('--font-family-interface', font === 'JetBrains Mono' ? "'JetBrains Mono', monospace" : `'${font}', sans-serif`);

        // Synth Sound Effects Generator
        const soundEnabled = profile?.preferences?.soundEffects ?? false;
        window.playUISound = (type) => {
            if (!soundEnabled) return;
            try {
                const AudioContext = window.AudioContext || window.webkitAudioContext;
                if (!AudioContext) return;
                const ctx = new AudioContext();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                const now = ctx.currentTime;
                
                if (type === 'click') {
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(1200, now);
                    osc.frequency.exponentialRampToValueAtTime(800, now + 0.05);
                    gain.gain.setValueAtTime(0.04, now);
                    gain.gain.linearRampToValueAtTime(0.001, now + 0.05);
                    osc.start(now);
                    osc.stop(now + 0.05);
                } else if (type === 'success') {
                    osc.type = 'triangle';
                    osc.frequency.setValueAtTime(600, now);
                    osc.frequency.setValueAtTime(800, now + 0.08);
                    osc.frequency.exponentialRampToValueAtTime(1200, now + 0.2);
                    gain.gain.setValueAtTime(0.06, now);
                    gain.gain.linearRampToValueAtTime(0.001, now + 0.25);
                    osc.start(now);
                    osc.stop(now + 0.25);
                } else if (type === 'error') {
                    osc.type = 'sawtooth';
                    osc.frequency.setValueAtTime(180, now);
                    osc.frequency.linearRampToValueAtTime(100, now + 0.15);
                    gain.gain.setValueAtTime(0.05, now);
                    gain.gain.linearRampToValueAtTime(0.001, now + 0.15);
                    osc.start(now);
                    osc.stop(now + 0.15);
                } else if (type === 'send') {
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(200, now);
                    osc.frequency.exponentialRampToValueAtTime(1600, now + 0.12);
                    gain.gain.setValueAtTime(0.05, now);
                    gain.gain.linearRampToValueAtTime(0.001, now + 0.12);
                    osc.start(now);
                    osc.stop(now + 0.12);
                } else if (type === 'chime') {
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(440, now);
                    osc.frequency.exponentialRampToValueAtTime(880, now + 0.3);
                    gain.gain.setValueAtTime(0.04, now);
                    gain.gain.linearRampToValueAtTime(0.001, now + 0.4);
                    osc.start(now);
                    osc.stop(now + 0.4);
                }
            } catch (e) {
                console.warn("Web Audio API issue:", e);
            }
        };
    }, [profile]);

    useEffect(() => {
        let reconnectTimeout, heartbeatInterval;
        const connect = () => {
            if (wsRef.current && (wsRef.current.readyState === WebSocket.CONNECTING || wsRef.current.readyState === WebSocket.OPEN)) {
                console.log("[WebSocket] Connection already active or opening. Skipping duplicate connection request.");
                return;
            }
            const wsUrl = getBackendWsBase();
            console.log("[WebSocket] Connecting to:", wsUrl);
            const ws = new WebSocket(wsUrl);
            wsRef.current = ws;

            ws.onopen = () => {
                console.log("[WebSocket] Connection opened successfully");
                setConnected(true);
                appendLog({
                    id: Date.now(),
                    type: 'success',
                    time: new Date().toLocaleTimeString(),
                    level: 'success',
                    message: 'Dashboard Link Established'
                });

                // Heartbeat to keep connection alive
                clearInterval(heartbeatInterval);
                heartbeatInterval = setInterval(() => {
                    if (ws.readyState === WebSocket.OPEN) {
                        ws.send(JSON.stringify({ type: 'ping' }));
                    }
                }, 10000);

                // Sync active session history to the backend on connect
                const savedSessions = localStorage.getItem('aria_chat_sessions');
                const savedActiveId = localStorage.getItem('aria_active_session_id');
                if (savedSessions && savedActiveId) {
                    try {
                        const parsedSessions = JSON.parse(savedSessions);
                        const activeSess = parsedSessions.find(s => s.id === savedActiveId);
                        if (activeSess) {
                            ws.send(JSON.stringify({
                                type: 'chat:sync_history',
                                history: activeSess.messages
                                    .filter(m => m.id !== 'welcome' && m.id !== 'ai-pending')
                                    .map(m => ({
                                        role: m.sender === 'ai' ? 'assistant' : 'user',
                                        content: m.text,
                                        ts: typeof m.id === 'number' ? m.id : Date.now()
                                    }))
                            }));
                        }
                    } catch (e) { }
                }
            };

            ws.onclose = async () => {
                console.log("[WebSocket] Connection closed");
                setConnected(false);
                clearInterval(heartbeatInterval);
                if (isSleepingRef.current) {
                    setServerSleeping(true);
                    return;
                }
                const sup = await fetchSupervisorStatus();
                if (sup?.sleeping) {
                    setIsSleeping(true);
                    setServerSleeping(true);
                    setServerStopped(true);
                    return;
                }
                if (sup?.supervised && !sup?.workerRunning && sup?.state !== 'starting') {
                    fetch(`${getServerHttpBase()}/__supervisor/wake`, { method: 'POST' }).catch(() => {});
                }
                reconnectTimeout = setTimeout(connect, 2000);
            };

            ws.onmessage = (e) => {
                try {
                    const evt = JSON.parse(e.data);
                    const timestampStr = evt.timestamp || evt.ts || new Date().toISOString();
                    const time = new Date(timestampStr).toLocaleTimeString();

                    if (evt.type === 'system:sync') {
                        if (evt.payload.workspaceDir) setWorkspaceDir(evt.payload.workspaceDir);
                        if (evt.payload.profile) setProfile(evt.payload.profile);
                        if (evt.payload.installedModels) setInstalledModels(evt.payload.installedModels);
                        if (evt.payload.modelCatalogStatus) setModelCatalogStatus(evt.payload.modelCatalogStatus);
                        if (evt.payload.visionStatus) setVisionStatus(evt.payload.visionStatus);
                        if (evt.payload.desktopStatus) {
                            setDesktopStatus(evt.payload.desktopStatus);
                            const pend = evt.payload.desktopStatus.pending || [];
                            if (pend.length > 0) setPendingAction(pend[pend.length - 1]);
                        }
                        if (evt.payload.modelScores) {
                            setModelScores(evt.payload.modelScores);
                        }
                        if (Array.isArray(evt.payload.triggers)) {
                            setTriggers(evt.payload.triggers);
                        } else if (ws.readyState === WebSocket.OPEN) {
                            try { ws.send(JSON.stringify({ type: 'trigger:list' })); } catch {}
                        }
                        if (evt.payload.plugins) {
                            window.aria_synced_plugins = evt.payload.plugins;
                            window.dispatchEvent(new CustomEvent('system:sync_data', { detail: evt.payload }));
                        }
                        if (evt.payload.history) {
                            const saved = localStorage.getItem('aria_chat_sessions');
                            if (!saved) {
                                const chatMsgs = evt.payload.history.map(h => ({
                                    id: h.ts || Math.random(),
                                    sender: h.role === 'assistant' ? 'ai' : 'user',
                                    text: h.content,
                                    timestamp: h.ts ? new Date(h.ts).toLocaleTimeString() : new Date().toLocaleTimeString(),
                                    pipeline: null
                                }));
                                const initialSession = {
                                    id: 'welcome',
                                    title: 'Welcome Chat',
                                    messages: [
                                        {
                                            id: 'welcome',
                                            sender: 'ai',
                                            text: 'Hello! I am Aria, your local workflow AI agent. How can I assist you today?',
                                            timestamp: new Date().toLocaleTimeString(),
                                            pipeline: null
                                        },
                                        ...chatMsgs
                                    ]
                                };
                                setSessions([initialSession]);
                                setActiveSessionId('welcome');
                                localStorage.setItem('aria_chat_sessions', JSON.stringify([initialSession]));
                                localStorage.setItem('aria_active_session_id', 'welcome');
                            }
                        }
                    }
                    else if (evt.type === 'system:notification') {
                        if (isMiniOrbMode) return;
                        const title = evt.payload?.title || 'Aria';
                        const body = evt.payload?.message || '';
                        if (body && typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
                            try {
                                new window.Notification(title, { body, icon: '/aria-star.png', tag: 'aria-direct-notify' });
                            } catch {}
                        }
                    }
                    else if (evt.type === 'system:workspace_changed') {
                        setWorkspaceDir(evt.payload.workspaceDir);
                        appendLog({
                            id: Date.now(),
                            type: 'log',
                            time,
                            level: 'success',
                            message: `Workspace directory updated to: ${evt.payload.workspaceDir}`
                        });
                    }
                    else if (evt.type === 'system:memory_cleared') {
                        setMessages([
                            {
                                id: 'welcome',
                                sender: 'ai',
                                text: 'Memory cleared. Ready for a new conversation!',
                                timestamp: new Date().toLocaleTimeString(),
                                pipeline: null
                            }
                        ]);
                        setProfile(prev => ({ ...prev, known_facts: [] }));
                    }
                    else if (evt.type === 'settings:pull_model_done') {
                        appendLog({
                            id: Date.now(),
                            type: 'log',
                            time,
                            level: evt.payload.success ? 'success' : 'error',
                            message: evt.payload.success
                                ? `Successfully pulled model: ${evt.payload.model}`
                                : `Failed to pull model: ${evt.payload.error}`
                        });
                        // Trigger page-level alert or reset pull status if needed
                        window.dispatchEvent(new CustomEvent('settings:pull_done', { detail: evt.payload }));
                    }
                    else if (evt.type === 'settings:installed_models') {
                        if (evt.payload.installedModels) setInstalledModels(evt.payload.installedModels);
                        if (evt.payload.modelCatalogStatus) setModelCatalogStatus(evt.payload.modelCatalogStatus);
                        if (evt.payload.modelScores) setModelScores(evt.payload.modelScores);
                        window.dispatchEvent(new CustomEvent('settings:models_refreshed', { detail: evt.payload }));
                    }
                    else if (evt.type === 'log') {
                        const cleanMsg = evt.message.replace(/\x1b\[[0-9;]*m/g, '');
                        const logObj = {
                            id: Date.now() + Math.random(),
                            type: 'log',
                            time,
                            level: evt.level.toLowerCase(),
                            message: cleanMsg
                        };
                        appendLog(logObj);
                        activeMessageLogsRef.current.push(logObj);

                        // Realtime stream logs to UI
                        setMessages(prev => prev.map(m => m.id === 'ai-pending' ? {
                            ...m,
                            logs: [...activeMessageLogsRef.current]
                        } : m));
                    }
                    else if (evt.type === 'stream:token') {
                        const tokenText = evt.payload?.token;
                        if (tokenText) {
                            setMessages(prev => prev.map(m => m.id === 'ai-pending' ? {
                                ...m,
                                text: m.text + tokenText
                            } : m));
                        }
                    }
                    // Handle Pipeline Events
                    else if (evt.type === 'input:received') {
                        activeMessageLogsRef.current = [];
                        resetStages();
                        setStage('input', `Prompt received: "${evt.payload.input}"`, 'done', { phase: 'Accepted' });
                        setStage('context', 'Preparing memory and workspace context...', 'active', { phase: 'Loading context' });
                    }
                    else if (evt.type === 'context:built') {
                        setStage('context', `${evt.payload.historySize} messages available`, 'done', { phase: 'Context ready' });
                        setStage('router', 'Classifying intent and selecting a mode...', 'active', { phase: 'Classifying' });
                    }
                    else if (evt.type === 'router:decided' || evt.type === 'router:pre_hit') {
                        const r = evt.payload.route || evt.payload;
                        const confidence = Number.isFinite(Number(r.confidence)) ? Number(r.confidence).toFixed(2) : 'n/a';
                        setStage('router', `Selected ${String(r.mode || 'unknown').toUpperCase()} mode · confidence ${confidence}`, 'done', { phase: 'Route selected' });
                        setStage('exec', 'Initializing execution...', 'active', { phase: 'Starting' });
                    }
                    else if (evt.type === 'exec:started') {
                        const mode = evt.payload?.mode || 'unknown';
                        setPipelineState(prev => ({ ...prev, execution: { ...prev.execution, mode } }));
                        setStage('exec', `Running ${String(mode).toUpperCase()} workflow`, 'active', { phase: 'Executing' });
                    }
                    else if (evt.type === 'exec:tool_called') {
                        const tool = evt.payload?.tool || 'tool';
                        setPipelineState(prev => ({
                            ...prev,
                            execution: { ...prev.execution, toolsCalled: prev.execution.toolsCalled + 1 },
                        }));
                        setStage('exec', `Running ${tool}${evt.payload.path ? ` · ${evt.payload.path}` : ''}`, 'active', { phase: 'Tool call' });
                    }
                    else if (evt.type === 'exec:tool_result') {
                        setPipelineState(prev => ({
                            ...prev,
                            execution: { ...prev.execution, toolsCompleted: prev.execution.toolsCompleted + 1 },
                        }));
                        setStage('exec', `${evt.payload?.tool || 'Tool'} completed`, 'active', { phase: 'Tool result' });
                    }
                    else if (evt.type === 'exec:tool_error') {
                        setStage('exec', `${evt.payload?.tool || 'Tool'} failed: ${evt.payload?.error || 'unknown error'}`, 'active', { phase: 'Recovering', badge: 'RETRY' });
                    }
                    else if (evt.type === 'agent:step') {
                        const phase = evt.payload?.phase || 'thinking';
                        const detail = evt.payload?.detail || `Step ${evt.payload?.step || 1}`;
                        setStage('exec', detail, phase === 'done' ? 'done' : 'active', {
                            phase: 'Agent Loop',
                            badge: phase === 'executing' ? 'TOOL' : phase === 'done' ? 'DONE' : 'STEP',
                        });
                    }
                    else if (evt.type === 'reflect:plan_created') {
                        setStage('exec', 'Execution plan created', 'active', { phase: 'Plan ready' });
                    }
                    else if (evt.type === 'reflect:plan_critiqued') {
                        setStage('exec', 'Reviewing the plan before execution', 'active', { phase: 'Plan review' });
                    }
                    else if (evt.type === 'reflect:self_correction') {
                        setPipelineState(prev => ({
                            ...prev,
                            execution: { ...prev.execution, retries: prev.execution.retries + 1 },
                        }));
                        setStage('exec', evt.payload?.message || 'Revising the plan after an execution issue', 'active', { phase: 'Self-correction', badge: 'RETRY' });
                    }
                    else if (evt.type === 'exec:done') {
                        setStage('exec', 'Execution completed', 'done', { phase: 'Complete' });
                        setStage('reflect', 'Saving trace and updating memory...', 'active', { phase: 'Recording' });
                    }
                    else if (evt.type === 'reflect:verification_done') {
                        const ok = Boolean(evt.payload?.success);
                        setStage('exec', `Verification ${ok ? 'passed' : 'reported issues'}${evt.payload?.fileCount ? ` · ${evt.payload.fileCount} files` : ''}`, 'active', {
                            phase: 'Verification',
                            badge: ok ? 'VERIFIED' : 'CHECK',
                        });
                    }
                    else if (evt.type === 'agent:auto_status' && evt.payload) {
                        const { phase, label, triggerId } = evt.payload;
                        if (phase === 'started') {
                            setMessages(prev => prev.some(m => m.id === 'ai-pending') ? prev : [
                                ...prev,
                                {
                                    id: 'ai-pending',
                                    sender: 'ai',
                                    text: '',
                                    timestamp: new Date().toLocaleTimeString(),
                                    logs: [],
                                    autoTag: label || (triggerId ? 'Auto task running…' : 'Continuing task…'),
                                    pipeline: {
                                        input: { status: 'active', detail: label || 'Auto task started', badge: 'AUTO' },
                                        context: { status: '', detail: '-', badge: '-' },
                                        router: { status: '', detail: '-', badge: '-' },
                                        exec: { status: '', detail: '-', badge: '-' },
                                        reflect: { status: '', detail: '-', badge: '-' },
                                        output: { status: '', detail: '-', badge: '-' },
                                    },
                                },
                            ]);
                        }
                    }
                    else if (evt.type === 'output:ready') {
                        const finalOut = evt.payload?.output || '';
                        const spokenOut = evt.payload?.spokenText || '';
                        announcePipelineUpdate(true, finalOut, spokenOut);
                        setStage('reflect', 'Trace and conversation memory updated', 'done', { phase: 'Recorded' });
                        setStage('output', 'Response delivered', 'done', { phase: 'Complete' });
                        updatePipelineMeta({ runStatus: 'completed', completedAt: Date.now() });

                        // Finalize current ai pending message, OR append a new AI bubble for autonomous/trigger runs
                        setMessages(prev => {
                            if (prev.some(m => m.id === 'ai-pending')) {
                                return prev.map(m => m.id === 'ai-pending' ? {
                                    ...m,
                                    text: m.text || finalOut || 'Response delivered.',
                                    id: Date.now() + Math.random(),
                                    logs: [...activeMessageLogsRef.current],
                                } : m);
                            }
                            if (!finalOut) return prev;
                            return [
                                ...prev,
                                {
                                    id: Date.now() + Math.random(),
                                    sender: 'ai',
                                    text: finalOut,
                                    timestamp: new Date().toLocaleTimeString(),
                                    logs: [...activeMessageLogsRef.current],
                                },
                            ];
                        });
                    }
                    else if (evt.type === 'system:error') {
                        announcePipelineUpdate(false, evt.payload?.error ? `Task failed: ${evt.payload.error}` : '');
                        const errorStage = String(evt.payload?.stage || '').toLowerCase();
                        const stageId = errorStage.includes('input') ? 'input'
                            : errorStage.includes('context') ? 'context'
                                : errorStage.includes('router') ? 'router' : 'exec';
                        setStage(stageId, `Failed: ${evt.payload?.error || 'Unknown pipeline error'}`, 'error', { phase: 'Failed' });
                        updatePipelineMeta({ runStatus: 'failed', completedAt: Date.now() });
                        if (stageId !== 'reflect') setStage('reflect', 'Skipped after failure', 'idle', { phase: 'Skipped' });
                        setStage('output', 'Response unavailable', 'error', { phase: 'Failed' });
                        setMessages(prev => prev.map(m => m.id === 'ai-pending' ? {
                            ...m,
                            id: Date.now() + Math.random(),
                            text: (m.text ? m.text + '\n\n' : '') + `[Pipeline Error]: ${evt.payload.error}`,
                            logs: [...activeMessageLogsRef.current]
                        } : m));
                    }
                    else if (evt.type === 'workbench:files_list') {
                        window.dispatchEvent(new CustomEvent('workbench:files_list', { detail: evt.payload.files }));
                    }
                    else if (evt.type === 'workbench:terminal_output') {
                        window.dispatchEvent(new CustomEvent('workbench:terminal_output', { detail: evt.payload }));
                    }
                    else if (evt.type === 'workbench:terminal_done') {
                        window.dispatchEvent(new CustomEvent('workbench:terminal_done', { detail: evt.payload }));
                    }
                    else if (evt.type === 'workbench:save_done') {
                        window.dispatchEvent(new CustomEvent('workbench:save_done', { detail: evt.payload }));
                    }
                    else if (evt.type === 'workbench:create_done') {
                        window.dispatchEvent(new CustomEvent('workbench:create_done', { detail: evt.payload }));
                    }
                    else if (evt.type === 'workbench:delete_done') {
                        window.dispatchEvent(new CustomEvent('workbench:delete_done', { detail: evt.payload }));
                    }
                    else if (evt.type === 'workbench:execute_done') {
                        window.dispatchEvent(new CustomEvent('workbench:execute_done', { detail: evt.payload }));
                    }
                    else if (evt.type === 'vision:status') {
                        setVisionStatus(evt.payload);
                        window.dispatchEvent(new CustomEvent('vision:status', { detail: evt.payload }));
                    }
                    else if (evt.type === 'vision:window') {
                        window.dispatchEvent(new CustomEvent('vision:window', { detail: evt.payload }));
                    }
                    else if (evt.type === 'vision:captured' || evt.type === 'vision:capture_done') {
                        window.dispatchEvent(new CustomEvent('vision:captured', { detail: evt.payload }));
                    }
                    else if (evt.type === 'vision:ocr') {
                        window.dispatchEvent(new CustomEvent('vision:ocr', { detail: evt.payload }));
                    }
                    else if (evt.type === 'vision:result') {
                        setVisionStatus(prev => ({ ...prev, latestContext: evt.payload, latestWindow: evt.payload.activeWindow || prev.latestWindow }));
                        window.dispatchEvent(new CustomEvent('vision:result', { detail: evt.payload }));
                    }
                    else if (evt.type === 'vision:error') {
                        window.dispatchEvent(new CustomEvent('vision:error', { detail: evt.payload }));
                    }
                    else if (evt.type === 'stt:result') {
                        window.dispatchEvent(new CustomEvent('stt:result', { detail: evt.payload }));
                    }
                    else if (evt.type === 'stt:error') {
                        window.dispatchEvent(new CustomEvent('stt:error', { detail: evt.payload }));
                    }
                    else if (evt.type === 'tts:audio') {
                        window.dispatchEvent(new CustomEvent('tts:audio', { detail: evt.payload }));
                    }
                    else if (evt.type === 'tts:error') {
                        window.dispatchEvent(new CustomEvent('tts:error', { detail: evt.payload }));
                    }
                    else if (evt.type === 'desktop:status') {
                        setDesktopStatus(evt.payload);
                        const pipe = evt.payload?.pipeline;
                        if (pipe && Array.isArray(pipe.stages) && pipe.status === 'running') {
                            const total = pipe.stages.length;
                            if (pipe.goalVerification?.status === 'running') {
                                setStage(
                                    'exec',
                                    pipe.goalVerification.lastError
                                        ? `Verifying (${pipe.goalVerification.attempts}): ${pipe.goalVerification.lastError}`
                                        : `Verifying final result (pass ${pipe.goalVerification.attempts || 1})`,
                                    'active',
                                    { phase: 'Desktop', badge: 'CHECK' }
                                );
                            } else {
                                const curIdx = pipe.stages.findIndex(s => ['running', 'waiting', 'retrying'].includes(s.status));
                                if (curIdx >= 0) {
                                    const cur = pipe.stages[curIdx];
                                    const verb = cur.status === 'waiting'
                                        ? 'Waiting'
                                        : cur.status === 'retrying'
                                            ? 'Retrying'
                                            : 'Running';
                                    const badge = cur.status === 'waiting'
                                        ? 'WAIT'
                                        : cur.status === 'retrying'
                                            ? 'RETRY'
                                            : `S${curIdx + 1}/${total}`;
                                    setStage(
                                        'exec',
                                        `${verb} ${curIdx + 1}/${total}: ${cur.name}`,
                                        'active',
                                        { phase: 'Desktop', badge }
                                    );
                                }
                            }
                        }
                        window.dispatchEvent(new CustomEvent('desktop:status', { detail: evt.payload }));
                    }
                    else if (evt.type === 'desktop:confirm_required') {
                        setPendingAction(evt.payload);
                        window.dispatchEvent(new CustomEvent('desktop:confirm_required', { detail: evt.payload }));
                    }
                    else if (evt.type === 'desktop:executed' || evt.type === 'desktop:rejected' || evt.type === 'desktop:approve_done' || evt.type === 'desktop:reject_done') {
                        setPendingAction(null);
                        window.dispatchEvent(new CustomEvent('desktop:done', { detail: evt.payload }));
                    }
                    else if (evt.type === 'desktop:uia_result') {
                        window.dispatchEvent(new CustomEvent('desktop:uia_result', { detail: evt.payload }));
                    }
                    else if (evt.type === 'desktop:error') {
                        window.dispatchEvent(new CustomEvent('desktop:error', { detail: evt.payload }));
                    }
                    else if (evt.type === 'system:profile_updated') {
                        if (evt.payload.profile) setProfile(evt.payload.profile);
                    }
                    else if (evt.type === 'system:sleep_state') {
                        const isNowSleeping = Boolean(evt.payload?.sleeping);
                        setServerSleeping(isNowSleeping);
                        if (evt.payload?.processStopped) setServerStopped(true);
                    }
                    else if (evt.type === 'chat:session_named' && evt.payload?.sessionId) {
                        const { sessionId, title, iconCategory } = evt.payload;
                        setSessions(prev => {
                            const updated = prev.map(s => s.id === sessionId ? {
                                ...s,
                                title: title || s.title,
                                iconCategory: iconCategory || s.iconCategory || 'chat',
                                aiNamed: true,
                            } : s);
                            localStorage.setItem('aria_chat_sessions', JSON.stringify(updated));
                            return updated;
                        });
                    }
                    else if (evt.type === 'model:scores' && evt.payload) {
                        setModelScores(evt.payload);
                    }
                    else if (['trigger:list', 'trigger:created', 'trigger:updated', 'trigger:cancelled', 'trigger:fired'].includes(evt.type) && evt.payload) {
                        if (Array.isArray(evt.payload.triggers)) {
                            setTriggers(evt.payload.triggers);
                        }
                    }
                    else if (evt.type === 'notification:external' && evt.payload) {
                        const n = evt.payload;
                        const isSelf = String(n.sourceName || n.appName || '').toLowerCase() === 'aria';
                        if (!isSelf && n.isNew !== false && n.spokenText && !isMiniOrbMode) {
                            const shouldSpeak = Boolean(
                                chatVoiceOutputRef.current
                                || activePageRef.current === 'orb'
                                || (profileRef.current?.preferences?.taskSpeech ?? false)
                            );
                            if (shouldSpeak) {
                                speakWithAriaVoice(n.spokenText, { allowOnOrb: true });
                            }
                        }
                    }
                    else if (evt.type === 'chat:queued') {
                        // User sent a message while a generation was running — show queued notice
                        const queuedMsg = {
                            id: Date.now() + Math.random(),
                            sender: 'ai',
                            text: evt.payload?.message || '⏳ Your message has been queued and will be answered next.',
                            timestamp: new Date().toLocaleTimeString(),
                            pipeline: null
                        };
                        setMessages(prev => {
                            const withoutPending = prev.filter(m => m.id !== 'ai-pending');
                            return [...withoutPending, queuedMsg];
                        });
                    }
                } catch (err) {
                    console.error("Error parsing WebSocket message:", err);
                }
            };
        };

        const handleReconnectEvent = () => {
            console.log("[WebSocket] Manual reconnect requested to abort active generation");
            clearTimeout(reconnectTimeout);
            clearInterval(heartbeatInterval);
            if (wsRef.current) {
                const oldWs = wsRef.current;
                oldWs.onclose = null;
                oldWs.onerror = null;
                oldWs.close();
                wsRef.current = null;
            }
            setConnected(false);
            connect();
        };
        window.addEventListener('system:reconnect_ws', handleReconnectEvent);

        connect();

        return () => {
            window.removeEventListener('system:reconnect_ws', handleReconnectEvent);
            console.log("[WebSocket] Cleaning up connection");
            clearTimeout(reconnectTimeout);
            clearInterval(heartbeatInterval);
            if (wsRef.current) {
                wsRef.current.onopen = null;
                wsRef.current.onclose = null;
                wsRef.current.onmessage = null;
                wsRef.current.close();
                wsRef.current = null;
            }
        };
    }, []);

    const sendWsCommand = (payload) => {
        if (!connected || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        wsRef.current.send(JSON.stringify(payload));
    };

    const toggleVision = () => sendWsCommand(
        visionStatus?.enabled
            ? { type: 'vision:stop', deleteTemp: false }
            : {
                type: 'vision:start',
                options: {
                    allowLocalOcr: visionStatus?.allowLocalOcr ?? true,
                    allowCloudOcr: visionStatus?.allowCloudOcr ?? true,
                    allowCloudVision: visionStatus?.allowCloudVision ?? true,
                    captureMode: visionStatus?.captureMode || 'active_window',
                    persistCaptures: visionStatus?.persistCaptures ?? false,
                },
            }
    );

    const toggleDesktop = () => sendWsCommand(
        desktopStatus?.enabled
            ? { type: 'desktop:disable' }
            : { type: 'desktop:enable', options: { requireConfirmation: desktopStatus?.requireConfirmation ?? true } }
    );

    const togglePermissionPolicy = (explicitVal) => {
        const nextConfirm = typeof explicitVal === 'boolean'
            ? explicitVal
            : !(desktopStatus?.requireConfirmation ?? true);
        sendWsCommand({ type: 'desktop:set_policy', policy: { requireConfirmation: nextConfirm } });
    };

    const [navCollapsed, setNavCollapsed] = useState(() => {
        try { return localStorage.getItem('aria_nav_collapsed') === '1'; } catch { return false; }
    });
    const [isSleeping, setIsSleeping] = useState(false);
    const [serverSleeping, setServerSleeping] = useState(false);
    const [serverStopped, setServerStopped] = useState(false);
    const [wakingServer, setWakingServer] = useState(false);
    const isSleepingRef = useRef(false);
    const pipelineRunningRef = useRef(false);
    const idleTimerRef = useRef(null);

    useEffect(() => {
        isSleepingRef.current = isSleeping;
    }, [isSleeping]);

    useEffect(() => {
        pipelineRunningRef.current = pipelineState?.runStatus === 'running' || Boolean(pendingAction);
    }, [pipelineState?.runStatus, pendingAction]);

    const getServerHttpBase = () => getBackendHttpBase();

    const fetchSupervisorStatus = async () => {
        try {
            const res = await fetch(`${getServerHttpBase()}/__supervisor/status`, { cache: 'no-store' });
            if (!res.ok) return null;
            return await res.json();
        } catch {
            return null;
        }
    };

    // On page load, detect if supervisor already has the server stopped/sleeping
    useEffect(() => {
        fetchSupervisorStatus().then((sup) => {
            if (sup?.sleeping) {
                setIsSleeping(true);
                setServerSleeping(true);
                setServerStopped(true);
            } else if (sup?.supervised && !sup?.workerRunning && sup?.state !== 'starting') {
                fetch(`${getServerHttpBase()}/__supervisor/wake`, { method: 'POST' }).catch(() => {});
            }
        });
    }, []);

    const enterSleepMode = async (reason = 'manual') => {
        if (reason === 'idle' && pipelineRunningRef.current) return;
        try {
            const res = await fetch(`${getServerHttpBase()}/__supervisor/sleep`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason, force: reason !== 'idle' }),
            });
            if (res.status === 409) return;
            setIsSleeping(true);
            isSleepingRef.current = true;
            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                try { wsRef.current.send(JSON.stringify({ type: 'system:sleep', reason })); } catch {}
            }
            if (res.ok) {
                setServerSleeping(true);
                setServerStopped(true);
            }
        } catch {
            // Running without supervisor (direct mode) — WS sleep handles low-power mode
            setIsSleeping(true);
            isSleepingRef.current = true;
            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                try { wsRef.current.send(JSON.stringify({ type: 'system:sleep', reason })); } catch {}
            }
        }
    };

    const wakeFromSleep = async () => {
        if (wakingServer) return;
        setWakingServer(true);
        let wokeViaSupervisor = false;
        try {
            const res = await fetch(`${getServerHttpBase()}/__supervisor/wake`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
            });
            if (res.ok) {
                wokeViaSupervisor = true;
            }
        } catch {
            // Direct mode without supervisor
        }
        setIsSleeping(false);
        isSleepingRef.current = false;
        setServerSleeping(false);
        setServerStopped(false);
        setWakingServer(false);
        if (wokeViaSupervisor || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
            window.dispatchEvent(new CustomEvent('system:reconnect_ws'));
        } else {
            try { wsRef.current.send(JSON.stringify({ type: 'system:wake' })); } catch {}
        }
    };

    // Idle detector: after 5 min (or localStorage aria_sleep_timeout_ms), sleep app + backend
    useEffect(() => {
        if (isSleeping) return;
        const getTimeout = () => {
            try {
                const raw = Number(localStorage.getItem('aria_sleep_timeout_ms'));
                if (Number.isFinite(raw) && raw >= 15_000) return raw;
            } catch {}
            return 5 * 60_000;
        };
        const resetTimer = () => {
            clearTimeout(idleTimerRef.current);
            idleTimerRef.current = setTimeout(() => {
                if (pipelineRunningRef.current) {
                    resetTimer();
                    return;
                }
                enterSleepMode('idle');
            }, getTimeout());
        };
        const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
        events.forEach(ev => window.addEventListener(ev, resetTimer, { passive: true }));
        resetTimer();
        return () => {
            clearTimeout(idleTimerRef.current);
            events.forEach(ev => window.removeEventListener(ev, resetTimer));
        };
    }, [isSleeping, pipelineState?.runStatus]);

    // Tauri global shortcut wake (Ctrl+Space) & native WebView2 Notification permission
    useEffect(() => {
        if (!isTauriRuntime()) return;
        if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'default') {
            try { window.Notification.requestPermission().catch(() => {}); } catch {}
        }
        let unlisten = null;
        let cancelled = false;
        import('@tauri-apps/api/event').then(({ listen }) => {
            if (cancelled) return;
            listen('aria:global-wake', () => {
                if (isSleepingRef.current) wakeFromSleep();
                setActivePage('orb');
            }).then((fn) => {
                if (cancelled) fn();
                else unlisten = fn;
            });
        }).catch(() => {});
        return () => {
            cancelled = true;
            try { unlisten?.(); } catch {}
        };
    }, []);

    const isMiniOrbMode = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mode') === 'mini-orb';

    const toggleMiniOrbWindow = async () => {
        if (!isTauriRuntime()) return;
        try {
            const { invoke } = await import('@tauri-apps/api/core');
            await invoke('toggle_mini_orb');
        } catch {}
    };

    const openMainFromMiniOrb = async () => {
        if (!isTauriRuntime()) return;
        try {
            const { invoke } = await import('@tauri-apps/api/core');
            await invoke('show_main_dashboard');
        } catch {}
    };

    if (isMiniOrbMode) {
        return <MiniOrbWidget connected={connected} onOpenDashboard={openMainFromMiniOrb} />;
    }

    const toggleNavCollapsed = () => {
        setNavCollapsed(prev => {
            const next = !prev;
            try { localStorage.setItem('aria_nav_collapsed', next ? '1' : '0'); } catch {}
            return next;
        });
    };

    return (
        <div className={`app-workspace-layout${navCollapsed ? ' nav-collapsed' : ''}`}>
            <Navbar
                activePage={activePage}
                setActivePage={setActivePage}
                connected={connected}
                workspaceDir={workspaceDir}
                visionStatus={visionStatus}
                onToggleVision={toggleVision}
                desktopStatus={desktopStatus}
                onToggleDesktop={toggleDesktop}
                onTogglePermission={togglePermissionPolicy}
                collapsed={navCollapsed}
                onToggleCollapse={toggleNavCollapsed}
            />

            <main className="main-content-viewport">
                <Suspense fallback={null}>
                {activePage === 'orb' && (
                    <OrbPage
                        messages={messages}
                        setMessages={setMessages}
                        connected={connected}
                        wsRef={wsRef}
                        profile={profile}
                        orbSentPrompt={orbSentPrompt}
                        setOrbSentPrompt={setOrbSentPrompt}
                        desktopStatus={desktopStatus}
                        onTogglePermission={togglePermissionPolicy}
                    />
                )}
                {activePage === 'chat' && (
                    <ChatPage
                        messages={messages}
                        setMessages={setMessages}
                        connected={connected}
                        wsRef={wsRef}
                        sessions={sessions}
                        activeSessionId={activeSessionId}
                        createNewSession={createNewSession}
                        changeActiveSession={changeActiveSession}
                        deleteSession={deleteSession}
                        visionStatus={visionStatus}
                        desktopStatus={desktopStatus}
                        onToggleVision={toggleVision}
                        onToggleDesktop={toggleDesktop}
                        onTogglePermission={togglePermissionPolicy}
                        chatVoiceOutput={chatVoiceOutput}
                        onToggleChatVoiceOutput={toggleChatVoiceOutput}
                    />
                )}
                 {activePage === 'workbench' && (
                    <WorkbenchPage
                        pipelineState={pipelineState}
                        connected={connected}
                        workspaceDir={workspaceDir}
                        profile={profile}
                        logs={logs}
                        wsRef={wsRef}
                        installedModels={installedModels}
                        visionStatus={visionStatus}
                        desktopStatus={desktopStatus}
                        modelScores={modelScores}
                        triggers={triggers}
                    />
                )}
                {activePage === 'history' && (
                    <HistoryPage
                        sessions={sessions}
                        activeSessionId={activeSessionId}
                        changeActiveSession={changeActiveSession}
                        deleteSession={deleteSession}
                        logs={logs}
                        wsRef={wsRef}
                    />
                )}
                {activePage === 'settings' && (
                    <SettingsPage
                        profile={profile}
                        workspaceDir={workspaceDir}
                        wsRef={wsRef}
                        connected={connected}
                        installedModels={installedModels}
                        modelCatalogStatus={modelCatalogStatus}
                        modelScores={modelScores}
                    />
                )}
                </Suspense>
            </main>

            <Suspense fallback={null}>
                <LogTerminal logs={logs} setLogs={setLogs} />
            </Suspense>

            {pendingAction && (
                <div style={{
                    position: 'fixed',
                    bottom: '24px',
                    right: '24px',
                    zIndex: 9999,
                    width: 'min(420px, calc(100vw - 32px))',
                    background: 'rgba(15, 23, 42, 0.96)',
                    border: `1px solid ${pendingAction.highRisk ? 'rgba(248, 113, 113, 0.7)' : 'rgba(34, 211, 238, 0.65)'}`,
                    borderRadius: '14px',
                    padding: '16px',
                    boxShadow: '0 18px 45px rgba(0,0,0,0.55)',
                    color: '#f8fafc',
                    backdropFilter: 'blur(12px)',
                }}>
                    <div style={{ fontWeight: 700, fontSize: '14px', marginBottom: '6px', color: pendingAction.highRisk ? '#fca5a5' : '#22d3ee' }}>
                        {pendingAction.highRisk ? '⚠️ High-Risk Desktop Action Confirmation' : '🖱️ Confirm Desktop Action'}
                    </div>
                    <div style={{ fontSize: '13px', color: '#cbd5e1', marginBottom: '8px' }}>
                        {pendingAction.summary}
                    </div>
                    <div style={{ maxHeight: '140px', overflowY: 'auto', fontSize: '12px', background: 'rgba(2,6,23,0.75)', padding: '8px', borderRadius: '8px', marginBottom: '12px' }}>
                        {(pendingAction.steps || []).map((s, idx) => (
                            <div key={idx} style={{ padding: '2px 0', color: '#e2e8f0' }}>
                                {idx + 1}. <strong>{s.action}</strong>{' '}
                                <span style={{ color: '#94a3b8' }}>
                                    {s.app ? `(${s.app})` : s.target ? `"${s.target}" @ (${s.x}, ${s.y})` : s.text ? `"${s.text}"` : s.keys ? s.keys.join('+') : s.direction ? `${s.direction} x${s.amount}` : ''}
                                </span>
                            </div>
                        ))}
                    </div>
                    <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                        <button
                            type="button"
                            onClick={() => {
                                wsRef.current?.send(JSON.stringify({ type: 'desktop:reject', actionId: pendingAction.id }));
                                setPendingAction(null);
                            }}
                            style={{ padding: '7px 14px', borderRadius: '8px', border: '1px solid rgba(148,163,184,0.35)', background: 'rgba(30,41,59,0.8)', color: '#e2e8f0', cursor: 'pointer', fontSize: '12px' }}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                wsRef.current?.send(JSON.stringify({ type: 'desktop:approve', actionId: pendingAction.id }));
                                setPendingAction(null);
                            }}
                            style={{ padding: '7px 14px', borderRadius: '8px', border: '1px solid rgba(34,211,238,0.7)', background: 'rgba(6,182,212,0.28)', color: '#ecfeff', cursor: 'pointer', fontWeight: 600, fontSize: '12px' }}
                        >
                            Approve &amp; Run
                        </button>
                    </div>
                </div>
            )}

            {!isSleeping && (
                <div style={{ position: 'fixed', top: 14, right: 16, zIndex: 1200, display: 'flex', alignItems: 'center', gap: 8 }}>
                    {isTauriRuntime() && (
                        <button
                            type="button"
                            className="floating-sleep-btn"
                            style={{ position: 'static' }}
                            onClick={() => {
                                window.playUISound?.('click');
                                toggleMiniOrbWindow();
                            }}
                            title="Toggle Floating Mini-Orb"
                            aria-label="Toggle Floating Mini-Orb"
                        >
                            <span className="expanding-capsule-icon">✦</span>
                            <span className="expanding-capsule-label">Mini Orb</span>
                        </button>
                    )}
                    <button
                        type="button"
                        className="floating-sleep-btn"
                        style={{ position: 'static' }}
                        onClick={() => {
                            window.playUISound?.('click');
                            enterSleepMode('manual');
                        }}
                        title="Enter Sleep Mode"
                        aria-label="Enter sleep mode"
                    >
                        <span className="expanding-capsule-icon">
                            <Moon size={14} strokeWidth={2.1} />
                        </span>
                        <span className="expanding-capsule-label">Sleep Mode</span>
                        <span className="expanding-capsule-pill">AOD</span>
                    </button>
                </div>
            )}

            {isSleeping && (
                <Suspense fallback={null}>
                    <SleepClock
                        onWake={wakeFromSleep}
                        serverSleeping={serverSleeping}
                        serverStopped={serverStopped}
                        wakingServer={wakingServer}
                    />
                </Suspense>
            )}
        </div>
    );
}

export default App;
