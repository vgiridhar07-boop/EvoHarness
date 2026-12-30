"""STT adapter package: Gemini BYOK, Browser zero-key passthrough, and optional Whisper/Deepgram."""

from adapters.base import AdapterConfigError, BaseSTTAdapter, BaseTTSAdapter
from adapters.stt_adapter import (
    BrowserSTTAdapter,
    DeepgramWSSTTAdapter,
    GeminiSTTAdapter,
    UnconfiguredSTTAdapter,
    WhisperHTTPSTTAdapter,
    build_stt_adapter,
    detect_voice_repo,
    resolve_stt_provider,
)
from adapters.tts_adapter import (
    CartesiaTTSAdapter,
    DeepgramTTSAdapter,
    EdgeTTSAdapter,
    ElevenLabsTTSAdapter,
    OpenAITTSAdapter,
    build_tts_adapter,
)

__all__ = [
    "AdapterConfigError",
    "BaseSTTAdapter",
    "BaseTTSAdapter",
    "BrowserSTTAdapter",
    "CartesiaTTSAdapter",
    "DeepgramTTSAdapter",
    "DeepgramWSSTTAdapter",
    "EdgeTTSAdapter",
    "ElevenLabsTTSAdapter",
    "GeminiSTTAdapter",
    "OpenAITTSAdapter",
    "UnconfiguredSTTAdapter",
    "WhisperHTTPSTTAdapter",
    "build_stt_adapter",
    "build_tts_adapter",
    "detect_voice_repo",
    "resolve_stt_provider",
]
