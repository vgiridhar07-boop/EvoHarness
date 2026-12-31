"""EvoHarness FastAPI Full-Duplex Streaming Voice Gateway (Layer 2, port 8001).

Provider-agnostic design:
- LLM: Routes through EvoHarness LLMRouter (/api/voice/chat-stream & /api/harness/stream)
  with standalone BYOK fallback for Gemini, Anthropic/Claude, xAI/Grok, Groq, OpenAI,
  OpenRouter, and Custom OpenAI-compatible (including keyless local Ollama/vLLM/LM Studio).
- STT: Independent zero-extra-key chain (auto: Gemini BYOK -> Browser Speech API), plus
  optional Groq/OpenAI/Deepgram/Custom only when explicitly selected.
- TTS: Independent zero-key edge-tts neural streaming default across all LLM/STT combos.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import struct
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, AsyncIterator

import httpx
import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

# Load voice_gateway/.env first, then root repo .env as non-overriding fallback.
_HERE = Path(__file__).resolve().parent
load_dotenv(_HERE / ".env", override=False)
load_dotenv(_HERE.parent / ".env", override=False)

from adapters import (  # noqa: E402
    AdapterConfigError,
    BaseSTTAdapter,
    BaseTTSAdapter,
    build_stt_adapter,
    build_tts_adapter,
    detect_voice_repo,
    resolve_stt_provider,
)
from adapters.stt_adapter import VALID_STT_PROVIDERS  # noqa: E402
from adapters.tts_adapter import VALID_TTS_PROVIDERS  # noqa: E402
from clause_buffer import ClauseBuffer  # noqa: E402
from intent_router import (  # noqa: E402
    HarnessMode,
    classify_intent,
    detect_approval_response,
    estimate_eot_pause_s,
)
from memory_pipeline import MemoryPipeline  # noqa: E402
from tone_presets import (  # noqa: E402
    DEFAULT_TONE_ID,
    get_tone_preset,
    is_valid_tone,
    list_tone_presets,
)

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("voice_gateway")

HARNESS_URL = os.getenv("EVOHARNESS_URL", "http://127.0.0.1:3456").rstrip("/")
HARNESS_ACTION_FILLER_DELAY_S = 1.2

# Watchdog timeouts & WebSocket heartbeat intervals (seconds)
STT_FINALIZE_TIMEOUT_S = float(os.getenv("VOICE_STT_TIMEOUT_S", "8.0"))
TTFT_TIMEOUT_S = float(os.getenv("VOICE_TTFT_TIMEOUT_S", "12.0"))
HARNESS_TOOL_TIMEOUT_S = float(os.getenv("VOICE_TOOL_TIMEOUT_S", "45.0"))
TTS_CLAUSE_TIMEOUT_S = float(os.getenv("VOICE_TTS_TIMEOUT_S", "10.0"))
WS_PING_INTERVAL_S = float(os.getenv("VOICE_WS_PING_INTERVAL_S", "15.0"))
WS_PONG_TIMEOUT_S = float(os.getenv("VOICE_WS_PONG_TIMEOUT_S", "10.0"))
TIMEOUT_RECOVERY_LINE = "Sorry, that timed out—go ahead, I'm listening."

_ALLOWED_ORIGINS = [
    "http://localhost:3456",
    "http://127.0.0.1:3456",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:8001",
    "http://127.0.0.1:8001",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]


def pack_audio_frame(turn_id: int, audio_bytes: bytes) -> bytes:
    """Prefix raw audio bytes with 4-byte big-endian uint32 turn_id."""
    safe_turn_id = max(0, int(turn_id)) & 0xFFFFFFFF
    return struct.pack(">I", safe_turn_id) + audio_bytes


def unpack_audio_frame(frame: bytes) -> tuple[int, bytes]:
    if len(frame) < 4:
        raise ValueError("Audio frame shorter than 4-byte turn_id header.")
    turn_id = struct.unpack(">I", frame[:4])[0]
    return turn_id, frame[4:]


def detect_env_llm_provider() -> tuple[str | None, str | None, str | None, str | None]:
    """Return (provider, api_key, model, base_url) from standalone env vars if configured."""
    preferred = os.getenv("LLM_PROVIDER", "auto").strip().lower()
    explicit_model = os.getenv("LLM_MODEL", "").strip() or None
    custom_base = os.getenv("LLM_BASE_URL", "").strip().rstrip("/") or None
    custom_key = os.getenv("LLM_API_KEY", "").strip()

    candidates: list[tuple[str, str, str, str | None]] = [
        ("anthropic", os.getenv("ANTHROPIC_API_KEY", "").strip(), "claude-3-5-haiku-latest", None),
        ("xai", os.getenv("XAI_API_KEY", "").strip(), "grok-3-mini", "https://api.x.ai/v1/chat/completions"),
        ("groq", os.getenv("GROQ_API_KEY", "").strip(), "llama-3.3-70b-versatile", "https://api.groq.com/openai/v1/chat/completions"),
        ("gemini", os.getenv("GEMINI_API_KEY", "").strip(), "gemini-3.5-flash-lite", None),
        ("openai", os.getenv("OPENAI_API_KEY", "").strip(), "gpt-4o-mini", "https://api.openai.com/v1/chat/completions"),
        ("openrouter", os.getenv("OPENROUTER_API_KEY", "").strip(), "openai/gpt-4o-mini", "https://openrouter.ai/api/v1/chat/completions"),
    ]

    if preferred in ("custom", "openai_compatible", "ollama", "vllm", "lmstudio"):
        if custom_base:
            endpoint = custom_base if custom_base.endswith("/chat/completions") else f"{custom_base}/chat/completions"
            return "custom", custom_key, explicit_model or "llama3.2", endpoint
        return None, None, None, None

    if preferred == "grok":
        preferred = "xai"

    if preferred != "auto":
        for name, key, default_model, base in candidates:
            if name == preferred and key:
                return name, key, explicit_model or default_model, base
        return None, None, None, None

    for name, key, default_model, base in candidates:
        if key:
            return name, key, explicit_model or default_model, base

    if custom_base:
        endpoint = custom_base if custom_base.endswith("/chat/completions") else f"{custom_base}/chat/completions"
        return "custom", custom_key, explicit_model or "llama3.2", endpoint
    return None, None, None, None


def _extract_harness_state(harness_cfg: dict[str, Any]) -> dict[str, Any]:
    """Normalize nested or flat /api/voice/config payload safely."""
    llm_obj = harness_cfg.get("llm") if isinstance(harness_cfg.get("llm"), dict) else {}
    stt_obj = harness_cfg.get("stt") if isinstance(harness_cfg.get("stt"), dict) else {}
    tts_obj = harness_cfg.get("tts") if isinstance(harness_cfg.get("tts"), dict) else {}

    has_gemini_local = bool(os.getenv("GEMINI_API_KEY", "").strip())
    has_gemini_remote = bool(
        stt_obj.get("hasGeminiKey")
        or harness_cfg.get("hasGeminiKey")
        or harness_cfg.get("has_gemini_key")
    )
    has_llm_key = bool(llm_obj.get("hasKey") or harness_cfg.get("has_llm_key"))
    llm_provider = str(llm_obj.get("provider") or harness_cfg.get("active_provider") or "").strip()
    llm_model = str(llm_obj.get("model") or harness_cfg.get("active_model") or "").strip()

    stt_provider = str(
        stt_obj.get("provider")
        or harness_cfg.get("sttProvider")
        or os.getenv("STT_PROVIDER")
        or os.getenv("STT_ENGINE")
        or "auto"
    ).strip().lower()
    if stt_provider not in VALID_STT_PROVIDERS:
        stt_provider = "auto"

    tts_provider = str(
        tts_obj.get("provider")
        or harness_cfg.get("ttsProvider")
        or os.getenv("TTS_PROVIDER")
        or os.getenv("TTS_ENGINE")
        or "edge_tts"
    ).strip().lower()
    if tts_provider not in VALID_TTS_PROVIDERS:
        tts_provider = "edge_tts"
    if tts_provider == "auto":
        tts_provider = "edge_tts"

    return {
        "has_llm_key": has_llm_key,
        "llm_provider": llm_provider,
        "llm_model": llm_model,
        "has_gemini_key_remote": has_gemini_remote,
        "has_gemini_key": bool(has_gemini_local or has_gemini_remote),
        "stt_provider": stt_provider,
        "stt_base_url": str(stt_obj.get("sttBaseUrl") or os.getenv("STT_BASE_URL") or "").strip(),
        "stt_model": str(stt_obj.get("sttModel") or os.getenv("STT_MODEL") or "").strip(),
        "stt_language": str(stt_obj.get("sttLanguage") or os.getenv("STT_LANGUAGE") or "en").strip() or "en",
        "tts_provider": tts_provider,
        "tts_voice": str(
            tts_obj.get("ttsVoice")
            or harness_cfg.get("ttsVoice")
            or harness_cfg.get("tts_voice")
            or ""
        ).strip(),
    }


async def _iter_sse_events(response: httpx.Response) -> AsyncIterator[tuple[str, dict[str, Any]]]:
    """Parse standard Server-Sent Events (event: / data:) cleanly across arbitrary chunks."""
    event_name = "message"
    data_lines: list[str] = []

    async for raw_line in response.aiter_lines():
        line = raw_line.rstrip("\r")
        if not line:
            if data_lines:
                raw_data = "\n".join(data_lines).strip()
                data_lines.clear()
                if raw_data and raw_data != "[DONE]":
                    try:
                        payload = json.loads(raw_data)
                    except ValueError:
                        payload = {"raw": raw_data}
                    if isinstance(payload, dict):
                        yield event_name, payload
                event_name = "message"
            continue
        if line.startswith(":"):
            continue
        if line.startswith("event:"):
            event_name = line[6:].strip() or "message"
        elif line.startswith("data:"):
            data_lines.append(line[5:].lstrip())

    if data_lines:
        raw_data = "\n".join(data_lines).strip()
        if raw_data and raw_data != "[DONE]":
            try:
                payload = json.loads(raw_data)
            except ValueError:
                payload = {"raw": raw_data}
            if isinstance(payload, dict):
                yield event_name, payload


async def _stream_direct_llm(
    http_client: httpx.AsyncClient,
    provider: str,
    api_key: str,
    model: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    base_url: str | None = None,
) -> AsyncIterator[str]:
    """Stream text deltas directly from a configured standalone BYOK provider."""
    if provider in ("openai", "groq", "openrouter", "xai", "custom"):
        default_urls = {
            "openai": "https://api.openai.com/v1/chat/completions",
            "groq": "https://api.groq.com/openai/v1/chat/completions",
            "openrouter": "https://openrouter.ai/api/v1/chat/completions",
            "xai": "https://api.x.ai/v1/chat/completions",
        }
        url = base_url or default_urls.get(provider, "")
        if not url:
            raise AdapterConfigError("llm_missing_base_url", f"Missing base_url for LLM provider '{provider}'.")
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        payload = {
            "model": model,
            "stream": True,
            "temperature": 0.6,
            "max_tokens": 480,
            "messages": [{"role": "system", "content": system_prompt}, *messages],
        }
        async with http_client.stream("POST", url, headers=headers, json=payload, timeout=60.0) as resp:
            if resp.status_code != 200:
                body = await resp.aread()
                raise AdapterConfigError(
                    "llm_upstream_error",
                    f"{provider} LLM returned HTTP {resp.status_code}: {body[:200].decode(errors='replace')}",
                )
            async for _, data in _iter_sse_events(resp):
                choices = data.get("choices") or []
                if choices:
                    delta = (choices[0].get("delta") or {}).get("content")
                    if delta:
                        yield str(delta)
        return

    if provider == "anthropic":
        headers = {
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
        }
        payload = {
            "model": model,
            "max_tokens": 480,
            "temperature": 0.6,
            "stream": True,
            "system": system_prompt,
            "messages": messages,
        }
        async with http_client.stream("POST", "https://api.anthropic.com/v1/messages", headers=headers, json=payload, timeout=60.0) as resp:
            if resp.status_code != 200:
                body = await resp.aread()
                raise AdapterConfigError(
                    "llm_upstream_error",
                    f"Anthropic returned HTTP {resp.status_code}: {body[:200].decode(errors='replace')}",
                )
            async for event, data in _iter_sse_events(resp):
                if event == "content_block_delta":
                    delta = (data.get("delta") or {}).get("text")
                    if delta:
                        yield str(delta)
        return

    if provider == "gemini":
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse&key={api_key}"
        contents = [
            {
                "role": "model" if m["role"] == "assistant" else "user",
                "parts": [{"text": m["content"]}],
            }
            for m in messages
        ]
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": contents,
            "generationConfig": {"temperature": 0.6, "maxOutputTokens": 480},
        }
        async with http_client.stream("POST", url, json=payload, timeout=60.0) as resp:
            if resp.status_code != 200:
                body = await resp.aread()
                raise AdapterConfigError(
                    "llm_upstream_error",
                    f"Gemini returned HTTP {resp.status_code}: {body[:200].decode(errors='replace')}",
                )
            async for _, data in _iter_sse_events(resp):
                candidates = data.get("candidates") or []
                if not candidates:
                    continue
                parts = ((candidates[0].get("content") or {}).get("parts")) or []
                for part in parts:
                    text = part.get("text")
                    if text:
                        yield str(text)
        return

    raise AdapterConfigError("llm_unsupported", f"Unsupported LLM provider: {provider}")


async def _stream_harness_chat_proxy(
    http_client: httpx.AsyncClient,
    harness_url: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    voice_tone: str,
) -> AsyncIterator[str]:
    """Stream fast-chat reply via EvoHarness LLMRouter SSE proxy."""
    url = f"{harness_url}/api/voice/chat-stream"
    payload = {
        "system_prompt": system_prompt,
        "messages": messages,
        "voice_tone": voice_tone,
        "temperature": 0.6,
        "max_tokens": 480,
    }
    try:
        async with http_client.stream("POST", url, json=payload, timeout=60.0) as resp:
            if resp.status_code != 200:
                body = await resp.aread()
                msg = body[:240].decode(errors="replace")
                try:
                    err_obj = json.loads(msg)
                    msg = str(err_obj.get("message") or err_obj.get("error") or msg)
                except ValueError:
                    pass
                raise AdapterConfigError(
                    "llm_missing_key" if resp.status_code in (400, 401, 412) else "llm_proxy_error",
                    msg or f"EvoHarness chat-stream returned HTTP {resp.status_code}.",
                )
            async for event, data in _iter_sse_events(resp):
                if event == "token":
                    text = data.get("text")
                    if text:
                        yield str(text)
                elif event == "error":
                    raise AdapterConfigError(
                        str(data.get("code") or "llm_proxy_error"),
                        str(data.get("message") or "EvoHarness chat-stream failed."),
                        recoverable=bool(data.get("recoverable", True)),
                    )
                elif event == "done":
                    return
    except httpx.HTTPError as exc:
        raise AdapterConfigError(
            "harness_unreachable",
            f"Cannot reach EvoHarness fast-chat proxy at {url}: {exc}. Configure an LLM provider in EvoHarness Settings or voice_gateway/.env.",
            recoverable=True,
        ) from exc


def _pick_filler_phrase(matched_signals: list[str]) -> str:
    if "obsidian" in matched_signals:
        return "Checking your Obsidian notes now."
    if "web_research" in matched_signals:
        return "Let me look that up for you."
    if "browser" in matched_signals:
        return "Opening that in the browser now."
    if "filesystem" in matched_signals or "code_exec" in matched_signals:
        return "Running that check now."
    return "Let me handle that for you."


@dataclass
class VoiceSession:
    session_id: str
    websocket: WebSocket
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    turn_id: int = 0
    active_task: asyncio.Task[None] | None = None
    tone_preset: str = DEFAULT_TONE_ID
    speech_rate: float = 1.0
    harness_mode: HarnessMode = "auto"
    muted: bool = False
    user_id: str = "local-user"
    pending_approval_id: str | None = None
    state: str = "idle"
    closed: bool = False
    created_at: float = field(default_factory=time.time)
    # Independent STT/TTS/LLM tracking per session
    stt_provider: str = "auto"
    stt_resolved: str = "browser"
    stt_language: str = "en"
    stt_base_url: str = ""
    stt_model: str = ""
    has_gemini_key: bool = False
    has_gemini_key_remote: bool = False
    tts_provider: str = "edge_tts"
    tts_voice: str = ""
    llm_provider: str = "unconfigured"
    llm_model: str = ""
    stt_adapter: BaseSTTAdapter | None = None
    tts_adapter: BaseTTSAdapter | None = None
    stt_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    turns_completed: int = 0
    last_pong_ts: float = field(default_factory=time.monotonic)
    pong_event: asyncio.Event = field(default_factory=asyncio.Event)
    heartbeat_task: asyncio.Task[None] | None = None
    reconnected: bool = False

    def next_turn_id(self) -> int:
        self.turn_id += 1
        return self.turn_id

    def is_turn_active(self, turn_id: int) -> bool:
        return not self.closed and self.turn_id == turn_id

    def config_ack_payload(self, *, restarted: bool = False) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "type": "config_ack",
            "tone_preset": self.tone_preset,
            "voice_tone": self.tone_preset,
            "speech_rate": self.speech_rate,
            "harness_mode": self.harness_mode,
            "muted": self.muted,
            "turn_id": self.turn_id,
            "stt_provider": self.stt_provider,
            "stt_resolved": self.stt_resolved,
            "stt_engine": self.stt_adapter.engine_name if self.stt_adapter else f"{self.stt_resolved}_stt",
            "stt_language": self.stt_language,
            "requires_extra_stt_key": self.stt_resolved not in ("gemini", "browser"),
            "has_gemini_key": self.has_gemini_key,
            "tts_provider": self.tts_provider,
            "tts_engine": self.tts_adapter.engine_name if self.tts_adapter else self.tts_provider,
            "tts_voice": self.tts_voice,
            "llm_provider": self.llm_provider,
            "llm_model": self.llm_model,
        }
        if restarted:
            payload["restarted"] = True
        return payload

    async def send_json(self, payload: dict[str, Any]) -> None:
        if self.closed:
            return
        async with self.send_lock:
            if not self.closed:
                try:
                    await self.websocket.send_json(payload)
                except Exception as exc:
                    logger.warning("WS send_json failed (session=%s type=%s): %s", self.session_id, payload.get("type"), exc)

    async def send_audio(
        self,
        turn_id: int,
        audio_bytes: bytes,
        tts: BaseTTSAdapter,
        *,
        clause_index: int,
        complete_clause: bool,
        final: bool = False,
    ) -> bool:
        """Atomically verify turn_id and send audio_meta + turn_id-prefixed binary frame."""
        if not audio_bytes or not self.is_turn_active(turn_id):
            return False
        frame = pack_audio_frame(turn_id, audio_bytes)
        meta = {
            "type": "audio_meta",
            "turn_id": turn_id,
            "codec": tts.codec,
            "mime": tts.mime,
            "sample_rate": tts.sample_rate,
            "channels": 1,
            "provider": tts.engine_name,
            "clause_index": clause_index,
            "complete_clause": complete_clause,
            "final": final,
        }
        async with self.send_lock:
            if not self.is_turn_active(turn_id):
                return False
            try:
                await self.websocket.send_json(meta)
                await self.websocket.send_bytes(frame)
            except Exception as exc:
                logger.warning("WS send_audio failed (session=%s tid=%s): %s", self.session_id, turn_id, exc)
                return False
            return True

    async def set_state(self, state: str, **extra: Any) -> None:
        self.state = state
        payload: dict[str, Any] = {"type": "agent_state", "state": state, "turn_id": self.turn_id}
        payload.update(extra)
        await self.send_json(payload)

    async def emit_error(self, code: str, message: str, *, recoverable: bool = True) -> None:
        await self.send_json(
            {
                "type": "error",
                "code": code,
                "message": message,
                "recoverable": recoverable,
                "turn_id": self.turn_id,
            }
        )


class GatewayRuntime:
    """Shared app-scoped runtime holding persistent httpx client, defaults, memory, and sessions."""

    def __init__(self, harness_url: str = HARNESS_URL) -> None:
        self.harness_url = harness_url.rstrip("/")
        self.http_client: httpx.AsyncClient | None = None
        self.stt: BaseSTTAdapter = build_stt_adapter()
        self.tts: BaseTTSAdapter = build_tts_adapter()
        self.memory = MemoryPipeline(harness_url=self.harness_url)
        self.sessions: dict[str, VoiceSession] = {}
        self.voice_repo: str = detect_voice_repo()

    async def startup(self) -> None:
        self.http_client = httpx.AsyncClient(
            limits=httpx.Limits(max_connections=40, max_keepalive_connections=16),
            timeout=httpx.Timeout(connect=5.0, read=120.0, write=15.0, pool=5.0),
        )
        _, harness_cfg = await self.check_harness_health()
        hstate = _extract_harness_state(harness_cfg)
        self.stt = build_stt_adapter(
            self.http_client,
            requested_provider=hstate["stt_provider"],
            has_gemini_key=hstate["has_gemini_key_remote"],
            harness_url=self.harness_url,
            stt_base_url=hstate["stt_base_url"],
            stt_model=hstate["stt_model"],
            stt_language=hstate["stt_language"],
        )
        self.tts = build_tts_adapter(self.http_client, requested_provider=hstate["tts_provider"])
        self.memory.set_http_client(self.http_client)
        self.memory.set_summarizer(self._summarize_with_llm)

    async def shutdown(self) -> None:
        for session in list(self.sessions.values()):
            session.closed = True
            if session.active_task and not session.active_task.done():
                session.active_task.cancel()
            try:
                await self.memory.flush_session(session.session_id, clear=True)
            except Exception:
                pass
            try:
                if session.stt_adapter:
                    await session.stt_adapter.reset_stream(session.session_id)
            except Exception:
                pass
        self.sessions.clear()
        if self.http_client is not None:
            await self.http_client.aclose()
            self.http_client = None

    def sync_session_adapters(self, session: VoiceSession, harness_cfg: dict[str, Any]) -> None:
        """Synchronize session STT/TTS/LLM metadata with EvoHarness without ever blocking on missing STT keys."""
        hstate = _extract_harness_state(harness_cfg)
        session.has_gemini_key_remote = hstate["has_gemini_key_remote"]
        session.has_gemini_key = hstate["has_gemini_key"]
        env_provider, _, env_model, _ = detect_env_llm_provider()
        if hstate["has_llm_key"] and hstate["llm_provider"]:
            session.llm_provider = hstate["llm_provider"]
            session.llm_model = hstate["llm_model"]
        elif env_provider:
            session.llm_provider = env_provider
            session.llm_model = env_model or ""
        else:
            session.llm_provider = hstate["llm_provider"] or "unconfigured"
            session.llm_model = hstate["llm_model"]

        session.stt_resolved = resolve_stt_provider(
            session.stt_provider,
            has_gemini_key=session.has_gemini_key,
        )
        session.stt_adapter = build_stt_adapter(
            self.http_client,
            requested_provider=session.stt_provider,
            has_gemini_key=session.has_gemini_key_remote,
            harness_url=self.harness_url,
            stt_base_url=session.stt_base_url,
            stt_model=session.stt_model,
            stt_language=session.stt_language,
        )
        session.tts_adapter = build_tts_adapter(
            self.http_client,
            requested_provider=session.tts_provider,
        )

    async def _summarize_with_llm(self, previous_summary: str, turns: list[dict[str, str]]) -> str | None:
        """Optional fast Tier-2 summarizer; returns None if no direct LLM key is configured."""
        provider, api_key, model, base_url = detect_env_llm_provider()
        if not provider or not model or (not api_key and provider != "custom") or self.http_client is None:
            return None
        transcript = "\n".join(f"{t['role']}: {t['content']}" for t in turns)
        prompt = (
            "Compress this conversation into <= 180 words using exactly these sections:\n"
            "Active Goal:\nKey Facts:\nDecisions:\nOpen Threads:\nUser Preferences:\n\n"
            "Preserve names, numbers, dates, constraints, preferences, decisions, and executed tools.\n\n"
            f"Previous summary:\n{previous_summary or '(none)'}\n\n"
            f"New turns:\n{transcript}"
        )
        chunks: list[str] = []
        async for token in _stream_direct_llm(
            self.http_client,
            provider,
            api_key or "",
            model,
            "You produce concise, lossless factual session summaries.",
            [{"role": "user", "content": prompt}],
            base_url=base_url,
        ):
            chunks.append(token)
        result = "".join(chunks).strip()
        return result or None

    async def check_harness_health(self) -> tuple[bool, dict[str, Any]]:
        if self.http_client is None:
            return False, {}
        try:
            resp = await self.http_client.get(f"{self.harness_url}/api/voice/config", timeout=1.5)
            if resp.status_code == 200:
                data = resp.json()
                return True, data if isinstance(data, dict) else {}
        except (httpx.HTTPError, ValueError):
            pass
        return False, {}

    def missing_env_vars(self, harness_cfg: dict[str, Any]) -> list[str]:
        hstate = _extract_harness_state(harness_cfg)
        resolved_stt = resolve_stt_provider(hstate["stt_provider"], has_gemini_key=hstate["has_gemini_key"])
        missing: list[str] = []

        # ZERO extra STT key nag when gemini or browser resolves.
        if resolved_stt not in ("gemini", "browser"):
            stt_probe = build_stt_adapter(
                self.http_client,
                requested_provider=hstate["stt_provider"],
                has_gemini_key=hstate["has_gemini_key_remote"],
                harness_url=self.harness_url,
                stt_base_url=hstate["stt_base_url"],
                stt_model=hstate["stt_model"],
                stt_language=hstate["stt_language"],
            )
            missing.extend(stt_probe.missing_env_vars())

        env_provider, _, _, _ = detect_env_llm_provider()
        if not env_provider and not hstate["has_llm_key"]:
            missing.append("LLM provider (configure Gemini, Claude, Grok, Groq, or Open-Source in EvoHarness Settings)")
        return missing

    async def resolve_approval(self, approval_id: str, approved: bool) -> bool:
        if not self.http_client or not approval_id:
            return False
        try:
            resp = await self.http_client.post(
                f"{self.harness_url}/api/harness/approval",
                json={"approval_id": approval_id, "approved": bool(approved)},
                timeout=5.0,
            )
            return resp.status_code == 200
        except httpx.HTTPError as exc:
            logger.warning("Approval forward failed for %s: %s", approval_id, exc)
            return False

    async def _speak_clause(
        self,
        session: VoiceSession,
        turn_id: int,
        clause: str,
        clause_index: int,
        *,
        final: bool = False,
        timeout_s: float = TTS_CLAUSE_TIMEOUT_S,
    ) -> bool:
        """Synthesize a single clause with strict watchdog timeout so TTS can never deadlock a turn."""
        if not clause.strip() or not session.is_turn_active(turn_id):
            return False
        tts = session.tts_adapter or self.tts
        tone = get_tone_preset(session.tone_preset)

        async def _synthesize_and_send() -> bool:
            stream = (
                tts.synthesize_stream(clause, tone, voice_override=session.tts_voice)
                if getattr(tts, "supports_voice_override", False)
                else tts.synthesize_stream(clause, tone)
            )
            if tts.codec == "mp3":
                buf = bytearray()
                async for chunk in stream:
                    if not session.is_turn_active(turn_id):
                        return False
                    if chunk:
                        buf.extend(chunk)
                if not buf:
                    return False
                return await session.send_audio(
                    turn_id,
                    bytes(buf),
                    tts,
                    clause_index=clause_index,
                    complete_clause=True,
                    final=final,
                )

            sent_any = False
            async for chunk in stream:
                if not session.is_turn_active(turn_id):
                    return False
                if chunk:
                    ok = await session.send_audio(
                        turn_id,
                        chunk,
                        tts,
                        clause_index=clause_index,
                        complete_clause=False,
                        final=final,
                    )
                    if not ok:
                        return False
                    sent_any = True
            return sent_any

        try:
            return await asyncio.wait_for(_synthesize_and_send(), timeout=timeout_s)
        except asyncio.CancelledError:
            raise
        except asyncio.TimeoutError:
            logger.warning(
                "TTS_TIMEOUT session=%s tid=%s engine=%s timeout=%.1fs clause=%r",
                session.session_id,
                turn_id,
                tts.engine_name,
                timeout_s,
                clause[:60],
            )
            await session.emit_error(
                "tts_timeout",
                f"TTS clause timed out after {timeout_s:.0f}s ({tts.engine_name}).",
                recoverable=True,
            )
            return False
        except AdapterConfigError as exc:
            await session.emit_error(exc.code, exc.message, recoverable=exc.recoverable)
            return False
        except Exception as exc:
            logger.warning("TTS synthesis error (%s): %s", tts.engine_name, exc)
            await session.emit_error(
                "tts_error",
                f"TTS engine ({tts.engine_name}) failed: {exc}",
                recoverable=True,
            )
            return False

    async def _speak_recovery(self, session: VoiceSession, turn_id: int, text: str = TIMEOUT_RECOVERY_LINE) -> None:
        """Best-effort short spoken recovery line that never throws or blocks."""
        if not session.is_turn_active(turn_id):
            return
        try:
            await session.send_json(
                {"type": "assistant_text_delta", "turn_id": turn_id, "text": text, "is_final": True, "full_text": text}
            )
            await self._speak_clause(session, turn_id, text, 0, final=True, timeout_s=min(5.0, TTS_CLAUSE_TIMEOUT_S))
        except asyncio.CancelledError:
            raise
        except Exception:
            pass

    async def handle_barge_in(self, session: VoiceSession) -> float:
        """<50ms cancellation: increment turn_id, cancel AND await active task cleanup, reset STT."""
        started = time.perf_counter()
        new_tid = session.next_turn_id()
        task = session.active_task
        session.active_task = None
        if task and not task.done():
            task.cancel()
            try:
                await asyncio.wait_for(asyncio.shield(task), timeout=1.0)
            except (asyncio.CancelledError, asyncio.TimeoutError):
                pass
            except Exception as exc:
                logger.debug("Barge-in task cleanup warning (session=%s): %s", session.session_id, exc)
        stt = session.stt_adapter or self.stt
        asyncio.create_task(stt.reset_stream(session.session_id))
        logger.info("BARGE_IN session=%s new_tid=%s cancelled_task=%s", session.session_id, new_tid, bool(task))
        await session.set_state("interrupted")
        await session.set_state("listening")
        return (time.perf_counter() - started) * 1000.0

    async def start_turn(self, session: VoiceSession, utterance: str) -> None:
        clean = (utterance or "").strip()
        if not clean:
            return

        if session.active_task and not session.active_task.done():
            old_task = session.active_task
            session.active_task = None
            old_task.cancel()
            try:
                await asyncio.wait_for(old_task, timeout=0.5)
            except (asyncio.CancelledError, asyncio.TimeoutError):
                pass
            except Exception:
                pass

        turn_id = session.next_turn_id()
        task = asyncio.create_task(self._execute_turn(session, turn_id, clean))
        session.active_task = task

        def _clear_task(t: asyncio.Task[None]) -> None:
            if session.active_task is t:
                session.active_task = None

        task.add_done_callback(_clear_task)

    async def _execute_turn(self, session: VoiceSession, turn_id: int, utterance: str) -> None:
        clause_buf = ClauseBuffer()
        clause_index = 0
        spoken_chars = 0
        assistant_full_parts: list[str] = []
        tools_used: list[str] = []
        turn_started_perf = time.perf_counter()
        ttfa_ms: float | None = None
        input_tokens = 0
        stage = "init"
        ws_state = str(getattr(session.websocket, "client_state", "connected"))

        try:
            await session.set_state("thinking")
            mem_session = self.memory.get_session(session.session_id)
            recent = [{"role": t.role, "route": t.route} for t in mem_session.hot_window[-4:]]
            intent = classify_intent(utterance, recent_turns=recent, harness_mode=session.harness_mode)
            logger.info("TURN_START session=%s tid=%s route=%s text=%r", session.session_id, turn_id, intent.route, utterance[:80])

            # Tier-3 Obsidian recall strictly capped <200ms and top-3 snippets so TTFA is never blocked.
            stage = "tier3_recall"
            tier3_items = await self.memory.recall_tier3(utterance, session.session_id, top_k=3)
            tone = get_tone_preset(session.tone_preset)
            system_prompt, messages, breakdown = self.memory.assemble_prompt(
                session.session_id,
                utterance,
                tone,
                tier3_items=tier3_items,
            )
            input_tokens = int(breakdown.get("total_tokens", 0))

            self.memory.record_turn(session.session_id, "user", utterance, route=intent.route)

            async def flush_clauses(clauses: list[str], cards: list[dict[str, Any]], *, final: bool = False) -> None:
                nonlocal clause_index, spoken_chars, ttfa_ms
                for card in cards:
                    if not session.is_turn_active(turn_id):
                        return
                    await session.send_json({"type": "rich_card", "turn_id": turn_id, **card})
                for cl in clauses:
                    if not session.is_turn_active(turn_id):
                        return
                    if session.state != "speaking":
                        await session.set_state("speaking")
                    if ttfa_ms is None:
                        ttfa_ms = round((time.perf_counter() - turn_started_perf) * 1000.0, 1)
                    ok = await self._speak_clause(session, turn_id, cl, clause_index, final=final)
                    if ok:
                        spoken_chars += len(cl)
                    clause_index += 1

            if intent.route == "fast_chat":
                stage = "fast_chat_llm"
                if self.http_client is None:
                    raise AdapterConfigError("gateway_not_ready", "Gateway HTTP client is not initialized.")

                harness_ok, harness_cfg = await self.check_harness_health()
                hstate = _extract_harness_state(harness_cfg) if harness_ok else {"has_llm_key": False}
                env_provider, env_key, env_model, env_base = detect_env_llm_provider()

                if harness_ok and hstate["has_llm_key"]:
                    token_stream = _stream_harness_chat_proxy(
                        self.http_client, self.harness_url, system_prompt, messages, session.tone_preset
                    )
                elif env_provider and env_model:
                    token_stream = _stream_direct_llm(
                        self.http_client,
                        env_provider,
                        env_key or "",
                        env_model,
                        system_prompt,
                        messages,
                        base_url=env_base,
                    )
                else:
                    token_stream = _stream_harness_chat_proxy(
                        self.http_client, self.harness_url, system_prompt, messages, session.tone_preset
                    )

                stream_iter = token_stream.__aiter__()
                first_delta = True
                while True:
                    timeout = TTFT_TIMEOUT_S if first_delta else HARNESS_TOOL_TIMEOUT_S
                    try:
                        delta = await asyncio.wait_for(stream_iter.__anext__(), timeout=timeout)
                    except StopAsyncIteration:
                        break
                    except asyncio.TimeoutError:
                        logger.warning(
                            "LLM_TIMEOUT session=%s tid=%s stage=%s first=%s timeout=%.1fs",
                            session.session_id,
                            turn_id,
                            stage,
                            first_delta,
                            timeout,
                        )
                        raise AdapterConfigError("llm_ttft_timeout", f"LLM stream timed out after {timeout:.0f}s.")
                    first_delta = False
                    if not session.is_turn_active(turn_id):
                        return
                    if ttfa_ms is None:
                        ttfa_ms = round((time.perf_counter() - turn_started_perf) * 1000.0, 1)
                    assistant_full_parts.append(delta)
                    await session.send_json(
                        {"type": "assistant_text_delta", "turn_id": turn_id, "text": delta, "is_final": False}
                    )
                    clauses, cards = clause_buf.feed(delta)
                    if clauses or cards:
                        await flush_clauses(clauses, cards)

            else:
                stage = "harness_tool"
                await session.set_state("tool_running", route="harness_action")
                filler = _pick_filler_phrase(intent.matched_signals)
                first_token_seen = False
                still_working_spoken = False
                turn_started = time.monotonic()

                await session.send_json(
                    {"type": "assistant_text_delta", "turn_id": turn_id, "text": filler + " ", "is_final": False}
                )
                await self._speak_clause(session, turn_id, filler, clause_index)
                clause_index += 1

                bridge_payload = {
                    "session_id": session.session_id,
                    "user_id": session.user_id,
                    "utterance": utterance,
                    "channel": "voice",
                    "voice_tone": session.tone_preset,
                    "memory_context": self.memory.build_bridge_memory_context(session.session_id),
                }
                if self.http_client is None:
                    raise AdapterConfigError("gateway_not_ready", "Gateway HTTP client is not initialized.")

                async with self.http_client.stream(
                    "POST",
                    f"{self.harness_url}/api/harness/stream",
                    json=bridge_payload,
                    timeout=httpx.Timeout(connect=5.0, read=HARNESS_TOOL_TIMEOUT_S, write=15.0, pool=5.0),
                ) as resp:
                    if resp.status_code != 200:
                        body = await resp.aread()
                        raise AdapterConfigError(
                            "harness_stream_error",
                            f"EvoHarness /api/harness/stream returned HTTP {resp.status_code}: {body[:200].decode(errors='replace')}",
                        )

                    sse_iter = _iter_sse_events(resp).__aiter__()
                    tool_deadline = time.monotonic() + HARNESS_TOOL_TIMEOUT_S
                    while True:
                        remaining = tool_deadline - time.monotonic()
                        if remaining <= 0:
                            logger.warning(
                                "HARNESS_TOOL_TIMEOUT session=%s tid=%s cap=%.1fs",
                                session.session_id,
                                turn_id,
                                HARNESS_TOOL_TIMEOUT_S,
                            )
                            raise AdapterConfigError(
                                "harness_tool_timeout",
                                f"Harness tool call exceeded {HARNESS_TOOL_TIMEOUT_S:.0f}s cap.",
                            )
                        wait_s = min(remaining, TTFT_TIMEOUT_S if not first_token_seen else remaining)
                        try:
                            event, data = await asyncio.wait_for(sse_iter.__anext__(), timeout=wait_s)
                        except StopAsyncIteration:
                            break
                        except asyncio.TimeoutError:
                            if not first_token_seen and not still_working_spoken and (tool_deadline - time.monotonic()) > 2.0:
                                still_working_spoken = True
                                await self._speak_clause(session, turn_id, "Still working on that tool call.", clause_index)
                                clause_index += 1
                                continue
                            logger.warning(
                                "HARNESS_TTFT_TIMEOUT session=%s tid=%s stage=%s elapsed=%.1fs",
                                session.session_id,
                                turn_id,
                                stage,
                                time.monotonic() - turn_started,
                            )
                            raise AdapterConfigError(
                                "harness_tool_timeout",
                                f"Harness stream timed out waiting for tool output.",
                            )
                        if not session.is_turn_active(turn_id):
                            return

                        if (
                            not first_token_seen
                            and not still_working_spoken
                            and (time.monotonic() - turn_started) >= HARNESS_ACTION_FILLER_DELAY_S
                        ):
                            still_working_spoken = True
                            await self._speak_clause(session, turn_id, "Still working on that.", clause_index)
                            clause_index += 1

                        if event == "tool_call_start":
                            t_name = str(data.get("tool_name") or "tool")
                            await session.set_state("tool_running", tool_name=t_name, summary=data.get("summary", ""))
                            await session.send_json(
                                {
                                    "type": "rich_card",
                                    "turn_id": turn_id,
                                    "card_type": "tool_status",
                                    "title": t_name,
                                    "payload": {"status": "running", "summary": data.get("summary", "")},
                                }
                            )
                        elif event == "tool_call_end":
                            t_name = str(data.get("tool_name") or "tool")
                            status = str(data.get("status") or "done")
                            if t_name not in tools_used:
                                tools_used.append(t_name)
                            await session.send_json(
                                {
                                    "type": "rich_card",
                                    "turn_id": turn_id,
                                    "card_type": "tool_status",
                                    "title": t_name,
                                    "payload": {"status": status, "summary": data.get("summary", "")},
                                }
                            )
                        elif event == "tool_approval_req":
                            approval_id = str(data.get("approval_id") or "")
                            session.pending_approval_id = approval_id
                            summary = str(data.get("summary") or f"Approve {data.get('tool_name', 'action')}?")
                            await session.send_json(
                                {
                                    "type": "tool_approval_req",
                                    "turn_id": turn_id,
                                    "approval_id": approval_id,
                                    "tool_name": data.get("tool_name", "action"),
                                    "summary": summary,
                                    "risk_level": data.get("risk_level", "high"),
                                }
                            )
                            await self._speak_clause(
                                session,
                                turn_id,
                                f"I need your approval before proceeding. {summary}",
                                clause_index,
                            )
                            clause_index += 1
                        elif event == "ui_action":
                            await session.send_json({"type": "ui_action", "turn_id": turn_id, **data})
                        elif event == "rich_card":
                            await session.send_json(
                                {
                                    "type": "rich_card",
                                    "turn_id": turn_id,
                                    "card_type": data.get("card_type", "tool_status"),
                                    "title": data.get("title", ""),
                                    "payload": data.get("payload", {}),
                                }
                            )
                        elif event == "token":
                            first_token_seen = True
                            if ttfa_ms is None:
                                ttfa_ms = round((time.perf_counter() - turn_started_perf) * 1000.0, 1)
                            delta = str(data.get("text") or "")
                            if delta:
                                assistant_full_parts.append(delta)
                                await session.send_json(
                                    {"type": "assistant_text_delta", "turn_id": turn_id, "text": delta, "is_final": False}
                                )
                                clauses, cards = clause_buf.feed(delta)
                                if clauses or cards:
                                    await flush_clauses(clauses, cards)
                        elif event == "error":
                            raise AdapterConfigError(
                                str(data.get("code") or "harness_error"),
                                str(data.get("message") or "EvoHarness action failed."),
                                recoverable=bool(data.get("recoverable", True)),
                            )
                        elif event == "done":
                            final_text = str(data.get("final_text") or "")
                            if final_text and not assistant_full_parts:
                                assistant_full_parts.append(final_text)
                                await session.send_json(
                                    {"type": "assistant_text_delta", "turn_id": turn_id, "text": final_text, "is_final": False}
                                )
                                clauses, cards = clause_buf.feed(final_text)
                                if clauses or cards:
                                    await flush_clauses(clauses, cards)
                            if isinstance(data.get("tools_used"), list):
                                for t in data["tools_used"]:
                                    ts = str(t)
                                    if ts and ts not in tools_used:
                                        tools_used.append(ts)
                            break

            if not session.is_turn_active(turn_id):
                return

            stage = "tts_flush"
            remaining_clauses = clause_buf.flush_remaining()
            remaining_cards = clause_buf.drain_cards()
            if remaining_clauses or remaining_cards:
                await flush_clauses(remaining_clauses, remaining_cards, final=True)

            full_reply = "".join(assistant_full_parts).strip()
            await session.send_json(
                {"type": "assistant_text_delta", "turn_id": turn_id, "text": "", "is_final": True, "full_text": full_reply}
            )
            if full_reply:
                self.memory.record_turn(
                    session.session_id,
                    "assistant",
                    full_reply,
                    route=intent.route,
                    tools_used=tools_used,
                )
            session.turns_completed += 1
            tiers = self.memory.get_tier_sizes(session.session_id)
            total_ms = round((time.perf_counter() - turn_started_perf) * 1000.0, 1)
            logger.info(
                "TURN_DIAG session=%s turn=%d tid=%d input_tokens=%d ttfa_ms=%s total_ms=%s ws_state=%s tier1=%d tier2_tok=%d tier3=%d clauses=%d spoken_chars=%d",
                session.session_id,
                session.turns_completed,
                turn_id,
                input_tokens,
                ttfa_ms,
                total_ms,
                ws_state,
                tiers["tier1_turns"],
                tiers["tier2_tokens"],
                tiers["tier3_items"],
                clause_index,
                spoken_chars,
            )

        except asyncio.CancelledError:
            logger.info("TURN_CANCEL session=%s tid=%s stage=%s", session.session_id, turn_id, stage)
            raise
        except asyncio.TimeoutError:
            logger.warning("TURN_TIMEOUT session=%s tid=%s stage=%s", session.session_id, turn_id, stage)
            if session.is_turn_active(turn_id):
                await session.emit_error("turn_timeout", f"Voice turn timed out during {stage}.", recoverable=True)
                await self._speak_recovery(session, turn_id)
        except AdapterConfigError as exc:
            logger.warning("TURN_CONFIG_ERR session=%s tid=%s stage=%s code=%s", session.session_id, turn_id, stage, exc.code)
            if session.is_turn_active(turn_id):
                await session.emit_error(exc.code, exc.message, recoverable=exc.recoverable)
                if "timeout" in exc.code:
                    await self._speak_recovery(session, turn_id)
        except Exception as exc:
            logger.exception("Unhandled error in voice turn %s (stage=%s)", turn_id, stage)
            if session.is_turn_active(turn_id):
                await session.emit_error("turn_error", f"Voice turn failed ({stage}): {exc}", recoverable=True)
                await self._speak_recovery(session, turn_id, "Sorry, something went wrong—go ahead, I'm listening.")
        finally:
            # Guarantee agent_state resets cleanly to listening for active session so no turn can ever deadlock
            if session.is_turn_active(turn_id):
                await session.set_state("listening")


def create_app(harness_url: str | None = None) -> FastAPI:
    runtime = GatewayRuntime(harness_url=harness_url or HARNESS_URL)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        await runtime.startup()
        try:
            yield
        finally:
            await runtime.shutdown()

    app = FastAPI(title="EvoHarness Voice Gateway", version="2.0.0", lifespan=lifespan)
    app.state.runtime = runtime

    app.add_middleware(
        CORSMiddleware,
        allow_origins=_ALLOWED_ORIGINS,
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health")
    async def health() -> dict[str, Any]:
        harness_ok, harness_cfg = await runtime.check_harness_health()
        hstate = _extract_harness_state(harness_cfg)
        env_provider, _, env_model, _ = detect_env_llm_provider()

        resolved_stt = resolve_stt_provider(hstate["stt_provider"], has_gemini_key=hstate["has_gemini_key"])
        active_stt = build_stt_adapter(
            runtime.http_client,
            requested_provider=hstate["stt_provider"],
            has_gemini_key=hstate["has_gemini_key_remote"],
            harness_url=runtime.harness_url,
            stt_base_url=hstate["stt_base_url"],
            stt_model=hstate["stt_model"],
            stt_language=hstate["stt_language"],
        )
        active_tts = build_tts_adapter(runtime.http_client, requested_provider=hstate["tts_provider"])

        llm_provider = (
            hstate["llm_provider"]
            if (harness_ok and hstate["has_llm_key"] and hstate["llm_provider"])
            else (env_provider or hstate["llm_provider"] or "unconfigured")
        )
        llm_model = (
            hstate["llm_model"]
            if (harness_ok and hstate["has_llm_key"])
            else (env_model or hstate["llm_model"] or "")
        )

        return {
            "status": "ok",
            "stt_provider": hstate["stt_provider"],
            "stt_resolved": resolved_stt,
            "stt_engine": active_stt.engine_name,
            "stt_requires_extra_key": resolved_stt not in ("gemini", "browser"),
            "has_gemini_key": hstate["has_gemini_key"],
            "tts_provider": hstate["tts_provider"],
            "tts_engine": active_tts.engine_name,
            "tts_voice": hstate["tts_voice"],
            "llm_provider": llm_provider,
            "llm_model": llm_model,
            "harness_reachable": harness_ok,
            "active_sessions": len(runtime.sessions),
            "missing_env_vars": runtime.missing_env_vars(harness_cfg),
            "voice_repo": runtime.voice_repo,
            "tone_presets": [p["id"] for p in list_tone_presets()],
        }

    @app.get("/tones")
    async def tones() -> dict[str, Any]:
        return {"presets": list_tone_presets(), "default": DEFAULT_TONE_ID}

    @app.websocket("/ws/voice/{session_id}")
    async def voice_ws(websocket: WebSocket, session_id: str) -> None:
        await websocket.accept()
        # Seamless reconnect with the same session_id: cancel stale socket tasks without clearing memory
        existing = runtime.sessions.get(session_id)
        reconnected = False
        if existing is not None:
            reconnected = True
            existing.closed = True
            if existing.heartbeat_task and not existing.heartbeat_task.done():
                existing.heartbeat_task.cancel()
            if existing.active_task and not existing.active_task.done():
                existing.active_task.cancel()

        session = VoiceSession(session_id=session_id, websocket=websocket, reconnected=reconnected)
        session.last_pong_ts = time.monotonic()
        session.pong_event.set()
        _, harness_cfg = await runtime.check_harness_health()
        hstate = _extract_harness_state(harness_cfg)
        session.stt_provider = hstate["stt_provider"]
        session.stt_language = hstate["stt_language"]
        session.stt_base_url = hstate["stt_base_url"]
        session.stt_model = hstate["stt_model"]
        session.tts_provider = hstate["tts_provider"]
        session.tts_voice = hstate["tts_voice"]
        runtime.sync_session_adapters(session, harness_cfg)
        runtime.sessions[session_id] = session
        logger.info(
            "WS_OPEN session=%s reconnected=%s stt=%s->%s tts=%s llm=%s/%s mem_turns=%d",
            session_id,
            reconnected,
            session.stt_provider,
            session.stt_resolved,
            session.tts_provider,
            session.llm_provider,
            session.llm_model,
            runtime.memory.get_session(session_id).total_turns,
        )
        await session.set_state("listening", reconnected=reconnected)

        async def _heartbeat_loop() -> None:
            try:
                while not session.closed:
                    await asyncio.sleep(WS_PING_INTERVAL_S)
                    if session.closed:
                        break
                    session.pong_event.clear()
                    await session.send_json({"type": "ping", "ts": time.time()})
                    try:
                        await asyncio.wait_for(session.pong_event.wait(), timeout=WS_PONG_TIMEOUT_S)
                    except asyncio.TimeoutError:
                        logger.warning(
                            "WS_HEARTBEAT_MISS session=%s timeout=%.1fs — closing for client auto-reconnect",
                            session_id,
                            WS_PONG_TIMEOUT_S,
                        )
                        session.closed = True
                        try:
                            await websocket.close(code=1011, reason="heartbeat_timeout")
                        except Exception:
                            pass
                        break
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.debug("Heartbeat loop ended (session=%s): %s", session_id, exc)

        session.heartbeat_task = asyncio.create_task(_heartbeat_loop())

        try:
            while True:
                msg = await websocket.receive()
                if msg.get("type") == "websocket.disconnect":
                    break

                # Binary 16kHz mono PCM16 frames from AudioWorklet (used in gemini / optional Whisper modes).
                raw_bytes = msg.get("bytes")
                if raw_bytes is not None:
                    if session.muted:
                        continue
                    stt = session.stt_adapter or runtime.stt
                    try:
                        # Non-blocking serialized dispatch for Gemini STT with strict 8s watchdog timeout.
                        if hasattr(stt, "pop_ready_wav") and hasattr(stt, "_transcribe_wav_bytes"):
                            wav_bytes = await stt.pop_ready_wav(raw_bytes, session_id)
                            if wav_bytes:
                                stats = dict(getattr(stt, "last_flush_stats", {}).get(session_id, {}))

                                async def _dispatch_gemini_stt(wav_data: bytes, stt_ref: BaseSTTAdapter, stt_stats: dict[str, Any]) -> None:
                                    if session.stt_lock.locked():
                                        logger.info("STT_SKIP_INFLIGHT session=%s wav=%dB", session_id, len(wav_data))
                                        return
                                    async with session.stt_lock:
                                        try:
                                            await session.send_json({"type": "stt_status", "status": "transcribing", "turn_id": session.turn_id})
                                            stt_text = (
                                                await asyncio.wait_for(
                                                    stt_ref._transcribe_wav_bytes(wav_data),
                                                    timeout=STT_FINALIZE_TIMEOUT_S,
                                                )
                                            ).strip()
                                            logger.info(
                                                "STT_FLUSH session=%s wav=%dB peak_rms=%s nf=%s text=%r",
                                                session_id,
                                                len(wav_data),
                                                stt_stats.get("peak_rms"),
                                                stt_stats.get("noise_floor"),
                                                stt_text[:80],
                                            )
                                            if session.closed or session.muted:
                                                return
                                            if not stt_text:
                                                await session.send_json({"type": "stt_status", "status": "empty", "turn_id": session.turn_id})
                                                return
                                            await session.send_json(
                                                {
                                                    "type": "transcript_delta",
                                                    "turn_id": session.turn_id,
                                                    "text": stt_text,
                                                    "is_final": True,
                                                    "eot_pause_s": estimate_eot_pause_s(stt_text),
                                                    "source": session.stt_resolved,
                                                }
                                            )
                                            if session.pending_approval_id:
                                                decision = detect_approval_response(stt_text)
                                                if decision is not None:
                                                    approval_id = session.pending_approval_id
                                                    session.pending_approval_id = None
                                                    await runtime.resolve_approval(approval_id, decision)
                                                    return
                                            await runtime.start_turn(session, stt_text)
                                        except asyncio.TimeoutError:
                                            logger.warning("STT_TIMEOUT session=%s timeout=%.1fs", session_id, STT_FINALIZE_TIMEOUT_S)
                                            await session.emit_error(
                                                "stt_timeout",
                                                f"Speech transcription timed out after {STT_FINALIZE_TIMEOUT_S:.0f}s.",
                                                recoverable=True,
                                            )
                                            await runtime._speak_recovery(session, session.turn_id)
                                            await session.set_state("listening")
                                        except AdapterConfigError as exc:
                                            await session.emit_error(exc.code, exc.message, recoverable=exc.recoverable)
                                        except Exception as exc:
                                            logger.warning("Async STT dispatch failed: %s", exc)
                                            await session.emit_error("stt_upstream_error", f"STT failed: {exc}", recoverable=True)

                                asyncio.create_task(_dispatch_gemini_stt(wav_bytes, stt, stats))
                            continue

                        try:
                            text, is_final = await asyncio.wait_for(
                                stt.transcribe_chunk(raw_bytes, session_id),
                                timeout=STT_FINALIZE_TIMEOUT_S,
                            )
                        except asyncio.TimeoutError:
                            logger.warning("STT_CHUNK_TIMEOUT session=%s timeout=%.1fs", session_id, STT_FINALIZE_TIMEOUT_S)
                            await session.emit_error("stt_timeout", f"STT timed out after {STT_FINALIZE_TIMEOUT_S:.0f}s.", recoverable=True)
                            await session.set_state("listening")
                            continue
                        if text:
                            await session.send_json(
                                {
                                    "type": "transcript_delta",
                                    "turn_id": session.turn_id,
                                    "text": text,
                                    "is_final": is_final,
                                    "eot_pause_s": estimate_eot_pause_s(text),
                                    "source": session.stt_resolved,
                                }
                            )
                            if is_final:
                                if session.pending_approval_id:
                                    decision = detect_approval_response(text)
                                    if decision is not None:
                                        approval_id = session.pending_approval_id
                                        session.pending_approval_id = None
                                        await runtime.resolve_approval(approval_id, decision)
                                        continue
                                await runtime.start_turn(session, text)
                    except AdapterConfigError as exc:
                        await session.emit_error(exc.code, exc.message, recoverable=exc.recoverable)
                    continue

                raw_text = msg.get("text")
                if raw_text is None:
                    continue

                try:
                    event = json.loads(raw_text)
                except ValueError:
                    await session.emit_error("invalid_json", "WebSocket message must be valid JSON.")
                    continue

                msg_type = str(event.get("type") or "")

                if msg_type == "pong":
                    session.last_pong_ts = time.monotonic()
                    session.pong_event.set()
                    continue

                if msg_type == "ping":
                    await session.send_json({"type": "pong", "ts": event.get("ts") or time.time()})
                    continue

                if msg_type == "config_update":
                    requested_tone = event.get("tone_preset") or event.get("voice_tone") or event.get("tone")
                    if requested_tone is not None:
                        if is_valid_tone(str(requested_tone)):
                            session.tone_preset = str(requested_tone)
                        else:
                            await session.emit_error(
                                "invalid_tone",
                                f"Unknown tone preset '{requested_tone}'. Using '{session.tone_preset}'.",
                            )
                    if "speech_rate" in event:
                        try:
                            session.speech_rate = max(0.5, min(2.0, float(event["speech_rate"])))
                        except (TypeError, ValueError):
                            pass
                    requested_mode = event.get("harness_mode")
                    if requested_mode in ("auto", "fast_only", "harness_always"):
                        session.harness_mode = requested_mode
                    if "muted" in event:
                        session.muted = bool(event["muted"])
                    if event.get("user_id"):
                        session.user_id = str(event["user_id"])

                    old_stt = session.stt_adapter
                    if "stt_provider" in event:
                        req_stt = str(event["stt_provider"] or "auto").strip().lower()
                        if req_stt in VALID_STT_PROVIDERS:
                            session.stt_provider = req_stt
                    if "stt_language" in event and event["stt_language"]:
                        session.stt_language = str(event["stt_language"]).strip()
                    if "stt_base_url" in event:
                        session.stt_base_url = str(event["stt_base_url"] or "").strip()
                    if "stt_model" in event:
                        session.stt_model = str(event["stt_model"] or "").strip()
                    if "tts_provider" in event:
                        req_tts = str(event["tts_provider"] or "edge_tts").strip().lower()
                        if req_tts in VALID_TTS_PROVIDERS:
                            session.tts_provider = "edge_tts" if req_tts == "auto" else req_tts
                    if "tts_voice" in event or "ttsVoice" in event:
                        raw_voice = event.get("tts_voice") if "tts_voice" in event else event.get("ttsVoice")
                        session.tts_voice = str(raw_voice or "").strip()

                    _, latest_cfg = await runtime.check_harness_health()
                    runtime.sync_session_adapters(session, latest_cfg)
                    if old_stt and (old_stt is not session.stt_adapter or "stt_provider" in event):
                        asyncio.create_task(old_stt.reset_stream(session_id))
                    await session.send_json(session.config_ack_payload())

                elif msg_type == "client_transcript":
                    # Zero-key Browser SpeechRecognition / webkitSpeechRecognition passthrough
                    if session.muted:
                        continue
                    text = str(event.get("text") or "").strip()
                    is_final = bool(event.get("is_final", False))
                    if not text:
                        continue
                    await session.send_json(
                        {
                            "type": "transcript_delta",
                            "turn_id": session.turn_id,
                            "text": text,
                            "is_final": is_final,
                            "eot_pause_s": estimate_eot_pause_s(text),
                            "source": "browser",
                        }
                    )
                    if is_final:
                        if session.pending_approval_id:
                            decision = detect_approval_response(text)
                            if decision is not None:
                                approval_id = session.pending_approval_id
                                session.pending_approval_id = None
                                await runtime.resolve_approval(approval_id, decision)
                                continue
                        await runtime.start_turn(session, text)

                elif msg_type == "barge_in":
                    await runtime.handle_barge_in(session)

                elif msg_type == "restart_session":
                    session.next_turn_id()
                    if session.active_task and not session.active_task.done():
                        session.active_task.cancel()
                    session.pending_approval_id = None
                    await runtime.memory.flush_session(session_id, clear=True)
                    if session.stt_adapter:
                        await session.stt_adapter.reset_stream(session_id)
                    await session.send_json(session.config_ack_payload(restarted=True))
                    await session.set_state("idle")
                    await session.set_state("listening")

                elif msg_type == "tool_approval_res":
                    approval_id = str(event.get("approval_id") or session.pending_approval_id or "")
                    approved = bool(event.get("approved", False))
                    if session.pending_approval_id == approval_id:
                        session.pending_approval_id = None
                    ok = await runtime.resolve_approval(approval_id, approved)
                    if not ok:
                        await session.emit_error(
                            "approval_error",
                            f"Could not forward approval decision for '{approval_id}'.",
                            recoverable=True,
                        )

                elif msg_type == "text_input":
                    text = str(event.get("text") or "").strip()
                    if not text:
                        continue
                    await session.send_json(
                        {
                            "type": "transcript_delta",
                            "turn_id": session.turn_id,
                            "text": text,
                            "is_final": True,
                            "eot_pause_s": estimate_eot_pause_s(text),
                        }
                    )
                    if session.pending_approval_id:
                        decision = detect_approval_response(text)
                        if decision is not None:
                            approval_id = session.pending_approval_id
                            session.pending_approval_id = None
                            await runtime.resolve_approval(approval_id, decision)
                            continue
                    await runtime.start_turn(session, text)

                else:
                    await session.emit_error("unknown_event", f"Unsupported event type: '{msg_type}'.")

        except WebSocketDisconnect:
            pass
        finally:
            session.closed = True
            if session.heartbeat_task and not session.heartbeat_task.done():
                session.heartbeat_task.cancel()
            if session.active_task and not session.active_task.done():
                session.active_task.cancel()
            # Only remove from runtime.sessions if this is still the current socket for session_id
            if runtime.sessions.get(session_id) is session:
                runtime.sessions.pop(session_id, None)
            try:
                if session.stt_adapter:
                    await session.stt_adapter.reset_stream(session_id)
            except Exception:
                pass
            try:
                await runtime.memory.flush_session(session_id, clear=False)
            except Exception:
                pass

    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.getenv("VOICE_GATEWAY_PORT", "8001"))
    host = os.getenv("VOICE_GATEWAY_HOST", "0.0.0.0")
    uvicorn.run("voice_gateway:app", host=host, port=port, reload=False)
