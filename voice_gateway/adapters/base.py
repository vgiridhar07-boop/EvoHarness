"""Base protocols and shared error types for EvoHarness Voice Gateway STT/TTS adapters."""

from __future__ import annotations

from typing import AsyncIterator, Protocol, runtime_checkable

from tone_presets import TonePreset


class AdapterConfigError(RuntimeError):
    """Raised when a required STT/TTS/LLM provider key or dependency is missing."""

    def __init__(self, code: str, message: str, *, recoverable: bool = True) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.recoverable = recoverable


@runtime_checkable
class BaseSTTAdapter(Protocol):
    engine_name: str

    def is_configured(self) -> bool: ...

    def missing_env_vars(self) -> list[str]: ...

    async def transcribe_chunk(self, pcm_bytes: bytes, session_id: str) -> tuple[str, bool]:
        """Process a 16 kHz mono PCM16 chunk and return (transcript_text, is_final)."""
        ...

    async def reset_stream(self, session_id: str) -> None:
        """Abort and clear any buffered audio/stream state for session_id."""
        ...


@runtime_checkable
class BaseTTSAdapter(Protocol):
    engine_name: str
    codec: str
    mime: str
    sample_rate: int

    def is_configured(self) -> bool: ...

    def missing_env_vars(self) -> list[str]: ...

    def synthesize_stream(self, clause: str, tone_preset: TonePreset) -> AsyncIterator[bytes]:
        """Stream synthesized audio bytes for one clause using the given tone preset."""
        ...
