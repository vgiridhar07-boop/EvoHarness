"""Voice tone presets coupling TTS prosody parameters with LLM style directives."""

from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class TonePreset:
    id: str
    label: str
    description: str
    # Edge TTS (zero-key neural streaming)
    edge_voice: str
    edge_rate: str
    edge_pitch: str
    # OpenAI TTS
    openai_voice: str
    openai_speed: float
    # ElevenLabs TTS
    elevenlabs_voice_id: str
    elevenlabs_stability: float
    elevenlabs_style: float
    # Cartesia TTS
    cartesia_voice_id: str
    # Deepgram Aura TTS
    deepgram_voice: str
    # LLM prosody directive injected into system prompt
    llm_prosody_directive: str

    def to_public_dict(self) -> dict[str, object]:
        data = asdict(self)
        data["tts"] = {
            "edge_voice": self.edge_voice,
            "edge_rate": self.edge_rate,
            "edge_pitch": self.edge_pitch,
            "openai_voice": self.openai_voice,
            "openai_speed": self.openai_speed,
            "deepgram_voice": self.deepgram_voice,
        }
        return data


DEFAULT_TONE_ID = "calm_studio"

TONE_PRESETS: dict[str, TonePreset] = {
    "calm_studio": TonePreset(
        id="calm_studio",
        label="Calm Studio",
        description="Warm, composed, studio-broadcast pacing for everyday conversation.",
        edge_voice="en-US-AriaNeural",
        edge_rate="+0%",
        edge_pitch="+0Hz",
        openai_voice="nova",
        openai_speed=0.96,
        elevenlabs_voice_id="EXAVITQu4vr4xnSDxMaL",
        elevenlabs_stability=0.68,
        elevenlabs_style=0.18,
        cartesia_voice_id="a0e99841-438c-4a64-b679-ae501e7d6091",
        deepgram_voice="aura-asteria-en",
        llm_prosody_directive=(
            "Tone: Calm Studio. Speak warmly, smoothly, and at a relaxed studio pace. "
            "Use grounded, steady phrasing with gentle transitions and zero hype or exclamation spam."
        ),
    ),
    "crisp_assistant": TonePreset(
        id="crisp_assistant",
        label="Crisp Assistant",
        description="Direct, tight, efficient phrasing built for rapid execution.",
        edge_voice="en-US-AndrewMultilingualNeural",
        edge_rate="+4%",
        edge_pitch="+0Hz",
        openai_voice="alloy",
        openai_speed=1.08,
        elevenlabs_voice_id="ErXwobaYiN019PkySvjV",
        elevenlabs_stability=0.72,
        elevenlabs_style=0.10,
        cartesia_voice_id="79a125e8-cd45-4c13-8a67-188112f4dd22",
        deepgram_voice="aura-orion-en",
        llm_prosody_directive=(
            "Tone: Crisp Assistant. Lead directly with the answer in short, punchy sentences. "
            "Trim filler words, keep cadence brisk, and stay laser-focused on action."
        ),
    ),
    "energetic_partner": TonePreset(
        id="energetic_partner",
        label="Energetic Partner",
        description="Upbeat, collaborative brainstorm energy with lively rhythm.",
        edge_voice="en-US-EmmaMultilingualNeural",
        edge_rate="+6%",
        edge_pitch="+2Hz",
        openai_voice="shimmer",
        openai_speed=1.10,
        elevenlabs_voice_id="21m00Tcm4TlvDq8ikWAM",
        elevenlabs_stability=0.45,
        elevenlabs_style=0.45,
        cartesia_voice_id="f9836c6e-a0bd-460e-9d3c-f7299fa60f94",
        deepgram_voice="aura-luna-en",
        llm_prosody_directive=(
            "Tone: Energetic Partner. Bring collaborative momentum and bright conversational energy. "
            "Bounce ideas back crisply, vary sentence rhythm, and sound genuinely engaged."
        ),
    ),
    "deep_analytical": TonePreset(
        id="deep_analytical",
        label="Deep Analytical",
        description="Measured, deliberate reasoning tone for complex tradeoffs and systems.",
        edge_voice="en-US-BrianMultilingualNeural",
        edge_rate="-2%",
        edge_pitch="-2Hz",
        openai_voice="onyx",
        openai_speed=0.92,
        elevenlabs_voice_id="pNInz6obpgDQGcFmaJgB",
        elevenlabs_stability=0.80,
        elevenlabs_style=0.08,
        cartesia_voice_id="2ee87190-8f84-4925-97da-e52547294b9b",
        deepgram_voice="aura-arcas-en",
        llm_prosody_directive=(
            "Tone: Deep Analytical. Think aloud with calm precision and measured cadence. "
            "Lay out key tradeoffs cleanly in two or three structured sentences per beat before pausing."
        ),
    ),
}


def get_tone_preset(preset_id: str | None) -> TonePreset:
    if preset_id and preset_id in TONE_PRESETS:
        return TONE_PRESETS[preset_id]
    return TONE_PRESETS[DEFAULT_TONE_ID]


def is_valid_tone(preset_id: str | None) -> bool:
    return bool(preset_id and preset_id in TONE_PRESETS)


def list_tone_presets() -> list[dict[str, object]]:
    return [preset.to_public_dict() for preset in TONE_PRESETS.values()]
