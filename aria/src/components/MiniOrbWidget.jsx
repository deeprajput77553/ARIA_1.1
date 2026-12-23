import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
    vertexShader,
    fragmentShader,
    layerFragmentShader,
    particleVertexShader,
    particleFragmentShader,
} from '../pages/OrbPage';
import { isTauriRuntime } from '../utils/backendUrl';

const STATUS_META = {
    LISTENING: { label: 'Listening', dot: '#22d3ee', border: 'rgba(34,211,238,0.55)', uState: 1.0 },
    WORKING:   { label: 'Working...', dot: '#38bdf8', border: 'rgba(56,189,248,0.75)', uState: 1.0 },
    ANALYZING: { label: 'Analyzing', dot: '#c084fc', border: 'rgba(192,132,252,0.55)', uState: 1.0 },
    THINKING:  { label: 'Thinking',  dot: '#a855f7', border: 'rgba(168,85,247,0.55)', uState: 1.0 },
    SPEAKING:  { label: 'Speaking',  dot: '#f472b6', border: 'rgba(244,114,182,0.65)', uState: 2.0 },
    PAUSED:    { label: 'Paused',    dot: '#94a3b8', border: 'rgba(148,163,184,0.40)', uState: 0.0 },
    OFFLINE:   { label: 'Connecting', dot: '#f59e0b', border: 'rgba(245,158,11,0.45)', uState: 0.0 },
};

export default function MiniOrbWidget({ connected, onOpenDashboard }) {
    const containerRef = useRef(null);
    const [hovered, setHovered] = useState(false);
    const [orbDetail, setOrbDetail] = useState(() => {
        try {
            const cached = JSON.parse(localStorage.getItem('aria_live_orb_status') || 'null');
            return cached?.detail || '';
        } catch {
            return '';
        }
    });
    const [bridgeConnected, setBridgeConnected] = useState(() => {
        try {
            const cached = JSON.parse(localStorage.getItem('aria_live_orb_status') || 'null');
            return Boolean(cached?.connected);
        } catch {
            return false;
        }
    });
    const [orbStatus, setOrbStatus] = useState(() => {
        try {
            const cached = JSON.parse(localStorage.getItem('aria_live_orb_status') || 'null');
            if (cached?.status) return cached.status;
        } catch {
            // ignore storage errors
        }
        return connected ? 'LISTENING' : 'OFFLINE';
    });

    const isLiveConnected = Boolean(connected || bridgeConnected);
    const effectiveOrbStatus = !isLiveConnected
        ? 'OFFLINE'
        : (orbStatus === 'OFFLINE' ? 'LISTENING' : orbStatus);

    const shaderStateRef = useRef(STATUS_META[effectiveOrbStatus]?.uState ?? 0.0);

    useEffect(() => {
        shaderStateRef.current = STATUS_META[effectiveOrbStatus]?.uState ?? (isLiveConnected ? 1.0 : 0.0);
    }, [effectiveOrbStatus, isLiveConnected]);

    useEffect(() => {
        const onStorage = (e) => {
            if (e.key === 'aria_live_orb_status' && e.newValue) {
                try {
                    const parsed = JSON.parse(e.newValue);
                    if (typeof parsed?.connected === 'boolean') setBridgeConnected(parsed.connected);
                    if (parsed?.status) setOrbStatus(parsed.status);
                    setOrbDetail(parsed?.detail || '');
                } catch {
                    // ignore malformed storage JSON
                }
            }
        };
        window.addEventListener('storage', onStorage);

        let unlisten = null;
        let cancelled = false;
        if (isTauriRuntime()) {
            import('@tauri-apps/api/event')
                .then(({ listen }) => {
                    if (cancelled) return;
                    listen('aria:orb-status', (ev) => {
                        if (typeof ev.payload?.connected === 'boolean') setBridgeConnected(ev.payload.connected);
                        if (ev.payload?.status) setOrbStatus(ev.payload.status);
                        setOrbDetail(ev.payload?.detail || '');
                    }).then((fn) => {
                        if (cancelled) fn();
                        else unlisten = fn;
                    });
                })
                .catch(() => {});
        }

        return () => {
            cancelled = true;
            window.removeEventListener('storage', onStorage);
            try {
                unlisten?.();
            } catch {
                // ignore unlisten failure on unmount
            }
        };
    }, []);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        document.documentElement.style.background = 'transparent';
        document.body.style.background = 'transparent';

        const width = container.clientWidth || 180;
        const height = container.clientHeight || 170;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 100);
        camera.position.z = 5.6;

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setClearColor(0x000000, 0);
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.domElement.style.display = 'block';
        container.appendChild(renderer.domElement);

        const uniforms = {
            uTime: { value: 0 },
            uState: { value: shaderStateRef.current },
            uAudioData: { value: 0.25 },
        };

        const mainGeo = new THREE.IcosahedronGeometry(1.7, 48);
        const mainMat = new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader,
            uniforms,
            transparent: true,
        });
        const sphere = new THREE.Mesh(mainGeo, mainMat);
        scene.add(sphere);

        const midGeo = new THREE.IcosahedronGeometry(1.5, 40);
        const midUniforms = {
            uTime: { value: 0 },
            uColor: { value: 1.0 },
            uState: { value: 0 },
            uAudioData: { value: 0.2 },
        };
        const midMat = new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader: layerFragmentShader,
            uniforms: midUniforms,
            transparent: true,
            blending: THREE.AdditiveBlending,
        });
        const midSphere = new THREE.Mesh(midGeo, midMat);
        scene.add(midSphere);

        const innerGeo = new THREE.IcosahedronGeometry(1.0, 36);
        const innerUniforms = {
            uTime: { value: 0 },
            uColor: { value: 2.0 },
            uState: { value: 0 },
            uAudioData: { value: 0.2 },
        };
        const innerMat = new THREE.ShaderMaterial({
            vertexShader,
            fragmentShader: layerFragmentShader,
            uniforms: innerUniforms,
            transparent: true,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
        });
        const innerSphere = new THREE.Mesh(innerGeo, innerMat);
        scene.add(innerSphere);

        const particleCount = 420;
        const pGeo = new THREE.BufferGeometry();
        const positions = new Float32Array(particleCount * 3);
        const randoms = new Float32Array(particleCount * 3);
        for (let i = 0; i < particleCount; i++) {
            const theta = Math.random() * 2.0 * Math.PI;
            const phi = Math.acos(2.0 * Math.random() - 1.0);
            const r = 1.85 + Math.random() * 0.45;
            positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
            positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
            positions[i * 3 + 2] = r * Math.cos(phi);
            randoms[i * 3] = Math.random();
            randoms[i * 3 + 1] = Math.random();
            randoms[i * 3 + 2] = Math.random();
        }
        pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        pGeo.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 3));
        const pUniforms = {
            uTime: { value: 0 },
            uState: { value: 0 },
            uAudioData: { value: 0.2 },
        };
        const pMat = new THREE.ShaderMaterial({
            vertexShader: particleVertexShader,
            fragmentShader: particleFragmentShader,
            uniforms: pUniforms,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        const particles = new THREE.Points(pGeo, pMat);
        scene.add(particles);

        const clock = new THREE.Clock();
        let rafId = 0;
        let smoothAudio = 0.22;
        let smoothScale = 1.0;
        const animate = () => {
            rafId = requestAnimationFrame(animate);
            const t = clock.getElapsedTime();
            const stateVal = shaderStateRef.current;

            const isSpeaking = stateVal >= 1.5;
            const isActive = stateVal >= 0.5 && !isSpeaking;
            const targetAudio = isSpeaking
                ? 0.42 + Math.abs(Math.sin(t * 7.8)) * 0.44 + Math.max(0, Math.sin(t * 17.5)) * 0.22
                : isActive
                    ? 0.28 + Math.sin(t * 2.6) * 0.08
                    : 0.14 + Math.sin(t * 1.4) * 0.04;
            smoothAudio += (targetAudio - smoothAudio) * 0.18;

            const targetScale = isSpeaking ? 1.0 + (smoothAudio - 0.35) * 0.16 : 1.0;
            smoothScale += (targetScale - smoothScale) * 0.15;

            uniforms.uTime.value = t;
            uniforms.uState.value = stateVal;
            uniforms.uAudioData.value = smoothAudio;
            midUniforms.uTime.value = t;
            midUniforms.uState.value = stateVal;
            midUniforms.uAudioData.value = smoothAudio * 0.9;
            innerUniforms.uTime.value = t;
            innerUniforms.uState.value = stateVal;
            innerUniforms.uAudioData.value = smoothAudio * 1.1;
            pUniforms.uTime.value = t;
            pUniforms.uState.value = stateVal;
            pUniforms.uAudioData.value = smoothAudio;

            sphere.scale.setScalar(smoothScale);
            midSphere.scale.setScalar(smoothScale * (isSpeaking ? 1.03 : 1.0));
            innerSphere.scale.setScalar(smoothScale * (isSpeaking ? 1.06 : 1.0));
            particles.scale.setScalar(isSpeaking ? 1.0 + (smoothAudio - 0.35) * 0.22 : 1.0);

            const spinMult = isSpeaking ? 2.2 : isActive ? 1.25 : 0.7;
            sphere.rotation.y = t * 0.25 * spinMult;
            midSphere.rotation.y = -t * 0.35 * spinMult;
            innerSphere.rotation.x = t * 0.3 * spinMult;
            particles.rotation.y = t * 0.14 * spinMult;

            renderer.render(scene, camera);
        };
        animate();

        return () => {
            cancelAnimationFrame(rafId);
            mainGeo.dispose();
            mainMat.dispose();
            midGeo.dispose();
            midMat.dispose();
            innerGeo.dispose();
            innerMat.dispose();
            pGeo.dispose();
            pMat.dispose();
            renderer.dispose();
            if (renderer.domElement.parentNode === container) {
                container.removeChild(renderer.domElement);
            }
        };
    }, []);

    const handleMouseDown = (e) => {
        if (e.button !== 0 || e.detail >= 2) return;
        if (isTauriRuntime()) {
            import('@tauri-apps/api/window')
                .then(({ getCurrentWindow }) => getCurrentWindow().startDragging())
                .catch(() => {});
        }
    };

    const hideMiniOrb = (e) => {
        e.stopPropagation();
        if (isTauriRuntime()) {
            import('@tauri-apps/api/window')
                .then(({ getCurrentWindow }) => getCurrentWindow().hide())
                .catch(() => {});
        }
    };

    const meta = STATUS_META[effectiveOrbStatus] || STATUS_META.OFFLINE;

    return (
        <div
            data-tauri-drag-region
            onMouseDown={handleMouseDown}
            onDoubleClick={onOpenDashboard}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            style={{
                position: 'relative',
                width: '100vw',
                height: '100vh',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'transparent',
                cursor: 'grab',
                userSelect: 'none',
            }}
        >
            {hovered && (
                <button
                    type="button"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={hideMiniOrb}
                    aria-label="Hide Mini-Orb"
                    style={{
                        position: 'absolute',
                        top: 8,
                        right: 10,
                        width: 20,
                        height: 20,
                        borderRadius: '50%',
                        border: '1px solid rgba(148,163,184,0.35)',
                        background: 'rgba(10,14,28,0.82)',
                        color: '#cbd5e1',
                        fontSize: 12,
                        lineHeight: '18px',
                        textAlign: 'center',
                        cursor: 'pointer',
                        padding: 0,
                        zIndex: 5,
                    }}
                >
                    ×
                </button>
            )}
            <div ref={containerRef} style={{ width: 170, height: 168, pointerEvents: 'none' }} />
            <div
                style={{
                    marginTop: 2,
                    padding: '3px 10px',
                    borderRadius: 999,
                    background: 'rgba(10, 14, 28, 0.84)',
                    border: `1px solid ${meta.border}`,
                    color: '#f8fafc',
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.03em',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    backdropFilter: 'blur(8px)',
                    pointerEvents: 'none',
                }}
            >
                <span
                    style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        backgroundColor: meta.dot,
                        boxShadow: `0 0 8px ${meta.dot}`,
                    }}
                />
                {effectiveOrbStatus === 'WORKING' && orbDetail ? orbDetail : meta.label}
            </div>
        </div>
    );
}
