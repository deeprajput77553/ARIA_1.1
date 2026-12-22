# server/src/voice/scripts/tts_worker.py
# Persistent neural Text-to-Speech worker powered by edge-tts.
# Reads JSON lines on stdin and returns base64 MP3 audio on stdout (no temp files needed).

import asyncio
import base64
import json
import os
import sys
import time

if hasattr(sys.stdin, "reconfigure"):
    sys.stdin.reconfigure(encoding="utf-8")
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()

def format_rate(rate_float):
    try:
        r = float(rate_float)
    except Exception:
        r = 1.0
    pct = int(round((r - 1.0) * 100))
    return f"{pct:+d}%"

def format_pitch(pitch_float):
    try:
        p = float(pitch_float)
    except Exception:
        p = 1.0
    hz = int(round((p - 1.0) * 25))
    return f"{hz:+d}Hz"

async def synthesize_bytes(text, voice, rate_str, pitch_str):
    import edge_tts
    comm = edge_tts.Communicate(text, voice=voice, rate=rate_str, pitch=pitch_str)
    buf = bytearray()
    async for chunk in comm.stream():
        if chunk.get("type") == "audio":
            buf.extend(chunk["data"])
    return bytes(buf)

async def main():
    default_voice = os.environ.get("ARIA_TTS_VOICE", "en-US-AvaNeural")
    try:
        import edge_tts  # noqa: F401
        emit({"type": "ready", "ok": True, "voice": default_voice})
    except Exception as exc:
        emit({"type": "ready", "ok": False, "error": str(exc)})
        sys.exit(1)

    loop = asyncio.get_running_loop()
    while True:
        line = await loop.run_in_executor(None, sys.stdin.readline)
        if not line:
            break
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            if req.get("cmd") == "quit":
                emit({"id": req_id, "ok": True, "bye": True})
                break

            text = (req.get("text") or "").strip()
            if not text:
                emit({"id": req_id, "ok": False, "error": "Empty text"})
                continue

            voice = req.get("voice") or default_voice
            rate_str = format_rate(req.get("rate", 1.0))
            pitch_str = format_pitch(req.get("pitch", 1.0))

            t0 = time.time()
            audio_bytes = await synthesize_bytes(text[:3000], voice, rate_str, pitch_str)
            if not audio_bytes:
                emit({"id": req_id, "ok": False, "error": "No audio returned by edge-tts"})
                continue

            b64 = base64.b64encode(audio_bytes).decode("ascii")
            emit({
                "id": req_id,
                "ok": True,
                "voice": voice,
                "mimeType": "audio/mpeg",
                "audio": b64,
                "bytes": len(audio_bytes),
                "durationMs": int((time.time() - t0) * 1000),
            })
        except Exception as exc:
            emit({"id": req_id, "ok": False, "error": str(exc)})

if __name__ == "__main__":
    asyncio.run(main())
