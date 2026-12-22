import { useRef, useState, useCallback, useEffect } from 'react';

function pickSupportedMimeType() {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
    ];
    for (const mime of candidates) {
        try {
            if (MediaRecorder.isTypeSupported(mime)) return mime;
        } catch {}
    }
    return '';
}

function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            const idx = result.indexOf(',');
            resolve(idx >= 0 ? result.slice(idx + 1) : result);
        };
        reader.onerror = () => reject(new Error('Failed to encode recorded audio'));
        reader.readAsDataURL(blob);
    });
}

/**
 * Browser-agnostic Speech-to-Text hook using MediaRecorder -> WebSocket -> local faster-whisper.
 * Works in Brave, Chrome, Firefox, Edge, and offline.
 */
export function useWhisperSTT({ wsRef, target = 'default', onTranscript, onError, autoStopOnSilence = false, silenceMs = 1300 }) {
    const [isRecording, setIsRecording] = useState(false);
    const [isTranscribing, setIsTranscribing] = useState(false);
    const mediaRecorderRef = useRef(null);
    const streamRef = useRef(null);
    const chunksRef = useRef([]);
    const spokeRef = useRef(false);
    const abortedRef = useRef(false);
    const startingRef = useRef(false);
    const sessionIdRef = useRef(0);
    const requestIdRef = useRef(null);
    const transcribeTimerRef = useRef(null);
    const audioCtxRef = useRef(null);
    const vadTimerRef = useRef(null);
    const onTranscriptRef = useRef(onTranscript);
    const onErrorRef = useRef(onError);

    useEffect(() => { onTranscriptRef.current = onTranscript; }, [onTranscript]);
    useEffect(() => { onErrorRef.current = onError; }, [onError]);

    const clearTranscribeTimer = useCallback(() => {
        if (transcribeTimerRef.current) {
            clearTimeout(transcribeTimerRef.current);
            transcribeTimerRef.current = null;
        }
    }, []);

    const cleanupMedia = useCallback(() => {
        if (vadTimerRef.current) {
            clearInterval(vadTimerRef.current);
            vadTimerRef.current = null;
        }
        if (audioCtxRef.current) {
            try { audioCtxRef.current.close(); } catch {}
            audioCtxRef.current = null;
        }
        if (streamRef.current) {
            try { streamRef.current.getTracks().forEach(t => t.stop()); } catch {}
            streamRef.current = null;
        }
    }, []);

    useEffect(() => {
        const handleResult = (e) => {
            const payload = e.detail;
            if (!payload || payload.target !== target) return;
            if (requestIdRef.current && payload.requestId && payload.requestId !== requestIdRef.current) return;
            clearTranscribeTimer();
            setIsTranscribing(false);
            requestIdRef.current = null;
            if (onTranscriptRef.current) {
                onTranscriptRef.current(payload.text || '', payload);
            }
        };
        const handleErr = (e) => {
            const payload = e.detail;
            if (!payload || payload.target !== target) return;
            clearTranscribeTimer();
            setIsTranscribing(false);
            requestIdRef.current = null;
            if (onErrorRef.current) onErrorRef.current(payload.error || 'Whisper transcription failed');
        };

        window.addEventListener('stt:result', handleResult);
        window.addEventListener('stt:error', handleErr);
        return () => {
            window.removeEventListener('stt:result', handleResult);
            window.removeEventListener('stt:error', handleErr);
        };
    }, [target, clearTranscribeTimer]);

    useEffect(() => () => {
        // Invalidate any in-flight getUserMedia() session (e.g. React StrictMode double-mount)
        abortedRef.current = true;
        startingRef.current = false;
        sessionIdRef.current += 1;
        clearTranscribeTimer();
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.ondataavailable = null;
            mediaRecorderRef.current.onstop = null;
            try { mediaRecorderRef.current.stop(); } catch {}
        }
        mediaRecorderRef.current = null;
        cleanupMedia();
    }, [cleanupMedia, clearTranscribeTimer]);

    const stop = useCallback(() => {
        if (vadTimerRef.current) {
            clearInterval(vadTimerRef.current);
            vadTimerRef.current = null;
        }
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            try { mediaRecorderRef.current.stop(); } catch {}
        }
        setIsRecording(false);
    }, []);

    const abort = useCallback(() => {
        abortedRef.current = true;
        startingRef.current = false;
        sessionIdRef.current += 1;
        chunksRef.current = [];
        clearTranscribeTimer();
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.ondataavailable = null;
            mediaRecorderRef.current.onstop = null;
            try { mediaRecorderRef.current.stop(); } catch {}
        }
        mediaRecorderRef.current = null;
        cleanupMedia();
        setIsRecording(false);
        setIsTranscribing(false);
        requestIdRef.current = null;
    }, [cleanupMedia, clearTranscribeTimer]);

    const start = useCallback(async () => {
        if (!navigator.mediaDevices?.getUserMedia) {
            onErrorRef.current?.('Microphone API is not available in this browser.');
            return false;
        }
        if (!wsRef?.current || wsRef.current.readyState !== WebSocket.OPEN) {
            onErrorRef.current?.('Backend WebSocket is disconnected. Cannot send audio to Whisper.');
            return false;
        }
        if (startingRef.current) {
            return true;
        }
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            return true;
        }

        // Start a brand-new isolated recording session so old callbacks cannot touch it
        abortedRef.current = false;
        startingRef.current = true;
        const mySession = ++sessionIdRef.current;

        let localStream = null;
        let localActx = null;
        let localVadTimer = null;

        const cleanupLocal = () => {
            if (localVadTimer) {
                clearInterval(localVadTimer);
                if (vadTimerRef.current === localVadTimer) vadTimerRef.current = null;
                localVadTimer = null;
            }
            if (localActx) {
                try { localActx.close(); } catch {}
                if (audioCtxRef.current === localActx) audioCtxRef.current = null;
                localActx = null;
            }
            if (localStream) {
                try { localStream.getTracks().forEach(t => t.stop()); } catch {}
                if (streamRef.current === localStream) streamRef.current = null;
                localStream = null;
            }
        };

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (abortedRef.current || sessionIdRef.current !== mySession) {
                try { stream.getTracks().forEach(t => t.stop()); } catch {}
                if (sessionIdRef.current === mySession) startingRef.current = false;
                return false;
            }
            localStream = stream;
            streamRef.current = stream;
            const localChunks = [];
            chunksRef.current = localChunks;
            spokeRef.current = !autoStopOnSilence; // manual mode always submits

            const mimeType = pickSupportedMimeType();
            const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
            mediaRecorderRef.current = rec;

            rec.ondataavailable = (ev) => {
                if (sessionIdRef.current !== mySession) return;
                if (ev.data && ev.data.size > 0) localChunks.push(ev.data);
            };

            rec.onerror = (ev) => {
                if (sessionIdRef.current !== mySession) return;
                console.error('[WhisperSTT] MediaRecorder error:', ev?.error || ev);
                startingRef.current = false;
                if (mediaRecorderRef.current === rec) mediaRecorderRef.current = null;
                cleanupLocal();
                setIsRecording(false);
                onTranscriptRef.current?.('', { skipped: true, reason: 'recorder_error' });
            };

            rec.onstop = async () => {
                const isCurrentSession = sessionIdRef.current === mySession;
                if (mediaRecorderRef.current === rec) {
                    mediaRecorderRef.current = null;
                }
                if (isCurrentSession) startingRef.current = false;
                const chunks = localChunks.slice();
                localChunks.length = 0;
                if (chunksRef.current === localChunks) chunksRef.current = [];
                cleanupLocal();
                if (!isCurrentSession) return;
                setIsRecording(false);

                if (abortedRef.current) return;

                if (!chunks.length) {
                    onTranscriptRef.current?.('', { skipped: true, reason: 'empty' });
                    return;
                }
                if (autoStopOnSilence && !spokeRef.current) {
                    onTranscriptRef.current?.('', { skipped: true, reason: 'silence' });
                    return;
                }
                const finalMime = rec.mimeType || mimeType || 'audio/webm';
                const blob = new Blob(chunks, { type: finalMime });
                if (blob.size < 4000) {
                    onTranscriptRef.current?.('', { skipped: true, reason: 'too_small' });
                    return;
                }

                try {
                    setIsTranscribing(true);
                    const b64 = await blobToBase64(blob);
                    if (abortedRef.current || sessionIdRef.current !== mySession) {
                        setIsTranscribing(false);
                        return;
                    }
                    const reqId = `stt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                    requestIdRef.current = reqId;
                    clearTranscribeTimer();
                    transcribeTimerRef.current = setTimeout(() => {
                        if (requestIdRef.current !== reqId) return;
                        requestIdRef.current = null;
                        setIsTranscribing(false);
                        console.warn('[WhisperSTT] Transcription response timed out; resuming listener.');
                        onTranscriptRef.current?.('', { skipped: true, reason: 'timeout' });
                    }, 35_000);

                    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                        wsRef.current.send(JSON.stringify({
                            type: 'stt:transcribe',
                            requestId: reqId,
                            target,
                            mimeType: finalMime,
                            audio: b64,
                        }));
                    } else {
                        clearTranscribeTimer();
                        requestIdRef.current = null;
                        setIsTranscribing(false);
                        onErrorRef.current?.('WebSocket closed before sending audio.');
                    }
                } catch (err) {
                    clearTranscribeTimer();
                    requestIdRef.current = null;
                    setIsTranscribing(false);
                    onErrorRef.current?.(err.message);
                }
            };

            rec.start(); // No timeslice -> single complete WebM container with valid header on stop()
            startingRef.current = false;
            setIsRecording(true);
            console.log(`[WhisperSTT:${target}] Recording started (session ${mySession})`);

            // Optional simple silence auto-stop for hands-free Orb mode
            if (autoStopOnSilence) {
                try {
                    const AudioCtx = window.AudioContext || window.webkitAudioContext;
                    const actx = new AudioCtx();
                    localActx = actx;
                    audioCtxRef.current = actx;
                    if (actx.state === 'suspended') {
                        actx.resume().catch(() => {});
                    }
                    const src = actx.createMediaStreamSource(stream);
                    const analyser = actx.createAnalyser();
                    analyser.fftSize = 1024;
                    src.connect(analyser);
                    const data = new Uint8Array(analyser.fftSize);
                    let spoke = false;
                    let loudFrames = 0;
                    let lastLoud = Date.now();
                    const startedAt = Date.now();
                    let warnedSuspended = false;

                    localVadTimer = setInterval(() => {
                        if (sessionIdRef.current !== mySession || !mediaRecorderRef.current || mediaRecorderRef.current !== rec || rec.state !== 'recording') {
                            if (localVadTimer) {
                                clearInterval(localVadTimer);
                                localVadTimer = null;
                            }
                            return;
                        }
                        if (actx.state === 'suspended') {
                            if (!warnedSuspended) {
                                warnedSuspended = true;
                                console.warn('[WhisperSTT] AudioContext suspended — attempting resume()');
                            }
                            actx.resume().catch(() => {});
                        }
                        analyser.getByteTimeDomainData(data);
                        let sum = 0;
                        for (let i = 0; i < data.length; i++) {
                            const v = (data[i] - 128) / 128;
                            sum += v * v;
                        }
                        const rms = Math.sqrt(sum / data.length);
                        const elapsed = Date.now() - startedAt;
                        if (elapsed > 300 && rms > 0.025) {
                            loudFrames += 1;
                            if (loudFrames >= 2) {
                                spoke = true;
                                spokeRef.current = true;
                                lastLoud = Date.now();
                            }
                        } else {
                            loudFrames = 0;
                        }
                        if ((spoke && elapsed > 800 && Date.now() - lastLoud > silenceMs) || elapsed > 18_000) {
                            stop();
                        }
                    }, 120);
                    vadTimerRef.current = localVadTimer;
                } catch (err) {
                    console.warn('[WhisperSTT] VAD AudioContext setup failed:', err?.message);
                }
            }

            return true;
        } catch (err) {
            if (sessionIdRef.current === mySession) {
                startingRef.current = false;
            }
            cleanupLocal();
            if (sessionIdRef.current === mySession) {
                setIsRecording(false);
                onErrorRef.current?.(err?.name === 'NotAllowedError'
                    ? 'Microphone access denied. Please allow mic permissions in your browser.'
                    : `Microphone error: ${err.message}`);
            }
            return false;
        }
    }, [wsRef, target, autoStopOnSilence, silenceMs, cleanupMedia, clearTranscribeTimer, stop]);

    return { isRecording, isTranscribing, start, stop, abort };
}

export default useWhisperSTT;
