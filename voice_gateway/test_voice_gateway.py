"""Comprehensive pytest suite for EvoHarness Provider-Agnostic FastAPI Voice Gateway."""

from __future__ import annotations

import asyncio
import json
import struct
import time
from typing import AsyncIterator

import httpx
import pytest
from fastapi.testclient import TestClient

from adapters.stt_adapter import (
    BrowserSTTAdapter,
    GeminiSTTAdapter,
    resolve_stt_provider,
)
from adapters.tts_adapter import EdgeTTSAdapter
from clause_buffer import ClauseBuffer
from intent_router import (
    classify_intent,
    detect_approval_response,
    estimate_eot_pause_s,
)
from memory_pipeline import (
    MAX_TOTAL_TOKENS,
    TIER1_MAX_TOKENS,
    TIER2_MAX_TOKENS,
    TIER3_MAX_TOKENS,
    MemoryPipeline,
    estimate_tokens,
)
from tone_presets import TONE_PRESETS, get_tone_preset, list_tone_presets
import voice_gateway as vg
from voice_gateway import create_app, pack_audio_frame, unpack_audio_frame


# ---------------------------------------------------------------------------
# ClauseBuffer & Spoken-First Sanitizer
# ---------------------------------------------------------------------------


def test_clause_buffer_punctuation_and_comma_threshold() -> None:
    cb = ClauseBuffer()
    assert cb.push("One, two, three, four") == []
    assert cb.push(" five, six") == []
    out = cb.push(" done.")
    assert out == ["One, two, three, four five, six done."]

    long_comma = "This is a much longer opening clause with plenty of words,"
    out = cb.push(long_comma)
    assert len(out) == 1
    assert out[0].endswith(",")

    assert cb.push("final trailing words") == []
    assert cb.flush_remaining() == ["final trailing words"]


def test_clause_buffer_preserves_decimals_abbreviations_times() -> None:
    cb = ClauseBuffer()
    clauses = cb.push("Dr. Smith checked version 3.14 at 10:30 sharp.")
    assert clauses == ["Dr. Smith checked version 3.14 at 10:30 sharp."]


def test_clause_buffer_extracts_code_table_and_urls() -> None:
    cb = ClauseBuffer()
    text = (
        "Here is **important** info from [OpenAI Docs](https://platform.openai.com/docs).\n"
        "```python\n"
        "def add(a, b):\n"
        "    return a + b\n"
        "```\n"
        "| Name | Score |\n"
        "| --- | --- |\n"
        "| Alpha | 95 |\n"
        "Also visit https://github.com/example/repo for source"
    )
    clauses: list[str] = []
    cards: list[dict[str, object]] = []
    for i in range(0, len(text), 7):
        c, rc = cb.feed(text[i : i + 7])
        clauses.extend(c)
        cards.extend(rc)
    clauses.extend(cb.flush_remaining())
    cards.extend(cb.drain_cards())

    spoken_all = " ".join(clauses)
    assert "def add" not in spoken_all
    assert "```" not in spoken_all
    assert "**" not in spoken_all
    assert "https://" not in spoken_all
    assert "github.com" in spoken_all
    assert "OpenAI Docs" in spoken_all
    assert "snippet on screen" in spoken_all
    assert "table on screen" in spoken_all

    card_types = [c["card_type"] for c in cards]
    assert "code" in card_types
    assert "table" in card_types
    assert "link" in card_types

    code_card = next(c for c in cards if c["card_type"] == "code")
    assert code_card["payload"]["language"] == "python"
    assert "return a + b" in code_card["payload"]["code"]

    table_card = next(c for c in cards if c["card_type"] == "table")
    assert table_card["payload"]["headers"] == ["Name", "Score"]
    assert table_card["payload"]["rows"] == [["Alpha", "95"]]


# ---------------------------------------------------------------------------
# Tone Presets
# ---------------------------------------------------------------------------


def test_tone_presets_exact_four_and_complete() -> None:
    expected = {"calm_studio", "crisp_assistant", "energetic_partner", "deep_analytical"}
    assert set(TONE_PRESETS.keys()) == expected
    assert len(list_tone_presets()) == 4
    for preset_id in expected:
        p = get_tone_preset(preset_id)
        assert p.edge_voice
        assert p.edge_rate
        assert p.edge_pitch
        assert p.openai_voice
        assert p.deepgram_voice
        assert p.llm_prosody_directive
    assert get_tone_preset("nonexistent").id == "calm_studio"


# ---------------------------------------------------------------------------
# Intent Router, Verbal Approvals & Semantic EOT
# ---------------------------------------------------------------------------


def test_intent_router_fast_chat_vs_harness_action() -> None:
    for msg in ("Hi", "Hello", "Hold on", "Thanks", "Let's brainstorm"):
        res = classify_intent(msg)
        assert res.route == "fast_chat", f"Expected fast_chat for {msg!r}"
        assert res.latency_ms < 100.0

    for msg in (
        "Check my Obsidian notes for launch dates",
        "Research the latest WebRTC updates",
        "Open the browser and take a screenshot",
        "Run the pytest suite",
        "Install the github MCP plugin",
        "Send an email to Alex",
    ):
        res = classify_intent(msg)
        assert res.route == "harness_action", f"Expected harness_action for {msg!r}"
        assert res.latency_ms < 100.0

    assert classify_intent("Check my Obsidian notes", harness_mode="fast_only").route == "fast_chat"
    assert classify_intent("Hi", harness_mode="harness_always").route == "harness_action"
    assert classify_intent("Delete the old config file").needs_approval is True


def test_verbal_approval_and_eot_pause() -> None:
    assert detect_approval_response("yes") is True
    assert detect_approval_response("Go ahead!") is True
    assert detect_approval_response("confirm") is True
    assert detect_approval_response("no") is False
    assert detect_approval_response("cancel") is False
    assert detect_approval_response("stop") is False
    assert detect_approval_response("maybe later") is None

    assert estimate_eot_pause_s("I was thinking we should migrate and") == 1.1
    assert estimate_eot_pause_s("Let's check the metrics,") == 1.1
    assert estimate_eot_pause_s("What is the status of the deploy?") == 0.55
    assert estimate_eot_pause_s("Check my Obsidian notes now.") == 0.55


# ---------------------------------------------------------------------------
# 3-Tier Memory Pipeline
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_memory_pipeline_26_turns_tier2_and_token_budget() -> None:
    pipeline = MemoryPipeline(harness_url="http://127.0.0.1:9")
    sid = "mem-test-26"

    pipeline.record_turn(
        sid,
        "user",
        "My project codename is Vega-42 and our hard budget constraint is $15,000 by June 10.",
    )
    pipeline.record_turn(
        sid,
        "assistant",
        "Got it, Vega-42 stays under the $15,000 budget target.",
    )

    scheduled_count = 0
    for i in range(3, 27):
        role = "user" if i % 2 == 1 else "assistant"
        content = (
            f"Turn {i} discussion about streaming voice architecture, prosody tuning, "
            f"and keeping audio latency tight without dropping context. " * 3
        )
        if pipeline.record_turn(sid, role, content, tools_used=["obsidian_search"] if i == 8 else None):
            scheduled_count += 1

    await pipeline.wait_for_summaries(sid)
    state = pipeline.get_session(sid)

    assert len(state.hot_window) <= 10
    assert scheduled_count == 4
    assert state.summary_runs >= 4
    assert "Vega-42" in state.rolling_summary
    assert "15,000" in state.rolling_summary

    tier3 = [{"title": "Launch Plan", "snippet": "Target region is US-East with canary rollout."}]
    system_prompt, messages, breakdown = pipeline.assemble_prompt(
        sid,
        "What was my project codename and budget?",
        get_tone_preset("deep_analytical"),
        tier3_items=tier3,
    )

    idx_sys = system_prompt.index("Continuous Dialogue Rule")
    idx_tone = system_prompt.index("Tone: Deep Analytical")
    idx_t3 = system_prompt.index("Long-Term Context (Tier 3)")
    idx_t2 = system_prompt.index("Rolling Session Summary (Tier 2)")
    assert idx_sys < idx_tone < idx_t3 < idx_t2

    assert "Spoken-First Formatting" in system_prompt
    assert "2 to 3 clear sentences" in system_prompt
    assert "Natural Memory Anchoring" in system_prompt
    assert "1.1 seconds" in system_prompt
    assert "0.55 seconds" in system_prompt
    assert "Vega-42" in system_prompt
    assert "15,000" in system_prompt
    assert messages[-1]["content"] == "What was my project codename and budget?"
    assert breakdown["tier3_tokens"] <= TIER3_MAX_TOKENS
    assert breakdown["tier2_tokens"] <= TIER2_MAX_TOKENS
    assert breakdown["tier1_tokens"] <= TIER1_MAX_TOKENS
    assert breakdown["total_tokens"] <= MAX_TOTAL_TOKENS
    assert estimate_tokens(system_prompt) <= MAX_TOTAL_TOKENS


@pytest.mark.asyncio
async def test_memory_tier3_recall_timeout_and_flush() -> None:
    flushed_payloads: list[dict[str, object]] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/memory/recall":
            await asyncio.sleep(0.5)
            return httpx.Response(200, json={"items": [{"title": "Too Slow"}]})
        if request.url.path == "/api/memory/flush":
            flushed_payloads.append(json.loads(request.content.decode()))
            return httpx.Response(200, json={"ok": True, "path": "04-Telemetry/voice-sessions/test.md"})
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        pipeline = MemoryPipeline(harness_url="http://harness.local", http_client=client)
        t0 = time.perf_counter()
        items = await pipeline.recall_tier3("codename", "sess-timeout")
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        assert items == []
        assert elapsed_ms < 350.0

        pipeline.record_turn("sess-timeout", "user", "My goal is to launch Atlas.")
        flush_res = await pipeline.flush_session("sess-timeout", clear=True)
        assert flush_res["ok"] is True
        assert len(flushed_payloads) == 1
        assert flushed_payloads[0]["session_id"] == "sess-timeout"
        assert flushed_payloads[0]["turns"]


# ---------------------------------------------------------------------------
# Independent STT Resolution & Zero-Extra-Key Guarantee
# ---------------------------------------------------------------------------


def test_stt_auto_resolution_and_zero_extra_key(monkeypatch: pytest.MonkeyPatch) -> None:
    for var in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENAI_API_KEY", "DEEPGRAM_API_KEY", "STT_PROVIDER", "STT_ENGINE"):
        monkeypatch.delenv(var, raising=False)

    assert resolve_stt_provider("auto", has_gemini_key=True) == "gemini"
    assert resolve_stt_provider("auto", has_gemini_key=False) == "browser"
    assert resolve_stt_provider("browser", has_gemini_key=True) == "browser"
    assert resolve_stt_provider("gemini", has_gemini_key=False) == "gemini"
    assert resolve_stt_provider("groq", has_gemini_key=True) == "groq"

    assert BrowserSTTAdapter().missing_env_vars() == []
    assert BrowserSTTAdapter().is_configured() is True
    assert GeminiSTTAdapter(has_remote_gemini_key=True).missing_env_vars() == []
    assert GeminiSTTAdapter(has_remote_gemini_key=True).is_configured() is True


@pytest.mark.asyncio
async def test_gemini_stt_reuses_harness_bridge_with_claude_llm() -> None:
    """GeminiSTTAdapter defaults to gemini-transcribe-1 and transcribes via EvoHarness bridge."""
    calls: list[dict[str, object]] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/voice/stt-transcribe":
            body = json.loads(request.content.decode())
            calls.append(body)
            return httpx.Response(200, json={"ok": True, "text": "Hello from Gemini STT.", "provider": "gemini", "model": "gemini-transcribe-1"})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        adapter = GeminiSTTAdapter(
            api_key="",
            harness_url="http://harness.local",
            http_client=client,
            has_remote_gemini_key=True,
            language="en",
        )
        assert adapter.model == "gemini-transcribe-1"
        assert "gemini-2.0-flash" not in adapter.model
        assert "gemini-2.5-flash" not in adapter.model

        # Transient during initial 350ms grace window MUST be ignored
        loud_pcm = struct.pack("<8000h", *([3000] * 8000))
        assert await adapter.transcribe_chunk(loud_pcm, "s1") == ("", False)

        # Simulate elapsed grace period; single loud chunk MUST NOT latch yet
        adapter._buffers["s1"].stream_started_ts -= 0.5
        assert await adapter.transcribe_chunk(loud_pcm, "s1") == ("", False)
        assert adapter._buffers["s1"].speech_active is False

        # Second consecutive loud chunk latches real speech
        assert await adapter.transcribe_chunk(loud_pcm, "s1") == ("", False)
        assert adapter._buffers["s1"].speech_active is True

        # Trigger flush via simulated past timestamp (no long sleep)
        adapter._buffers["s1"].last_speech_ts -= 1.5
        silent_pcm = b"\x00\x00" * 1600
        text2, final2 = await adapter.transcribe_chunk(silent_pcm, "s1")
        assert text2 == "Hello from Gemini STT."
        assert final2 is True
        assert calls and calls[0]["provider"] == "gemini"
        assert calls[0]["mime_type"] == "audio/wav"


@pytest.mark.asyncio
async def test_gemini_stt_direct_404_fallback_and_caching() -> None:
    """Direct Gemini STT falls back from 404 to gemini-3.5-transcribe and caches the winner."""
    requested_models: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        model = path.split("/models/")[1].split(":")[0]
        requested_models.append(model)
        if model == "gemini-transcribe-1":
            return httpx.Response(404, json={"error": {"message": "Model not found"}})
        if model == "gemini-3.5-transcribe":
            return httpx.Response(
                200,
                json={"candidates": [{"content": {"parts": [{"text": "Fallback worked."}]}}]},
            )
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        adapter = GeminiSTTAdapter(api_key="fake-key", http_client=client)
        assert adapter.model == "gemini-transcribe-1"
        text1 = await adapter._transcribe_wav_bytes(b"RIFF\x00\x00\x00\x00WAVE")
        assert text1 == "Fallback worked."
        assert requested_models == ["gemini-transcribe-1", "gemini-3.5-transcribe"]
        assert adapter.model == "gemini-3.5-transcribe"

        # Second call hits cached winning model directly (zero 404)
        requested_models.clear()
        text2 = await adapter._transcribe_wav_bytes(b"RIFF\x00\x00\x00\x00WAVE")
        assert text2 == "Fallback worked."
        assert requested_models == ["gemini-3.5-transcribe"]


def test_stt_adapter_no_deprecated_gemini_models() -> None:
    from pathlib import Path

    src = (Path(__file__).resolve().parent / "adapters" / "stt_adapter.py").read_text(encoding="utf-8")
    assert "gemini-2.0-flash" not in src
    assert "gemini-2.5-flash" not in src


# ---------------------------------------------------------------------------
# Audio Framing Helpers & FastAPI WebSocket Integration
# ---------------------------------------------------------------------------


def test_audio_frame_big_endian_turn_id_header() -> None:
    raw = b"\x11\x22\x33\x44"
    packed = pack_audio_frame(258, raw)
    assert packed[:4] == struct.pack(">I", 258)
    turn_id, body = unpack_audio_frame(packed)
    assert turn_id == 258
    assert body == raw


class _FakePCMStreamingTTS:
    engine_name = "edge_tts"
    codec = "pcm_s16le"
    mime = "audio/pcm"
    sample_rate = 24000

    def __init__(self, delay_s: float = 0.0, chunks: int = 2) -> None:
        self.delay_s = delay_s
        self.chunks = chunks

    def is_configured(self) -> bool:
        return True

    def missing_env_vars(self) -> list[str]:
        return []

    async def synthesize_stream(self, clause: str, tone_preset) -> AsyncIterator[bytes]:
        for _ in range(self.chunks):
            if self.delay_s:
                await asyncio.sleep(self.delay_s)
            yield b"\x00\x01" * 160


def test_health_zero_extra_stt_key_and_tones(monkeypatch: pytest.MonkeyPatch) -> None:
    for var in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENAI_API_KEY", "DEEPGRAM_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(var, raising=False)

    app = create_app(harness_url="http://127.0.0.1:9")
    with TestClient(app) as client:
        resp = client.get("/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"
        assert data["stt_provider"] == "auto"
        assert data["stt_resolved"] == "browser"
        assert data["stt_engine"] == "browser_stt"
        assert data["stt_requires_extra_key"] is False
        assert data["has_gemini_key"] is False
        assert data["tts_engine"] == "edge_tts"
        assert data["harness_reachable"] is False
        assert data["active_sessions"] == 0
        # Zero false stt_missing_key nag when auto resolves to browser!
        assert not any("STT" in m or "DEEPGRAM" in m or "GROQ_API_KEY" in m for m in data["missing_env_vars"])

        tones_resp = client.get("/tones")
        assert tones_resp.status_code == 200
        assert len(tones_resp.json()["presets"]) == 4


def test_ws_gemini_stt_with_claude_grok_opensource_and_explicit_external_error(monkeypatch: pytest.MonkeyPatch) -> None:
    for var in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENAI_API_KEY", "DEEPGRAM_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(vg, "build_tts_adapter", lambda *a, **kw: _FakePCMStreamingTTS(delay_s=0.0, chunks=1))

    active_cfg = {
        "has_llm_key": True,
        "llm": {"provider": "anthropic", "model": "claude-3-5-haiku-latest", "hasKey": True},
        "stt": {"provider": "auto", "hasGeminiKey": True, "sttLanguage": "en"},
        "tts": {"provider": "edge_tts"},
    }

    async def mock_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/voice/config":
            return httpx.Response(200, json=active_cfg)
        if request.url.path == "/api/memory/recall":
            return httpx.Response(200, json={"items": []})
        if request.url.path == "/api/memory/flush":
            return httpx.Response(200, json={"ok": True})
        if request.url.path == "/api/voice/chat-stream":
            sse = 'event: token\ndata: {"text":"Hello from Claude."}\n\nevent: done\ndata: {"final_text":"Hello from Claude.","provider":"anthropic","model":"claude-3-5-haiku-latest"}\n\n'
            return httpx.Response(200, headers={"content-type": "text/event-stream"}, text=sse)
        return httpx.Response(404)

    app = create_app(harness_url="http://harness.local")
    with TestClient(app) as client:
        mock_http = httpx.AsyncClient(transport=httpx.MockTransport(mock_handler))
        app.state.runtime.http_client = mock_http
        app.state.runtime.memory.set_http_client(mock_http)

        # Verify /health reports gemini resolved + no extra STT key + anthropic LLM
        h = client.get("/health").json()
        assert h["stt_resolved"] == "gemini"
        assert h["stt_requires_extra_key"] is False
        assert h["has_gemini_key"] is True
        assert h["llm_provider"] == "anthropic"
        assert h["missing_env_vars"] == []

        with client.websocket_connect("/ws/voice/ws-multi-llm") as ws:
            assert ws.receive_json()["state"] == "listening"

            # Config update confirms gemini STT + anthropic LLM + edge_tts
            ws.send_json({"type": "config_update", "tone_preset": "crisp_assistant"})
            ack = ws.receive_json()
            assert ack["type"] == "config_ack"
            assert ack["stt_resolved"] == "gemini"
            assert ack["requires_extra_stt_key"] is False
            assert ack["llm_provider"] == "anthropic"
            assert ack["tts_provider"] == "edge_tts"

            # Switch LLM away from Gemini with NO Gemini key -> auto falls back to browser cleanly!
            active_cfg["llm"] = {"provider": "xai", "model": "grok-3-mini", "hasKey": True}
            active_cfg["stt"] = {"provider": "auto", "hasGeminiKey": False, "sttLanguage": "en"}
            ws.send_json({"type": "config_update", "stt_provider": "auto"})
            ack2 = ws.receive_json()
            assert ack2["stt_resolved"] == "browser"
            assert ack2["requires_extra_stt_key"] is False
            assert ack2["llm_provider"] == "xai"
            assert ack2["tts_provider"] == "edge_tts"

            # Sending binary audio in browser mode yields zero error
            ws.send_bytes(b"\x00\x00" * 320)

            # Browser client_transcript drives exact same LLM -> Edge TTS pipeline!
            ws.send_json({"type": "client_transcript", "text": "Hi", "is_final": True})
            seen_audio = False
            seen_text = ""
            for _ in range(20):
                msg = ws.receive()
                if msg.get("bytes") is not None:
                    tid, _ = unpack_audio_frame(msg["bytes"])
                    assert tid >= 1
                    seen_audio = True
                elif msg.get("text"):
                    ev = json.loads(msg["text"])
                    assert ev["type"] != "error", f"Unexpected error: {ev}"
                    if ev["type"] == "assistant_text_delta":
                        seen_text += ev.get("text", "")
                    if ev["type"] == "agent_state" and ev["state"] == "listening" and seen_audio:
                        break
            assert seen_audio is True
            assert "Claude" in seen_text

            # ONLY explicitly selecting groq STT without GROQ_API_KEY emits stt_missing_key!
            ws.send_json({"type": "config_update", "stt_provider": "groq"})
            ack3 = ws.receive_json()
            assert ack3["stt_resolved"] == "groq"
            assert ack3["requires_extra_stt_key"] is True
            ws.send_bytes(b"\x00\x00" * 320)
            err = ws.receive_json()
            assert err["type"] == "error"
            assert err["code"] == "stt_missing_key"

            # Switch back to auto -> browser, restart cleanly
            ws.send_json({"type": "config_update", "stt_provider": "auto"})
            ack4 = ws.receive_json()
            assert ack4["stt_resolved"] == "browser"
            assert ack4["requires_extra_stt_key"] is False

            ws.send_json({"type": "restart_session"})
            seen_restart = False
            for _ in range(6):
                ev = ws.receive_json()
                if ev.get("type") == "config_ack" and ev.get("restarted") is True:
                    seen_restart = True
                    break
            assert seen_restart


def test_ws_streaming_audio_barge_in_and_harness_approval(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "test-key-mocked")
    monkeypatch.setattr(vg, "build_tts_adapter", lambda *a, **kw: _FakePCMStreamingTTS(delay_s=0.05, chunks=3))
    approval_calls: list[dict[str, object]] = []

    async def mock_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/memory/recall":
            return httpx.Response(200, json={"items": []})
        if request.url.path == "/api/memory/flush":
            return httpx.Response(200, json={"ok": True})
        if request.url.path == "/api/harness/approval":
            approval_calls.append(json.loads(request.content.decode()))
            return httpx.Response(200, json={"ok": True, "status": "resolved"})
        if request.url.path == "/api/harness/stream":
            sse = (
                'event: tool_call_start\ndata: {"tool_name":"obsidian_search","summary":"Searching vault"}\n\n'
                'event: tool_approval_req\ndata: {"approval_id":"apr-1","tool_name":"shell_exec","summary":"Delete temp file","risk_level":"high"}\n\n'
                'event: token\ndata: {"text":"Found two matching notes."}\n\n'
                'event: tool_call_end\ndata: {"tool_name":"obsidian_search","status":"done","summary":"2 notes"}\n\n'
                'event: done\ndata: {"final_text":"Found two matching notes.","tools_used":["obsidian_search"]}\n\n'
            )
            return httpx.Response(200, headers={"content-type": "text/event-stream"}, text=sse)
        if request.url.host == "api.openai.com":
            class _SlowSSEStream(httpx.AsyncByteStream):
                async def __aiter__(self) -> AsyncIterator[bytes]:
                    for idx in range(10):
                        payload = json.dumps({"choices": [{"delta": {"content": f"Sentence number {idx} keeps speaking. "}}]})
                        yield f"data: {payload}\n\n".encode()
                        await asyncio.sleep(0.08)
                    yield b"data: [DONE]\n\n"

            return httpx.Response(200, headers={"content-type": "text/event-stream"}, stream=_SlowSSEStream())
        return httpx.Response(404)

    app = create_app(harness_url="http://harness.local")
    with TestClient(app) as client:
        runtime = app.state.runtime
        mock_http = httpx.AsyncClient(transport=httpx.MockTransport(mock_handler))
        runtime.http_client = mock_http
        runtime.memory.set_http_client(mock_http)

        with client.websocket_connect("/ws/voice/ws-barge-1") as ws:
            assert ws.receive_json()["state"] == "listening"

            # 1. Harness action stream + tool_approval_req + state transition check
            ws.send_json({"type": "text_input", "text": "Check my Obsidian notes"})
            seen_types: set[str] = set()
            seen_states: list[str] = []
            seen_approval_id = None
            audio_turn_ids: list[int] = []

            for _ in range(40):
                msg = ws.receive()
                if msg.get("bytes") is not None:
                    tid, payload = unpack_audio_frame(msg["bytes"])
                    assert tid >= 1
                    assert len(payload) > 0
                    audio_turn_ids.append(tid)
                elif msg.get("text"):
                    ev = json.loads(msg["text"])
                    seen_types.add(ev["type"])
                    if ev["type"] == "agent_state":
                        seen_states.append(ev["state"])
                    if ev["type"] == "tool_approval_req":
                        seen_approval_id = ev["approval_id"]
                    if ev["type"] == "agent_state" and ev["state"] == "listening" and "assistant_text_delta" in seen_types:
                        break

            assert "rich_card" in seen_types
            assert "tool_approval_req" in seen_types
            assert "audio_meta" in seen_types
            assert "tool_running" in seen_states
            assert "speaking" in seen_states
            assert seen_states.index("tool_running") < seen_states.index("speaking") < len(seen_states) - 1
            assert seen_states[-1] == "listening"
            assert seen_approval_id == "apr-1"
            assert audio_turn_ids

            ws.send_json({"type": "tool_approval_res", "approval_id": "apr-1", "approved": True})
            time.sleep(0.05)
            assert approval_calls and approval_calls[0]["approved"] is True

            # 2. Browser client_transcript -> slow turn -> barge_in <50ms cancels and increments turn_id
            ws.send_json({"type": "client_transcript", "text": "Hi", "is_final": True})
            active_tid = None
            for _ in range(15):
                msg = ws.receive()
                if msg.get("text"):
                    ev = json.loads(msg["text"])
                    assert ev["type"] != "error", f"Unexpected WS error: {ev}"
                    if ev["type"] == "assistant_text_delta":
                        active_tid = ev["turn_id"]
                        break
            assert active_tid is not None

            t0 = time.perf_counter()
            ws.send_json({"type": "barge_in"})
            got_interrupted = False
            got_listening = False
            new_tid = None
            for _ in range(25):
                msg = ws.receive()
                if msg.get("bytes") is not None:
                    tid, _ = unpack_audio_frame(msg["bytes"])
                    if got_interrupted:
                        assert tid > active_tid
                elif msg.get("text"):
                    ev = json.loads(msg["text"])
                    if ev.get("type") == "agent_state" and ev.get("state") == "interrupted":
                        got_interrupted = True
                        new_tid = ev["turn_id"]
                        elapsed_ms = (time.perf_counter() - t0) * 1000.0
                        assert elapsed_ms < 50.0, f"barge_in took {elapsed_ms:.1f}ms (budget <50ms)"
                    elif ev.get("type") == "agent_state" and ev.get("state") == "listening" and got_interrupted:
                        got_listening = True
                        break
            assert got_interrupted and got_listening
            assert new_tid is not None and new_tid > active_tid


@pytest.mark.asyncio
async def test_edge_tts_voice_override_and_invalid_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    """EdgeTTSAdapter honors valid voice_override and falls back cleanly on invalid voice."""
    seen_voices: list[str] = []

    class _FakeCommunicate:
        def __init__(self, text: str, voice: str, rate: str, pitch: str) -> None:
            seen_voices.append(voice)
            self.voice = voice

        async def stream(self):
            if self.voice == "invalid-voice-xyz":
                raise RuntimeError("No audio received")
            yield {"type": "audio", "data": b"\xff\xf3\x84\xc0" + b"\x00" * 64}

    import adapters.tts_adapter as tts_mod

    monkeypatch.setattr(tts_mod.edge_tts, "Communicate", _FakeCommunicate)
    adapter = EdgeTTSAdapter()
    tone = get_tone_preset("calm_studio")

    # Valid override passed directly
    chunks = [c async for c in adapter.synthesize_stream("Hi.", tone, voice_override="en-US-GuyNeural")]
    assert b"".join(chunks).startswith(b"\xff\xf3")
    assert seen_voices == ["en-US-GuyNeural"]

    # Invalid override falls back to tone_preset.edge_voice instead of silence
    seen_voices.clear()
    chunks2 = [c async for c in adapter.synthesize_stream("Hi.", tone, voice_override="invalid-voice-xyz")]
    assert b"".join(chunks2).startswith(b"\xff\xf3")
    assert seen_voices == ["invalid-voice-xyz", tone.edge_voice]


def test_ws_tts_voice_config_ack_and_health(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(vg, "build_tts_adapter", lambda *a, **kw: _FakePCMStreamingTTS(delay_s=0.0, chunks=1))
    app = create_app(harness_url="http://127.0.0.1:9")
    with TestClient(app) as client:
        h = client.get("/health").json()
        assert "tts_voice" in h
        with client.websocket_connect("/ws/voice/ws-voice-override") as ws:
            assert ws.receive_json()["state"] == "listening"
            ws.send_json({"type": "config_update", "tts_voice": "en-US-GuyNeural"})
            ack = ws.receive_json()
            assert ack["type"] == "config_ack"
            assert ack["tts_voice"] == "en-US-GuyNeural"
            ws.send_json({"type": "config_update", "tts_voice": ""})
            ack2 = ws.receive_json()
            assert ack2["tts_voice"] == ""


@pytest.mark.asyncio
async def test_edge_tts_real_neural_streaming_smoke() -> None:
    """Verify zero-key EdgeTTSAdapter produces real MP3 audio bytes for all 4 tone presets."""
    adapter = EdgeTTSAdapter()
    for preset_id in ("calm_studio", "crisp_assistant", "energetic_partner", "deep_analytical"):
        tone = get_tone_preset(preset_id)
        chunks: list[bytes] = []
        try:
            async for chunk in adapter.synthesize_stream("EvoHarness ready.", tone):
                chunks.append(chunk)
        except Exception as exc:
            pytest.skip(f"Edge TTS network unavailable in this environment: {exc}")
        audio = b"".join(chunks)
        assert len(audio) > 500, f"Empty/tiny MP3 for {preset_id}"
        assert audio[:3] == b"ID3" or (audio[0] == 0xFF and (audio[1] & 0xE0) == 0xE0)
