# server/src/voice/scripts/whisper_worker.py
# Persistent local Speech-to-Text worker powered by faster-whisper.
# Keeps the model warm in memory and communicates over stdin/stdout JSON lines.

import json
import os
import subprocess
import sys
import time
import numpy as np

# Ensure UTF-8 I/O on Windows
if hasattr(sys.stdin, "reconfigure"):
    sys.stdin.reconfigure(encoding="utf-8")
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

def decode_audio_ffmpeg(audio_path):
    """Decode any audio container (webm/ogg/m4a/wav) to 16kHz mono float32 via ffmpeg,
    avoiding PyAV version incompatibilities in faster-whisper."""
    cmd = [
        "ffmpeg", "-nostdin", "-threads", "0",
        "-i", audio_path,
        "-f", "f32le", "-ac", "1", "-acodec", "pcm_f32le", "-ar", "16000",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False, timeout=20)
    if proc.returncode != 0 or not proc.stdout:
        err = proc.stderr.decode("utf-8", errors="ignore").strip()[-300:]
        raise RuntimeError(f"ffmpeg decode failed: {err}")
    return np.frombuffer(proc.stdout, dtype=np.float32)

def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()

def main():
    model_name = os.environ.get("WHISPER_MODEL", "small.en")
    device = os.environ.get("WHISPER_DEVICE", "cpu")
    compute_type = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")
    language = os.environ.get("WHISPER_LANGUAGE", "").strip() or None
    beam_size = max(1, int(os.environ.get("WHISPER_BEAM_SIZE", "1")))
    best_of = max(1, int(os.environ.get("WHISPER_BEST_OF", "1")))
    initial_prompt = os.environ.get(
        "WHISPER_INITIAL_PROMPT",
        "Aria, what is my name, open workspace, check my screen, Python, JavaScript, React."
    )

    try:
        from faster_whisper import WhisperModel
        t0 = time.time()
        model = WhisperModel(model_name, device=device, compute_type=compute_type)
        emit({
            "type": "ready",
            "ok": True,
            "model": model_name,
            "device": device,
            "computeType": compute_type,
            "loadMs": int((time.time() - t0) * 1000),
        })
    except Exception as exc:
        emit({"type": "ready", "ok": False, "error": str(exc)})
        sys.exit(1)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            if req.get("cmd") == "ping":
                emit({"id": req_id, "ok": True, "pong": True})
                continue
            if req.get("cmd") == "quit":
                emit({"id": req_id, "ok": True, "bye": True})
                break

            audio_path = req.get("path")
            req_lang = req.get("language") or language
            if not audio_path or not os.path.exists(audio_path):
                emit({"id": req_id, "ok": False, "error": f"Audio file not found: {audio_path}"})
                continue

            t0 = time.time()
            audio_np = decode_audio_ffmpeg(audio_path)
            segments, info = model.transcribe(
                audio_np,
                language=req_lang,
                beam_size=beam_size,
                best_of=best_of,
                condition_on_previous_text=False,
                initial_prompt=initial_prompt,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 450, "speech_pad_ms": 200},
            )
            text_parts = []
            for seg in segments:
                txt = (seg.text or "").strip()
                if txt:
                    text_parts.append(txt)

            full_text = " ".join(text_parts).strip()
            emit({
                "id": req_id,
                "ok": True,
                "text": full_text,
                "language": getattr(info, "language", req_lang or "en"),
                "durationSec": round(getattr(info, "duration", 0.0), 2),
                "transcribeMs": int((time.time() - t0) * 1000),
            })
        except Exception as exc:
            emit({"id": req_id, "ok": False, "error": str(exc)})

if __name__ == "__main__":
    main()
