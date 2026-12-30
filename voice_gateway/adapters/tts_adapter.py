"""Independent async streaming TTS adapters with zero-key edge-tts as the universal default."""

from __future__ import annotations

import logging
import os
from typing import AsyncIterator

import edge_tts
import httpx

from adapters.base import AdapterConfigError, BaseTTSAdapter
from tone_presets import TonePreset

logger = logging.getLogger("voice_gateway.tts")

VALID_TTS_PROVIDERS = frozenset({"auto", "edge_tts", "openai", "elevenlabs", "cartesia", "deepgram"})


class EdgeTTSAdapter:
    """Zero-key real neural streaming TTS via Microsoft Edge Read-Aloud service."""

    engine_name = "edge_tts"
    codec = "mp3"
    mime = "audio/mpeg"
    sample_rate = 24000
    supports_voice_override = True

    def is_configured(self) -> bool:
        return True

    def missing_env_vars(self) -> list[str]:
        return []

    async def synthesize_stream(
        self,
        clause: str,
        tone_preset: TonePreset,
        voice_override: str = "",
    ) -> AsyncIterator[bytes]:
        text = (clause or "").strip()
        if not text:
            return
        requested = (voice_override or "").strip()
        primary_voice = requested or tone_preset.edge_voice
        yielded_any = False
        try:
            communicate = edge_tts.Communicate(
                text=text,
                voice=primary_voice,
                rate=tone_preset.edge_rate,
                pitch=tone_preset.edge_pitch,
            )
            async for chunk in communicate.stream():
                if chunk.get("type") == "audio":
                    data = chunk.get("data")
                    if data:
                        yielded_any = True
                        yield bytes(data)
            if yielded_any or not requested or requested == tone_preset.edge_voice:
                return
            logger.warning(
                "Edge TTS voice_override '%s' returned no audio; falling back to '%s'",
                requested,
                tone_preset.edge_voice,
            )
        except Exception as exc:
            if yielded_any or not requested or requested == tone_preset.edge_voice:
                raise
            logger.warning(
                "Edge TTS voice_override '%s' failed (%s); falling back to '%s'",
                requested,
                exc,
                tone_preset.edge_voice,
            )

        fallback_comm = edge_tts.Communicate(
            text=text,
            voice=tone_preset.edge_voice,
            rate=tone_preset.edge_rate,
            pitch=tone_preset.edge_pitch,
        )
        async for chunk in fallback_comm.stream():
            if chunk.get("type") == "audio":
                data = chunk.get("data")
                if data:
                    yield bytes(data)


class OpenAITTSAdapter:
    """Optional streaming MP3 TTS via OpenAI Audio Speech API."""

    engine_name = "openai_tts"
    codec = "mp3"
    mime = "audio/mpeg"
    sample_rate = 24000

    def __init__(self, api_key: str, http_client: httpx.AsyncClient | None = None, model: str = "tts-1") -> None:
        self._api_key = api_key
        self._http_client = http_client
        self.model = model

    def set_http_client(self, client: httpx.AsyncClient | None) -> None:
        self._http_client = client

    def is_configured(self) -> bool:
        return bool(self._api_key)

    def missing_env_vars(self) -> list[str]:
        return [] if self._api_key else ["OPENAI_API_KEY"]

    async def synthesize_stream(self, clause: str, tone_preset: TonePreset) -> AsyncIterator[bytes]:
        text = (clause or "").strip()
        if not text:
            return
        if not self._api_key:
            raise AdapterConfigError("tts_missing_key", "Missing OPENAI_API_KEY for OpenAI TTS.")

        headers = {"Authorization": f"Bearer {self._api_key}"}
        payload = {
            "model": self.model,
            "voice": tone_preset.openai_voice,
            "input": text,
            "response_format": "mp3",
            "speed": tone_preset.openai_speed,
        }
        client = self._http_client or httpx.AsyncClient(timeout=30.0)
        owns_client = self._http_client is None
        try:
            async with client.stream(
                "POST",
                "https://api.openai.com/v1/audio/speech",
                headers=headers,
                json=payload,
                timeout=30.0,
            ) as resp:
                if resp.status_code != 200:
                    body = await resp.aread()
                    raise AdapterConfigError(
                        "tts_upstream_error",
                        f"OpenAI TTS returned HTTP {resp.status_code}: {body[:160].decode(errors='replace')}",
                    )
                async for chunk in resp.aiter_bytes(chunk_size=4096):
                    if chunk:
                        yield chunk
        finally:
            if owns_client:
                await client.aclose()


class ElevenLabsTTSAdapter:
    """Optional streaming MP3 TTS via ElevenLabs low-latency turbo endpoint."""

    engine_name = "elevenlabs_tts"
    codec = "mp3"
    mime = "audio/mpeg"
    sample_rate = 24000

    def __init__(
        self,
        api_key: str,
        http_client: httpx.AsyncClient | None = None,
        model_id: str = "eleven_turbo_v2_5",
    ) -> None:
        self._api_key = api_key
        self._http_client = http_client
        self.model_id = model_id

    def set_http_client(self, client: httpx.AsyncClient | None) -> None:
        self._http_client = client

    def is_configured(self) -> bool:
        return bool(self._api_key)

    def missing_env_vars(self) -> list[str]:
        return [] if self._api_key else ["ELEVENLABS_API_KEY"]

    async def synthesize_stream(self, clause: str, tone_preset: TonePreset) -> AsyncIterator[bytes]:
        text = (clause or "").strip()
        if not text:
            return
        if not self._api_key:
            raise AdapterConfigError("tts_missing_key", "Missing ELEVENLABS_API_KEY for ElevenLabs TTS.")

        url = (
            f"https://api.elevenlabs.io/v1/text-to-speech/{tone_preset.elevenlabs_voice_id}/stream"
            "?optimize_streaming_latency=3&output_format=mp3_44100_128"
        )
        headers = {"xi-api-key": self._api_key, "Accept": "audio/mpeg"}
        payload = {
            "text": text,
            "model_id": self.model_id,
            "voice_settings": {
                "stability": tone_preset.elevenlabs_stability,
                "similarity_boost": 0.78,
                "style": tone_preset.elevenlabs_style,
                "use_speaker_boost": True,
            },
        }
        client = self._http_client or httpx.AsyncClient(timeout=30.0)
        owns_client = self._http_client is None
        try:
            async with client.stream("POST", url, headers=headers, json=payload, timeout=30.0) as resp:
                if resp.status_code != 200:
                    body = await resp.aread()
                    raise AdapterConfigError(
                        "tts_upstream_error",
                        f"ElevenLabs TTS returned HTTP {resp.status_code}: {body[:160].decode(errors='replace')}",
                    )
                async for chunk in resp.aiter_bytes(chunk_size=4096):
                    if chunk:
                        yield chunk
        finally:
            if owns_client:
                await client.aclose()


class CartesiaTTSAdapter:
    """Optional low-latency streaming PCM16 TTS via Cartesia Sonic."""

    engine_name = "cartesia_tts"
    codec = "pcm_s16le"
    mime = "audio/pcm"
    sample_rate = 24000

    def __init__(self, api_key: str, http_client: httpx.AsyncClient | None = None) -> None:
        self._api_key = api_key
        self._http_client = http_client

    def set_http_client(self, client: httpx.AsyncClient | None) -> None:
        self._http_client = client

    def is_configured(self) -> bool:
        return bool(self._api_key)

    def missing_env_vars(self) -> list[str]:
        return [] if self._api_key else ["CARTESIA_API_KEY"]

    async def synthesize_stream(self, clause: str, tone_preset: TonePreset) -> AsyncIterator[bytes]:
        text = (clause or "").strip()
        if not text:
            return
        if not self._api_key:
            raise AdapterConfigError("tts_missing_key", "Missing CARTESIA_API_KEY for Cartesia TTS.")

        headers = {
            "X-API-Key": self._api_key,
            "Cartesia-Version": "2024-06-10",
            "Content-Type": "application/json",
        }
        payload = {
            "model_id": "sonic-english",
            "transcript": text,
            "voice": {"mode": "id", "id": tone_preset.cartesia_voice_id},
            "output_format": {
                "container": "raw",
                "encoding": "pcm_s16le",
                "sample_rate": self.sample_rate,
            },
        }
        client = self._http_client or httpx.AsyncClient(timeout=30.0)
        owns_client = self._http_client is None
        try:
            async with client.stream(
                "POST",
                "https://api.cartesia.ai/tts/bytes",
                headers=headers,
                json=payload,
                timeout=30.0,
            ) as resp:
                if resp.status_code != 200:
                    body = await resp.aread()
                    raise AdapterConfigError(
                        "tts_upstream_error",
                        f"Cartesia TTS returned HTTP {resp.status_code}: {body[:160].decode(errors='replace')}",
                    )
                remainder = b""
                async for chunk in resp.aiter_bytes(chunk_size=4096):
                    if not chunk:
                        continue
                    data = remainder + chunk
                    if len(data) % 2:
                        remainder = data[-1:]
                        data = data[:-1]
                    else:
                        remainder = b""
                    if data:
                        yield data
        finally:
            if owns_client:
                await client.aclose()


class DeepgramTTSAdapter:
    """Optional streaming Aura PCM16 TTS via Deepgram Speak API."""

    engine_name = "deepgram_tts"
    codec = "pcm_s16le"
    mime = "audio/pcm"
    sample_rate = 24000

    def __init__(self, api_key: str, http_client: httpx.AsyncClient | None = None) -> None:
        self._api_key = api_key
        self._http_client = http_client

    def set_http_client(self, client: httpx.AsyncClient | None) -> None:
        self._http_client = client

    def is_configured(self) -> bool:
        return bool(self._api_key)

    def missing_env_vars(self) -> list[str]:
        return [] if self._api_key else ["DEEPGRAM_API_KEY"]

    async def synthesize_stream(self, clause: str, tone_preset: TonePreset) -> AsyncIterator[bytes]:
        text = (clause or "").strip()
        if not text:
            return
        if not self._api_key:
            raise AdapterConfigError("tts_missing_key", "Missing DEEPGRAM_API_KEY for Deepgram TTS.")

        url = (
            f"https://api.deepgram.com/v1/speak"
            f"?model={tone_preset.deepgram_voice}&encoding=linear16&sample_rate={self.sample_rate}"
        )
        headers = {"Authorization": f"Token {self._api_key}", "Content-Type": "application/json"}
        client = self._http_client or httpx.AsyncClient(timeout=30.0)
        owns_client = self._http_client is None
        try:
            async with client.stream("POST", url, headers=headers, json={"text": text}, timeout=30.0) as resp:
                if resp.status_code != 200:
                    body = await resp.aread()
                    raise AdapterConfigError(
                        "tts_upstream_error",
                        f"Deepgram TTS returned HTTP {resp.status_code}: {body[:160].decode(errors='replace')}",
                    )
                remainder = b""
                async for chunk in resp.aiter_bytes(chunk_size=4096):
                    if not chunk:
                        continue
                    data = remainder + chunk
                    if len(data) % 2:
                        remainder = data[-1:]
                        data = data[:-1]
                    else:
                        remainder = b""
                    if data:
                        yield data
        finally:
            if owns_client:
                await client.aclose()


def build_tts_adapter(
    http_client: httpx.AsyncClient | None = None,
    *,
    requested_provider: str | None = None,
) -> BaseTTSAdapter:
    """Resolve TTS adapter cleanly. Always defaults to zero-key edge_tts."""
    engine = (requested_provider or os.getenv("TTS_PROVIDER") or os.getenv("TTS_ENGINE") or "edge_tts").strip().lower()
    if engine in ("auto", "edge_tts", "edge", ""):
        return EdgeTTSAdapter()

    cartesia_key = os.getenv("CARTESIA_API_KEY", "").strip()
    eleven_key = os.getenv("ELEVENLABS_API_KEY", "").strip()
    openai_key = os.getenv("OPENAI_API_KEY", "").strip()
    deepgram_key = os.getenv("DEEPGRAM_API_KEY", "").strip()

    if engine == "cartesia" and cartesia_key:
        return CartesiaTTSAdapter(cartesia_key, http_client)
    if engine == "elevenlabs" and eleven_key:
        return ElevenLabsTTSAdapter(eleven_key, http_client)
    if engine == "openai" and openai_key:
        return OpenAITTSAdapter(openai_key, http_client)
    if engine == "deepgram" and deepgram_key:
        return DeepgramTTSAdapter(deepgram_key, http_client)

    # Graceful zero-key fallback if an optional paid TTS provider was requested without a key.
    return EdgeTTSAdapter()
