import { useState, useEffect, useRef } from 'react';
import {
    CalendarDays,
    CloudSun,
    Sun,
    CloudFog,
    CloudRain,
    Snowflake,
    Zap,
    BatteryCharging,
    BatteryMedium,
    SlidersHorizontal,
    Clock,
    Volume2,
    VolumeX,
    Contrast,
    Grid3X3,
    Sparkles,
    ChevronUp,
    ChevronDown,
    X,
    Power,
} from './animated-icons/lucide';
import InteractiveGrid from './InteractiveGrid';
import './SleepClock.css';

const DialTicks = ({ radius, activeVal }) => {
    return Array.from({ length: 60 }).map((_, i) => {
        const isMajor = i % 5 === 0;
        const isActive = i === activeVal;
        return (
            <div
                key={i}
                className={`${isMajor ? 'sc-tick major' : 'sc-tick'} ${isActive ? 'active-tick' : ''}`}
                style={{
                    transform: `translate(-50%, -50%) rotate(${i * 6}deg) translateY(-${radius}px)`,
                }}
            >
                {isMajor && <span className="sc-tick-label">{String(i).padStart(2, '0')}</span>}
                {isActive && <div className="sc-tick-glow-dot" />}
            </div>
        );
    });
};

const WidgetCard = ({ className = '', children, span2 = false }) => {
    const cardRef = useRef(null);

    const handleMouseMove = (e) => {
        const card = cardRef.current;
        if (!card) return;
        const rect = card.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const xc = rect.width / 2;
        const yc = rect.height / 2;
        const rotateX = ((yc - y) / yc) * 6;
        const rotateY = ((x - xc) / xc) * 6;
        card.style.transform = `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateY(-2px)`;
        card.style.setProperty('--mx', `${(x / rect.width) * 100}%`);
        card.style.setProperty('--my', `${(y / rect.height) * 100}%`);
    };

    const handleMouseLeave = () => {
        const card = cardRef.current;
        if (!card) return;
        card.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) translateY(0px)';
        card.style.setProperty('--mx', '50%');
        card.style.setProperty('--my', '50%');
    };

    return (
        <div
            ref={cardRef}
            className={`sc-widget-card ${span2 ? 'sc-widget-span-2' : ''} ${className}`}
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
        >
            {children}
        </div>
    );
};

function WeatherIcon({ kind, size = 24 }) {
    const cls = 'sc-weather-icon';
    switch (kind) {
        case 'sun': return <Sun size={size} className={cls} />;
        case 'fog': return <CloudFog size={size} className={cls} />;
        case 'rain': return <CloudRain size={size} className={cls} />;
        case 'snow': return <Snowflake size={size} className={cls} />;
        case 'storm': return <Zap size={size} className={cls} />;
        default: return <CloudSun size={size} className={cls} />;
    }
}

export function SleepClock({ onWake, serverSleeping = false, serverStopped = false, wakingServer = false }) {
    const [hourText, setHourText] = useState('00');
    const [minText, setMinText] = useState('00');
    const [secText, setSecText] = useState('00');
    const [dayText, setDayText] = useState('');
    const [dateText, setDateText] = useState('');

    const [use24h, setUse24h] = useState(true);
    const [soundEnabled, setSoundEnabled] = useState(false);
    const [orbsEnabled, setOrbsEnabled] = useState(true);
    const [accentColor, setAccentColor] = useState('#ff3e3e');
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [matrixEnabled, setMatrixEnabled] = useState(true);
    const [zenMode, setZenMode] = useState(false);
    const [panelOpen, setPanelOpen] = useState(false);

    const [batteryPercent, setBatteryPercent] = useState(100);
    const [batteryIsCharging, setBatteryIsCharging] = useState(false);

    const [weatherData, setWeatherData] = useState({
        temp: '—°C',
        status: 'LOADING...',
        kind: 'cloud-sun',
        high: '—',
        low: '—',
        wind: '—',
    });

    const dialOuterRef = useRef(null);
    const dialInnerRef = useRef(null);
    const orb1Ref = useRef(null);
    const rafRef = useRef(null);
    const audioCtxRef = useRef(null);
    const mouseCoordsRef = useRef({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    const orbCoordsRef = useRef({ x: 0, y: 0 });
    const use24hRef = useRef(use24h);
    const soundEnabledRef = useRef(soundEnabled);
    const lastRenderedSecRef = useRef(-1);

    useEffect(() => { use24hRef.current = use24h; }, [use24h]);
    useEffect(() => { soundEnabledRef.current = soundEnabled; }, [soundEnabled]);

    // Wake on Escape key
    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') {
                if (settingsOpen) setSettingsOpen(false);
                else onWake?.();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onWake, settingsOpen]);

    useEffect(() => {
        const handleMove = (e) => {
            mouseCoordsRef.current = { x: e.clientX, y: e.clientY };
        };
        window.addEventListener('mousemove', handleMove);
        return () => window.removeEventListener('mousemove', handleMove);
    }, []);

    const ensureAudio = () => {
        if (!audioCtxRef.current) {
            audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)();
        }
    };

    const playTone = (fStart, fEnd, dur, vol, type = 'sine') => {
        try {
            ensureAudio();
            const ctx = audioCtxRef.current;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(fStart, ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(fEnd, ctx.currentTime + dur);
            gain.gain.setValueAtTime(vol, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + dur + 0.01);
        } catch {}
    };

    const playTick = () => {
        if (soundEnabledRef.current) playTone(1200, 80, 0.04, 0.04);
    };

    const playClick = () => {
        if (soundEnabledRef.current) playTone(2000, 150, 0.03, 0.04);
    };

    useEffect(() => {
        const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
        const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

        const loop = () => {
            const now = new Date();
            const h = now.getHours();
            const m = now.getMinutes();
            const s = now.getSeconds();
            const ms = now.getMilliseconds();
            const totalSec = h * 3600 + m * 60 + s + ms / 1000;

            if (dialOuterRef.current) {
                dialOuterRef.current.style.transform = `translate(-50%, -50%) rotate(${90 - totalSec * 6}deg)`;
            }
            if (dialInnerRef.current) {
                dialInnerRef.current.style.transform = `translate(-50%, -50%) rotate(${90 - totalSec / 10}deg)`;
            }

            const orb = orbCoordsRef.current;
            const target = mouseCoordsRef.current;
            const nx = (target.x - window.innerWidth / 2) / (window.innerWidth / 2 || 1);
            const ny = (target.y - window.innerHeight / 2) / (window.innerHeight / 2 || 1);
            orb.x += (nx * 35 - orb.x) * 0.08;
            orb.y += (ny * 35 - orb.y) * 0.08;
            if (orb1Ref.current) {
                orb1Ref.current.style.transform = `translate(calc(-50% + ${orb.x}px), calc(-50% + ${orb.y}px))`;
            }

            const displayH = use24hRef.current ? h : h % 12 || 12;
            setHourText(String(displayH).padStart(2, '0'));
            setMinText(String(m).padStart(2, '0'));
            setSecText(String(s).padStart(2, '0'));
            setDayText(DAYS[now.getDay()]);
            setDateText(`${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`);

            if (s !== lastRenderedSecRef.current) {
                playTick();
                lastRenderedSecRef.current = s;
            }
            rafRef.current = requestAnimationFrame(loop);
        };

        rafRef.current = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(rafRef.current);
    }, []);

    useEffect(() => {
        let batInst = null;
        const applyBat = (b) => {
            setBatteryPercent(Math.round(b.level * 100));
            setBatteryIsCharging(Boolean(b.charging));
        };
        if (navigator.getBattery) {
            navigator.getBattery().then((bat) => {
                batInst = bat;
                applyBat(bat);
                bat.addEventListener('levelchange', () => applyBat(bat));
                bat.addEventListener('chargingchange', () => applyBat(bat));
            }).catch(() => {});
        }
        return () => { batInst = null; };
    }, []);

    useEffect(() => {
        if (!navigator.geolocation) {
            setWeatherData(prev => ({ ...prev, status: 'OFFLINE' }));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const { latitude, longitude } = pos.coords;
                fetch(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true&daily=weathercode,temperature_2m_max,temperature_2m_min&timezone=auto`)
                    .then(r => r.json())
                    .then(data => {
                        const code = data.current_weather.weathercode;
                        let status = 'CLEAR';
                        let kind = 'sun';
                        if (code === 0) { status = 'CLEAR'; kind = 'sun'; }
                        else if (code <= 3) { status = 'CLOUDY'; kind = 'cloud-sun'; }
                        else if (code <= 48) { status = 'FOGGY'; kind = 'fog'; }
                        else if (code <= 67) { status = 'RAINY'; kind = 'rain'; }
                        else if (code <= 77) { status = 'SNOWY'; kind = 'snow'; }
                        else { status = 'STORM'; kind = 'storm'; }
                        setWeatherData({
                            temp: `${Math.round(data.current_weather.temperature)}°C`,
                            status,
                            kind,
                            high: `${Math.round(data.daily.temperature_2m_max[0])}°`,
                            low: `${Math.round(data.daily.temperature_2m_min[0])}°`,
                            wind: `${Math.round(data.current_weather.windspeed)} km/h`,
                        });
                    })
                    .catch(() => setWeatherData(prev => ({ ...prev, status: 'UNAVAILABLE', temp: '—°C' })));
            },
            () => setWeatherData(prev => ({ ...prev, status: 'NO GPS', temp: '—°C' }))
        );
    }, []);

    const getCalendarDays = () => {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth();
        const firstDayIndex = new Date(year, month, 1).getDay();
        const totalDays = new Date(year, month + 1, 0).getDate();
        const today = now.getDate();
        const days = [];
        for (let i = 0; i < firstDayIndex; i++) days.push({ dayNum: '', isEmpty: true });
        for (let i = 1; i <= totalDays; i++) days.push({ dayNum: i, isEmpty: false, isToday: i === today });
        return days;
    };

    const batteryCircumference = 2 * Math.PI * 32;
    const batteryOffset = batteryCircumference * (1 - batteryPercent / 100);

    return (
        <div
            className={`sleep-clock-overlay ${zenMode ? 'zen-mode' : ''}`}
            style={{ '--sc-accent': accentColor, '--sc-accent-glow': `${accentColor}40` }}
            onDoubleClick={(e) => {
                if (e.target.classList.contains('sleep-clock-overlay') || e.target.classList.contains('sc-clock-core')) {
                    playClick();
                    setZenMode(z => !z);
                }
            }}
        >
            <InteractiveGrid accentColor={accentColor} />
            <div className={`sc-glow-orb sc-orb-2 ${!orbsEnabled ? 'sc-orbs-hidden' : ''}`} />

            <div className="sc-top-bar">
                <div className="sc-sleep-badge">
                    <span className="sc-sleep-dot" />
                    <span>
                        {wakingServer
                            ? 'WAKING SERVER · STARTING WORKERS...'
                            : serverStopped
                                ? 'ARIA SLEEPING · SERVER STOPPED (0% LOAD)'
                                : serverSleeping
                                    ? 'ARIA SLEEPING · LOW POWER'
                                    : 'ARIA IDLE · STANDBY'}
                    </span>
                </div>
                <button
                    type="button"
                    className={`sc-wake-btn${wakingServer ? ' is-expanded' : ''}`}
                    disabled={wakingServer}
                    title="Wake Aria"
                    aria-label="Wake Aria"
                    onClick={() => onWake?.()}
                >
                    <span className="sc-wake-icon">
                        <Power size={14} strokeWidth={2.2} />
                    </span>
                    <span className="sc-wake-label">{wakingServer ? 'Waking...' : 'Wake Aria'}</span>
                    <span className="sc-wake-pill">ESC</span>
                </button>
            </div>

            <div className="sc-clock-core">
                <div className={`sc-matrix-overlay ${!matrixEnabled ? 'sc-matrix-hidden' : ''}`} />
                <div className="sc-hour-display" key={hourText}>{hourText}</div>
                <div className="sc-selection-capsule">
                    <span className="sc-capsule-value" key={minText}>{minText}</span>
                    <span className="sc-capsule-divider" />
                    <span className="sc-capsule-sec-value">{secText}</span>
                </div>
                <div className="sc-dials-container">
                    <div ref={orb1Ref} className={`sc-glow-orb sc-orb-1 ${!orbsEnabled ? 'sc-orbs-hidden' : ''}`} />
                    <div className="sc-dial sc-dial-outer" ref={dialOuterRef}>
                        <DialTicks radius={480} activeVal={parseInt(secText, 10)} />
                    </div>
                    <div className="sc-dial sc-dial-inner" ref={dialInnerRef}>
                        <DialTicks radius={360} activeVal={parseInt(minText, 10)} />
                    </div>
                </div>
            </div>

            <div className="sc-widgets-container">
                <WidgetCard span2>
                    <div className="sc-widget-header">
                        <span>Calendar</span>
                        <CalendarDays size={13} />
                    </div>
                    <div className="sc-widget-body">
                        <div className="sc-calendar-date-row">
                            <div className="sc-calendar-day-matrix">{dayText}</div>
                            <div className="sc-calendar-full-date">{dateText}</div>
                        </div>
                        <div className="sc-calendar-grid">
                            {['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].map(d => (
                                <div key={d} className="sc-calendar-day-label">{d}</div>
                            ))}
                            {getCalendarDays().map((d, idx) => (
                                <div key={idx} className={`sc-calendar-day ${d.isEmpty ? 'empty' : ''} ${d.isToday ? 'active' : ''}`}>
                                    {d.dayNum}
                                </div>
                            ))}
                        </div>
                    </div>
                </WidgetCard>

                <WidgetCard>
                    <div className="sc-widget-header">
                        <span>Weather</span>
                        <CloudSun size={13} />
                    </div>
                    <div className="sc-widget-body">
                        <div className="sc-weather-row">
                            <WeatherIcon kind={weatherData.kind} size={26} />
                            <div className="sc-weather-temp">{weatherData.temp}</div>
                        </div>
                        <div className="sc-weather-status">{weatherData.status}</div>
                        <div className="sc-weather-specs">
                            <div className="sc-weather-spec-item">
                                <span className="sc-weather-spec-label">H/L</span>
                                <span>{weatherData.high} / {weatherData.low}</span>
                            </div>
                            <div className="sc-weather-spec-item">
                                <span className="sc-weather-spec-label">Wind</span>
                                <span>{weatherData.wind}</span>
                            </div>
                        </div>
                    </div>
                </WidgetCard>

                <WidgetCard>
                    <div className="sc-widget-header">
                        <span>Battery</span>
                        {batteryIsCharging ? <BatteryCharging size={13} /> : <BatteryMedium size={13} />}
                    </div>
                    <div className="sc-widget-body">
                        <div className="sc-battery-wrap">
                            <svg width="76" height="76" viewBox="0 0 76 76" className="sc-battery-svg">
                                <circle className="sc-battery-ring-bg" cx="38" cy="38" r="32" strokeWidth="4.5" />
                                <circle
                                    className="sc-battery-ring-fg"
                                    cx="38" cy="38" r="32"
                                    strokeWidth="4.5"
                                    strokeDasharray={batteryCircumference}
                                    strokeDashoffset={batteryOffset}
                                />
                            </svg>
                            <div className="sc-battery-center">
                                <span>{batteryPercent}%</span>
                                {batteryIsCharging && <Zap size={11} style={{ color: 'var(--sc-accent)' }} />}
                            </div>
                        </div>
                    </div>
                </WidgetCard>

                <WidgetCard span2>
                    <div className="sc-widget-header">
                        <span>Quick Settings</span>
                        <SlidersHorizontal size={13} />
                    </div>
                    <div className="sc-widget-body">
                        <div className="sc-quick-grid">
                            <div className="sc-quick-item">
                                <button type="button" className={`sc-quick-btn ${use24h ? 'active' : ''}`} onClick={() => { playClick(); setUse24h(v => !v); }} title="Toggle 24-Hour Format">
                                    <Clock size={16} />
                                </button>
                                <span className="sc-quick-label">{use24h ? '24H' : '12H'}</span>
                            </div>
                            <div className="sc-quick-item">
                                <button type="button" className={`sc-quick-btn ${soundEnabled ? 'active-accent' : ''}`} onClick={() => { ensureAudio(); setSoundEnabled(v => !v); }} title="Toggle Tick Audio">
                                    {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
                                </button>
                                <span className="sc-quick-label">Tick</span>
                            </div>
                            <div className="sc-quick-item">
                                <button type="button" className={`sc-quick-btn ${orbsEnabled ? 'active' : ''}`} onClick={() => { playClick(); setOrbsEnabled(v => !v); }} title="Toggle Glow Orbs">
                                    <Contrast size={16} />
                                </button>
                                <span className="sc-quick-label">Glow</span>
                            </div>
                            <div className="sc-quick-item">
                                <button type="button" className={`sc-quick-btn ${matrixEnabled ? 'active' : ''}`} onClick={() => { playClick(); setMatrixEnabled(v => !v); }} title="Toggle LCD Matrix Filter">
                                    <Grid3X3 size={16} />
                                </button>
                                <span className="sc-quick-label">Matrix</span>
                            </div>
                            <div className="sc-quick-item">
                                <button type="button" className={`sc-quick-btn ${zenMode ? 'active-accent' : ''}`} onClick={() => { playClick(); setZenMode(v => !v); }} title="Toggle Zen Mode">
                                    <Sparkles size={16} />
                                </button>
                                <span className="sc-quick-label">Zen</span>
                            </div>
                        </div>
                    </div>
                </WidgetCard>
            </div>

            <div className={`sc-bottom-panel ${panelOpen ? 'open' : ''}`}>
                <button type="button" className="sc-panel-toggle-btn" onClick={() => { playClick(); setPanelOpen(v => !v); }} title={panelOpen ? 'Collapse' : 'Expand'}>
                    {panelOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                </button>
                <div className="sc-panel-contents">
                    <div className="sc-status-group">
                        {batteryIsCharging ? <BatteryCharging size={15} /> : <BatteryMedium size={15} />}
                        <span>{batteryPercent}%</span>
                    </div>
                    <div className="sc-divider-dot" />
                    <button type="button" className={`sc-icon-btn ${soundEnabled ? 'active-sound' : ''}`} onClick={() => { ensureAudio(); setSoundEnabled(v => !v); }} title="Toggle Tick Sound">
                        {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
                    </button>
                    <button type="button" className="sc-icon-btn" onClick={() => { playClick(); setSettingsOpen(v => !v); }} title="Customize Clock">
                        <SlidersHorizontal size={15} />
                    </button>
                    <div className="sc-divider-dot" />
                    <div className="sc-status-group">
                        <WeatherIcon kind={weatherData.kind} size={15} />
                        <span>{weatherData.temp}</span>
                    </div>
                </div>
            </div>

            <div className={`sc-settings-overlay ${settingsOpen ? 'open' : ''}`} onClick={() => setSettingsOpen(false)} />
            <div className={`sc-settings-drawer ${settingsOpen ? 'open' : ''}`}>
                <div className="sc-drawer-handle" />
                <div className="sc-drawer-header">
                    <h3>Sleep Clock Customization</h3>
                    <button type="button" className="sc-close-btn" onClick={() => setSettingsOpen(false)}>
                        <X size={15} />
                    </button>
                </div>
                <div className="sc-setting-item">
                    <label>Color Accent</label>
                    <div className="sc-accent-selector">
                        {[
                            { hex: '#ff3e3e', name: 'Nothing Red' },
                            { hex: '#ffffff', name: 'Monochrome' },
                            { hex: '#00f3ff', name: 'Cyber Cyan' },
                            { hex: '#39ff14', name: 'Neon Green' },
                            { hex: '#ffb700', name: 'Amber Gold' },
                            { hex: '#bf5af2', name: 'Purple' },
                        ].map(color => (
                            <button
                                key={color.hex}
                                type="button"
                                className={`sc-accent-dot ${accentColor === color.hex ? 'active' : ''}`}
                                style={{ background: color.hex, color: color.hex }}
                                onClick={() => { playClick(); setAccentColor(color.hex); }}
                                title={color.name}
                            />
                        ))}
                    </div>
                </div>
                <div className="sc-setting-item sc-setting-row">
                    <label>24-Hour Format</label>
                    <div className="sc-toggle-switch">
                        <input type="checkbox" id="sc-fmt-toggle" checked={use24h} onChange={e => setUse24h(e.target.checked)} />
                        <label htmlFor="sc-fmt-toggle" className="sc-switch-slider" />
                    </div>
                </div>
                <div className="sc-setting-item sc-setting-row">
                    <label>Ambient Glow Orbs</label>
                    <div className="sc-toggle-switch">
                        <input type="checkbox" id="sc-orb-toggle" checked={orbsEnabled} onChange={e => setOrbsEnabled(e.target.checked)} />
                        <label htmlFor="sc-orb-toggle" className="sc-switch-slider" />
                    </div>
                </div>
                <div className="sc-setting-item sc-setting-row">
                    <label>Tick Sound</label>
                    <div className="sc-toggle-switch">
                        <input type="checkbox" id="sc-sound-toggle" checked={soundEnabled} onChange={e => { ensureAudio(); setSoundEnabled(e.target.checked); }} />
                        <label htmlFor="sc-sound-toggle" className="sc-switch-slider" />
                    </div>
                </div>
                <div className="sc-setting-item sc-setting-row">
                    <label>LCD Pixel Matrix Filter</label>
                    <div className="sc-toggle-switch">
                        <input type="checkbox" id="sc-matrix-toggle" checked={matrixEnabled} onChange={e => setMatrixEnabled(e.target.checked)} />
                        <label htmlFor="sc-matrix-toggle" className="sc-switch-slider" />
                    </div>
                </div>
            </div>
        </div>
    );
}

export default SleepClock;
