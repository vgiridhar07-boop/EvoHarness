"""Independent async STT adapters (zero-extra-key Gemini & Browser + optional Whisper/Deepgram).

Auto-resolution chain:
  auto -> "gemini" (when a Gemini BYOK key exists in env or EvoHarness vault)
       -> "browser" (zero-key Web Speech API passthrough via client_transcript)

External paid STT keys (Groq/OpenAI/Deepgram/Custom) are ONLY required when the
user explicitly selects that STT provider.
"""

from __future__ import annotations

import asyncio
import base64
import importlib.util
import io
import json
import logging
import math
import os
import struct
import time
import wave
from dataclasses import dataclass, field

import httpx
import websockets

from adapters.base import AdapterConfigError, BaseSTTAdapter
from intent_router import estimate_eot_pause_s

logger = logging.getLogger("voice_gateway.stt")

SAMPLE_RATE = 16000
CHANNELS = 1
BYTES_PER_SAMPLE = 2
RMS_SPEECH_THRESHOLD = 550.0  # Minimum adaptive Int16 PCM threshold (blocks room hum, catches real speech)
MIN_PEAK_SPEECH_RMS = 720.0  # Minimum utterance peak RMS before sending audio to Gemini STT
MIN_SPEECH_BYTES_ACTIVE = SAMPLE_RATE * BYTES_PER_SAMPLE * 12 // 100  # 120ms real speech energy
MIC_OPEN_GRACE_S = 0.35  # Ignore first 350ms after stream start / reset_stream()
MIN_CONSECUTIVE_SPEECH_CHUNKS = 2  # Require 2 consecutive chunks above threshold before latching
MAX_UTTERANCE_BYTES = SAMPLE_RATE * BYTES_PER_SAMPLE * 20  # 20s hard safety cap
MIN_SPEECH_BYTES = SAMPLE_RATE * BYTES_PER_SAMPLE // 4  # 250ms minimum buffered utterance

GEMINI_STT_FALLBACK_MODELS: tuple[str, ...] = (
    "gemini-transcribe-1",
    "gemini-3.5-transcribe",
    "gemini-3.5-flash-lite",
)

VALID_STT_PROVIDERS = frozenset({"auto", "gemini", "browser", "groq", "openai", "deepgram", "custom"})


def detect_voice_repo() -> str:
    """Detect installed Python voice framework cleanly for /health reporting."""
    if importlib.util.find_spec("pipecat") is not None:
        return "pipecat-ai"
    return "hosted-streaming-adapters"


def pcm16_rms(pcm_bytes: bytes) -> float:
    if len(pcm_bytes) < 2:
        return 0.0
    sample_count = len(pcm_bytes) // 2
    samples = struct.unpack(f"<{sample_count}h", pcm_bytes[: sample_count * 2])
    mean_sq = sum(s * s for s in samples) / sample_count
    return math.sqrt(mean_sq)


def _wrap_pcm16_wav(pcm_bytes: bytes, sample_rate: int = SAMPLE_RATE) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setnchannels(CHANNELS)
        wav.setsampwidth(BYTES_PER_SAMPLE)
        wav.setframerate(sample_rate)
        wav.writeframes(pcm_bytes)
    return buf.getvalue()


def resolve_stt_provider(requested: str | None, *, has_gemini_key: bool = False) -> str:
    """Resolve requested STT mode to a concrete provider without ever requiring extra STT keys."""
    norm = (requested or os.getenv("STT_PROVIDER") or os.getenv("STT_ENGINE") or "auto").strip().lower()
    if norm not in VALID_STT_PROVIDERS:
        norm = "auto"
    if norm == "auto":
        return "gemini" if has_gemini_key else "browser"
    return norm


@dataclass
class _AudioSessionBuffer:
    pcm: bytearray = field(default_factory=bytearray)
    speech_active: bool = False
    consecutive_speech_chunks: int = 0
    speech_bytes: int = 0
    peak_rms: float = 0.0
    noise_floor: float = 220.0
    stream_started_ts: float = field(default_factory=time.monotonic)
    last_speech_ts: float = 0.0
    last_interim_ts: float = 0.0
    last_interim_text: str = ""
    inflight: bool = False


class BrowserSTTAdapter:
    """Zero-key passthrough adapter for browser SpeechRecognition / webkitSpeechRecognition.

    Client streams live text via WS `{"type":"client_transcript","text":"...","is_final":bool}`.
    """

    engine_name = "browser_stt"

    def is_configured(self) -> bool:
        return True

    def missing_env_vars(self) -> list[str]:
        return []

    async def transcribe_chunk(self, pcm_bytes: bytes, session_id: str) -> tuple[str, bool]:
        return "", False

    async def reset_stream(self, session_id: str) -> None:
        return None


class GeminiSTTAdapter:
    """Independent Gemini audio transcription reusing EvoHarness's BYOK Gemini key.

    Works regardless of which LLM provider (Claude, Grok, Groq, Gemini, Open-Source)
    is active for chat/orchestration.
    """

    engine_name = "gemini_stt"

    def __init__(
        self,
        *,
        api_key: str = "",
        harness_url: str = "http://127.0.0.1:3456",
        http_client: httpx.AsyncClient | None = None,
        model: str = "",
        language: str = "en",
        has_remote_gemini_key: bool = False,
    ) -> None:
        self._api_key = api_key.strip()
        self.harness_url = harness_url.rstrip("/")
        self._http_client = http_client
        self.model = (model or os.getenv("GEMINI_STT_MODEL") or "gemini-transcribe-1").strip()
        self._cached_working_model: str | None = None
        self.language = (language or "en").strip()
        self.has_remote_gemini_key = has_remote_gemini_key
        self._buffers: dict[str, _AudioSessionBuffer] = {}
        self.last_flush_stats: dict[str, dict[str, float | int]] = {}

    def _candidate_models(self) -> list[str]:
        ordered = [self._cached_working_model, self.model, *GEMINI_STT_FALLBACK_MODELS]
        deduped: list[str] = []
        for candidate in ordered:
            c = (candidate or "").strip()
            if c and c not in deduped:
                deduped.append(c)
        return deduped

    def set_http_client(self, client: httpx.AsyncClient | None) -> None:
        self._http_client = client

    def is_configured(self) -> bool:
        return bool(self._api_key or self.has_remote_gemini_key)

    def missing_env_vars(self) -> list[str]:
        # Never nag for external paid STT keys when Gemini STT is selected.
        return []

    async def _transcribe_wav_bytes(self, wav_bytes: bytes) -> str:
        audio_b64 = await asyncio.to_thread(lambda b: base64.b64encode(b).decode("ascii"), wav_bytes)
        client = self._http_client or httpx.AsyncClient(timeout=20.0)
        owns_client = self._http_client is None
        try:
            if self._api_key:
                prompt = (
                    f"Transcribe this spoken audio verbatim (language hint: {self.language}). "
                    "Output only the transcribed words with natural punctuation, no preamble."
                )
                payload = {
                    "contents": [
                        {
                            "parts": [
                                {"text": prompt},
                                {"inlineData": {"mimeType": "audio/wav", "data": audio_b64}},
                            ]
                        }
                    ],
                    "generationConfig": {"temperature": 0.0, "maxOutputTokens": 256},
                }
                last_error = ""
                for candidate in self._candidate_models():
                    url = (
                        f"https://generativelanguage.googleapis.com/v1beta/models/{candidate}"
                        f":generateContent?key={self._api_key}"
                    )
                    resp = await client.post(url, json=payload, timeout=20.0)
                    if resp.status_code == 404:
                        last_error = f"HTTP 404 for {candidate}"
                        logger.info("Gemini STT model %s returned 404, trying next fallback", candidate)
                        continue
                    if resp.status_code != 200:
                        raise AdapterConfigError(
                            "stt_upstream_error",
                            f"Gemini STT ({candidate}) returned HTTP {resp.status_code}: {resp.text[:160]}",
                            recoverable=True,
                        )
                    self._cached_working_model = candidate
                    self.model = candidate
                    data = resp.json()
                    candidates = data.get("candidates") or []
                    parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
                    return " ".join(str(p.get("text") or "").strip() for p in parts if p.get("text")).strip()
                raise AdapterConfigError(
                    "stt_upstream_error",
                    f"No available Gemini STT model responded ({last_error}). Switch to Browser Speech or configure sttModel.",
                    recoverable=True,
                )

            # Reuse EvoHarness BYOK Gemini key from vault via Node bridge (zero duplicate keys).
            url = f"{self.harness_url}/api/voice/stt-transcribe"
            resp = await client.post(
                url,
                json={
                    "audio_base64": audio_b64,
                    "mime_type": "audio/wav",
                    "language": self.language,
                    "provider": "gemini",
                },
                timeout=20.0,
            )
            if resp.status_code != 200:
                detail = resp.text[:200]
                try:
                    err_obj = resp.json()
                    detail = str(err_obj.get("message") or err_obj.get("error") or detail)
                except ValueError:
                    pass
                raise AdapterConfigError(
                    "stt_upstream_error",
                    f"Gemini STT bridge returned HTTP {resp.status_code}: {detail}",
                    recoverable=True,
                )
            data = resp.json()
            return str(data.get("text") or "").strip()
        finally:
            if owns_client:
                await client.aclose()

    async def pop_ready_wav(self, pcm_bytes: bytes, session_id: str) -> bytes | None:
        """Fast non-blocking VAD endpoint check; returns WAV bytes only when utterance ends."""
        if not pcm_bytes:
            return None

        buf = self._buffers.setdefault(session_id, _AudioSessionBuffer())
        now = time.monotonic()

        # Suppress mic-open pop / AGC transients during the first 350ms after start/reset.
        if (now - buf.stream_started_ts) < MIC_OPEN_GRACE_S:
            return None

        rms = await asyncio.to_thread(pcm16_rms, pcm_bytes)
        speech_thresh = max(RMS_SPEECH_THRESHOLD, buf.noise_floor * 2.8)
        if not buf.speech_active:
            # Adapt ambient noise floor slowly during non-speech chunks
            clamped_sample = min(rms, 1800.0)
            buf.noise_floor = max(120.0, min(1800.0, buf.noise_floor * 0.94 + clamped_sample * 0.06))

        if rms >= speech_thresh:
            buf.consecutive_speech_chunks += 1
            buf.last_speech_ts = now
            buf.speech_bytes += len(pcm_bytes)
            if rms > buf.peak_rms:
                buf.peak_rms = rms
            if buf.consecutive_speech_chunks >= MIN_CONSECUTIVE_SPEECH_CHUNKS:
                buf.speech_active = True
        else:
            if not buf.speech_active:
                buf.consecutive_speech_chunks = 0
                buf.speech_bytes = 0
                buf.peak_rms = 0.0

        if not buf.speech_active:
            return None

        buf.pcm.extend(pcm_bytes)
        should_flush = len(buf.pcm) > MAX_UTTERANCE_BYTES or (
            (now - buf.last_speech_ts) >= estimate_eot_pause_s(buf.last_interim_text)
            and len(buf.pcm) >= MIN_SPEECH_BYTES
        )
        if should_flush:
            payload = bytes(buf.pcm)
            peak = buf.peak_rms
            sp_bytes = buf.speech_bytes
            nf = buf.noise_floor
            buf.pcm.clear()
            buf.speech_active = False
            buf.consecutive_speech_chunks = 0
            buf.speech_bytes = 0
            buf.peak_rms = 0.0
            buf.last_interim_text = ""

            min_peak = max(MIN_PEAK_SPEECH_RMS, nf * 3.2)
            if peak < min_peak or sp_bytes < MIN_SPEECH_BYTES_ACTIVE:
                logger.info(
                    "STT_SKIP session=%s bytes=%d peak_rms=%.1f noise_floor=%.1f speech_bytes=%d",
                    session_id,
                    len(payload),
                    peak,
                    nf,
                    sp_bytes,
                )
                return None

            wav_bytes = await asyncio.to_thread(_wrap_pcm16_wav, payload, SAMPLE_RATE)
            self.last_flush_stats[session_id] = {
                "wav_bytes": len(wav_bytes),
                "peak_rms": round(peak, 1),
                "noise_floor": round(nf, 1),
                "speech_bytes": sp_bytes,
            }
            return wav_bytes

        return None

    async def transcribe_chunk(self, pcm_bytes: bytes, session_id: str) -> tuple[str, bool]:
        wav_bytes = await self.pop_ready_wav(pcm_bytes, session_id)
        if not wav_bytes:
            return "", False
        text = (await self._transcribe_wav_bytes(wav_bytes)).strip()
        if not text:
            return "", False
        return text, True

    async def reset_stream(self, session_id: str) -> None:
        buf = self._buffers.pop(session_id, None)
        if buf:
            buf.pcm.clear()


class WhisperHTTPSTTAdapter:
    """Optional VAD-endpointed Groq, OpenAI, or Custom `/audio/transcriptions` STT adapter."""

    def __init__(
        self,
        provider: str,
        api_key: str = "",
        http_client: httpx.AsyncClient | None = None,
        model: str | None = None,
        base_url: str | None = None,
        language: str = "en",
    ) -> None:
        self.provider = provider
        self.engine_name = f"{provider}_whisper" if provider in ("groq", "openai") else "custom_stt"
        self._api_key = (api_key or "").strip()
        self._http_client = http_client
        self.language = (language or "en").strip()
        if provider == "groq":
            self.endpoint = "https://api.groq.com/openai/v1/audio/transcriptions"
            self.model = model or "whisper-large-v3-turbo"
        elif provider == "openai":
            self.endpoint = "https://api.openai.com/v1/audio/transcriptions"
            self.model = model or "whisper-1"
        else:
            raw_base = (base_url or os.getenv("STT_BASE_URL") or "").strip().rstrip("/")
            if raw_base and not raw_base.endswith("/audio/transcriptions"):
                raw_base = f"{raw_base}/audio/transcriptions"
            self.endpoint = raw_base
            self.model = model or os.getenv("STT_MODEL") or "whisper-1"
        self._buffers: dict[str, _AudioSessionBuffer] = {}

    def set_http_client(self, client: httpx.AsyncClient | None) -> None:
        self._http_client = client

    def is_configured(self) -> bool:
        if self.provider == "custom":
            return bool(self.endpoint)
        return bool(self._api_key)

    def missing_env_vars(self) -> list[str]:
        if self.is_configured():
            return []
        if self.provider == "groq":
            return ["GROQ_API_KEY"]
        if self.provider == "openai":
            return ["OPENAI_API_KEY"]
        return ["STT_BASE_URL"]

    async def _post_wav(self, pcm_bytes: bytes) -> str:
        wav_bytes = await asyncio.to_thread(_wrap_pcm16_wav, pcm_bytes, SAMPLE_RATE)
        headers: dict[str, str] = {}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        files = {"file": ("audio.wav", wav_bytes, "audio/wav")}
        data = {"model": self.model, "response_format": "json"}
        if self.language:
            data["language"] = self.language

        client = self._http_client or httpx.AsyncClient(timeout=15.0)
        owns_client = self._http_client is None
        try:
            resp = await client.post(
                self.endpoint,
                headers=headers,
                files=files,
                data=data,
                timeout=15.0,
            )
            if resp.status_code != 200:
                raise AdapterConfigError(
                    "stt_upstream_error",
                    f"{self.engine_name} returned HTTP {resp.status_code}: {resp.text[:160]}",
                    recoverable=True,
                )
            payload = resp.json()
            return str(payload.get("text") or "").strip()
        finally:
            if owns_client:
                await client.aclose()

    async def transcribe_chunk(self, pcm_bytes: bytes, session_id: str) -> tuple[str, bool]:
        if not self.is_configured():
            raise AdapterConfigError(
                "stt_missing_key",
                f"Explicit STT provider '{self.provider}' requires {', '.join(self.missing_env_vars())}. Switch STT to Auto, Gemini, or Browser for zero extra keys.",
                recoverable=True,
            )
        if not pcm_bytes:
            return "", False

        buf = self._buffers.setdefault(session_id, _AudioSessionBuffer())
        now = time.monotonic()
        rms = await asyncio.to_thread(pcm16_rms, pcm_bytes)

        if rms >= RMS_SPEECH_THRESHOLD:
            buf.speech_active = True
            buf.last_speech_ts = now

        if not buf.speech_active:
            return "", False

        buf.pcm.extend(pcm_bytes)
        should_flush = len(buf.pcm) > MAX_UTTERANCE_BYTES or (
            (now - buf.last_speech_ts) >= estimate_eot_pause_s(buf.last_interim_text)
            and len(buf.pcm) >= MIN_SPEECH_BYTES
        )
        if should_flush:
            payload = bytes(buf.pcm)
            buf.pcm.clear()
            buf.speech_active = False
            buf.last_interim_text = ""
            text = await self._post_wav(payload)
            return text, bool(text)

        if (now - buf.last_interim_ts) >= 1.2 and len(buf.pcm) >= SAMPLE_RATE * BYTES_PER_SAMPLE and not buf.inflight:
            buf.inflight = True
            buf.last_interim_ts = now
            try:
                text = await self._post_wav(bytes(buf.pcm))
                buf.last_interim_text = text
                return text, False
            finally:
                buf.inflight = False

        return "", False

    async def reset_stream(self, session_id: str) -> None:
        buf = self._buffers.pop(session_id, None)
        if buf:
            buf.pcm.clear()


class DeepgramWSSTTAdapter:
    """Optional full-duplex Deepgram Nova streaming WebSocket STT adapter."""

    engine_name = "deepgram_ws"

    def __init__(self, api_key: str) -> None:
        self._api_key = api_key
        self._sessions: dict[str, _DeepgramSessionState] = {}

    def is_configured(self) -> bool:
        return bool(self._api_key)

    def missing_env_vars(self) -> list[str]:
        return [] if self._api_key else ["DEEPGRAM_API_KEY"]

    async def _ensure_connected(self, session_id: str) -> _DeepgramSessionState:
        state = self._sessions.get(session_id)
        if state and state.ws is not None and not state.closed:
            return state

        state = _DeepgramSessionState()
        self._sessions[session_id] = state
        url = (
            "wss://api.deepgram.com/v1/listen"
            "?model=nova-2&encoding=linear16&sample_rate=16000&channels=1"
            "&interim_results=true&punctuate=true&endpointing=550"
        )
        headers = {"Authorization": f"Token {self._api_key}"}
        try:
            ws = await websockets.connect(url, additional_headers=headers, ping_interval=20)
        except Exception as exc:
            state.closed = True
            raise AdapterConfigError(
                "stt_connect_error",
                f"Failed to connect to Deepgram streaming WS: {exc}",
                recoverable=True,
            ) from exc

        state.ws = ws

        async def _reader() -> None:
            try:
                async for message in ws:
                    if isinstance(message, bytes):
                        continue
                    data = json.loads(message)
                    alts = (data.get("channel") or {}).get("alternatives") or []
                    transcript = str(alts[0].get("transcript") or "").strip() if alts else ""
                    if not transcript:
                        continue
                    is_final = bool(data.get("is_final") and data.get("speech_final", True))
                    await state.results.put((transcript, is_final))
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug("Deepgram reader closed for %s: %s", session_id, exc)
            finally:
                state.closed = True

        state.reader_task = asyncio.create_task(_reader())
        return state

    async def transcribe_chunk(self, pcm_bytes: bytes, session_id: str) -> tuple[str, bool]:
        if not self.is_configured():
            raise AdapterConfigError(
                "stt_missing_key",
                "Explicit STT provider 'deepgram' requires DEEPGRAM_API_KEY. Switch STT to Auto, Gemini, or Browser for zero extra keys.",
                recoverable=True,
            )
        state = await self._ensure_connected(session_id)
        if pcm_bytes and state.ws is not None:
            await state.ws.send(pcm_bytes)

        latest_text = ""
        latest_final = False
        while not state.results.empty():
            text, is_final = state.results.get_nowait()
            latest_text = text
            latest_final = latest_final or is_final
        return latest_text, latest_final

    async def reset_stream(self, session_id: str) -> None:
        state = self._sessions.pop(session_id, None)
        if not state:
            return
        state.closed = True
        if state.reader_task:
            state.reader_task.cancel()
        if state.ws is not None:
            try:
                await state.ws.close()
            except Exception:
                pass


@dataclass
class _DeepgramSessionState:
    ws: object | None = None
    reader_task: asyncio.Task[None] | None = None
    results: asyncio.Queue[tuple[str, bool]] = field(default_factory=asyncio.Queue)
    closed: bool = False


class UnconfiguredSTTAdapter:
    """Explicit error adapter used ONLY when user manually selects an external STT without its key."""

    def __init__(self, provider: str = "external", required_vars: list[str] | None = None) -> None:
        self.provider = provider
        self.engine_name = "unconfigured"
        self._required_vars = required_vars or [f"{provider.upper()}_API_KEY"]
        self._warned_sessions: set[str] = set()

    def is_configured(self) -> bool:
        return False

    def missing_env_vars(self) -> list[str]:
        return list(self._required_vars)

    async def transcribe_chunk(self, pcm_bytes: bytes, session_id: str) -> tuple[str, bool]:
        if session_id not in self._warned_sessions:
            self._warned_sessions.add(session_id)
            raise AdapterConfigError(
                "stt_missing_key",
                f"Explicit STT provider '{self.provider}' requires {', '.join(self._required_vars)}. "
                "Switch STT to Auto, Gemini, or Browser for zero extra STT keys.",
                recoverable=True,
            )
        return "", False

    async def reset_stream(self, session_id: str) -> None:
        self._warned_sessions.discard(session_id)


def build_stt_adapter(
    http_client: httpx.AsyncClient | None = None,
    *,
    requested_provider: str | None = None,
    has_gemini_key: bool = False,
    harness_url: str = "http://127.0.0.1:3456",
    stt_base_url: str = "",
    stt_model: str = "",
    stt_language: str = "en",
) -> BaseSTTAdapter:
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    effective_gemini = bool(gemini_key or has_gemini_key)
    resolved = resolve_stt_provider(requested_provider, has_gemini_key=effective_gemini)

    if resolved == "browser":
        return BrowserSTTAdapter()
    if resolved == "gemini":
        return GeminiSTTAdapter(
            api_key=gemini_key,
            harness_url=harness_url,
            http_client=http_client,
            model=stt_model,
            language=stt_language,
            has_remote_gemini_key=has_gemini_key,
        )

    if resolved == "deepgram":
        key = os.getenv("DEEPGRAM_API_KEY", "").strip()
        return DeepgramWSSTTAdapter(key) if key else UnconfiguredSTTAdapter("deepgram", ["DEEPGRAM_API_KEY"])
    if resolved == "groq":
        key = os.getenv("GROQ_API_KEY", "").strip()
        return (
            WhisperHTTPSTTAdapter("groq", key, http_client, model=stt_model or None, language=stt_language)
            if key
            else UnconfiguredSTTAdapter("groq", ["GROQ_API_KEY"])
        )
    if resolved == "openai":
        key = os.getenv("OPENAI_API_KEY", "").strip()
        return (
            WhisperHTTPSTTAdapter("openai", key, http_client, model=stt_model or None, language=stt_language)
            if key
            else UnconfiguredSTTAdapter("openai", ["OPENAI_API_KEY"])
        )
    if resolved == "custom":
        base = (stt_base_url or os.getenv("STT_BASE_URL") or "").strip()
        key = os.getenv("STT_API_KEY", "").strip()
        return (
            WhisperHTTPSTTAdapter("custom", key, http_client, model=stt_model or None, base_url=base, language=stt_language)
            if base
            else UnconfiguredSTTAdapter("custom", ["STT_BASE_URL"])
        )

    return BrowserSTTAdapter()
