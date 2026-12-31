"""30-turn continuous conversation soak test and watchdog/heartbeat verification."""

from __future__ import annotations

import asyncio
import json
import sys
import time
from pathlib import Path
from typing import AsyncIterator

import pytest
from fastapi.testclient import TestClient

_HERE = Path(__file__).resolve().parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

import voice_gateway as vg  # noqa: E402
from memory_pipeline import (  # noqa: E402
    MAX_TOTAL_TOKENS,
    TIER1_MAX_TURNS,
    TIER2_MAX_TOKENS,
    TIER3_TOP_K,
    MemoryPipeline,
    estimate_tokens,
)
from tone_presets import get_tone_preset  # noqa: E402


class _FakeTTS:
    engine_name = "fake_tts"
    codec = "pcm_s16le"
    mime = "audio/pcm"
    sample_rate = 24000
    supports_voice_override = False

    def __init__(self, delay_s: float = 0.0, hang: bool = False) -> None:
        self.delay_s = delay_s
        self.hang = hang

    def is_configured(self) -> bool:
        return True

    def missing_env_vars(self) -> list[str]:
        return []

    async def synthesize_stream(self, clause: str, tone_preset) -> AsyncIterator[bytes]:
        if self.hang:
            await asyncio.sleep(30.0)
        if self.delay_s:
            await asyncio.sleep(self.delay_s)
        yield b"\x00\x00" * 32


@pytest.mark.asyncio
async def test_3_tier_memory_bounds_token_budget_and_recalls_turn1_fact() -> None:
    mem = MemoryPipeline(tier1_max_turns=10, tier2_every_n_turns=6)
    sid = "soak-mem-30"
    mem.record_turn(sid, "user", "My name is Alex and my project codename is Aurora with a budget of $4200. I prefer concise answers.")
    mem.record_turn(sid, "assistant", "Got it, Alex. Tracking Aurora with a $4200 budget and concise replies.")

    for i in range(2, 31):
        mem.record_turn(sid, "user", f"Turn {i}: Let's discuss step {i} of the architecture and latency metrics.")
        mem.record_turn(sid, "assistant", f"Step {i} noted. Keeping everything crisp and bounded.")

    await mem.wait_for_summaries(sid)
    tone = get_tone_preset("calm_studio")
    sys_prompt, messages, breakdown = mem.assemble_prompt(sid, "What is my codename and budget?", tone)

    assert len(mem.get_session(sid).hot_window) <= TIER1_MAX_TURNS
    assert estimate_tokens(mem.get_session(sid).rolling_summary) <= TIER2_MAX_TOKENS + 5
    assert breakdown["total_tokens"] <= MAX_TOTAL_TOKENS
    assert "Active Goal:" in sys_prompt or "Key Facts:" in sys_prompt
    assert "Aurora" in sys_prompt
    assert "4200" in sys_prompt
    assert "User Preferences:" in sys_prompt
    assert "Never wrap up" in sys_prompt
    # Verify bridge context respects top-3 Tier-3 cap
    mem.get_session(sid).last_tier3_items = [{"title": f"n{k}", "snippet": "x"} for k in range(8)]
    bridge_ctx = mem.build_bridge_memory_context(sid)
    assert len(bridge_ctx["obsidian_recall"]) <= TIER3_TOP_K
    assert len(bridge_ctx["hot_window"]) <= TIER1_MAX_TURNS
    assert len(messages) >= 1


def _receive_until_turn_done(ws, *, timeout_events: int = 80) -> tuple[list[dict], list[bytes]]:
    events: list[dict] = []
    audio_frames: list[bytes] = []
    for _ in range(timeout_events):
        msg = ws.receive()
        if msg.get("text"):
            data = json.loads(msg["text"])
            if data.get("type") == "ping":
                ws.send_json({"type": "pong", "ts": data.get("ts")})
                continue
            events.append(data)
            if data.get("type") == "agent_state" and data.get("state") == "listening":
                break
        elif msg.get("bytes"):
            audio_frames.append(msg["bytes"])
    return events, audio_frames


def test_30_turn_soak_bargein_reconnect_slow_tool_and_watchdogs(monkeypatch: pytest.MonkeyPatch) -> None:
    seen_prompts: list[str] = []
    slow_tool_mode = {"active": False}

    async def fake_stream_proxy(http_client, harness_url, system_prompt, messages, voice_tone):
        seen_prompts.append(system_prompt)
        await asyncio.sleep(0.005)
        if "codename" in messages[-1]["content"].lower():
            if "Aurora" in system_prompt and "4200" in system_prompt:
                yield "Your codename is Aurora and your budget is 4200 dollars."
            else:
                yield "I forgot."
        else:
            yield f"Reply acknowledging turn {len(seen_prompts)}."

    async def fake_direct_llm(http_client, provider, api_key, model, system_prompt, messages, base_url=None):
        async for tok in fake_stream_proxy(http_client, "", system_prompt, messages, "calm_studio"):
            yield tok

    class _FakeStreamResp:
        status_code = 200

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def aiter_lines(self):
            yield "event: tool_call_start"
            yield 'data: {"tool_name": "browser-agent", "summary": "Searching"}'
            yield ""
            if slow_tool_mode["active"]:
                await asyncio.sleep(0.25)
            yield "event: token"
            yield 'data: {"text": "Tool completed cleanly."}'
            yield ""
            yield "event: done"
            yield 'data: {"final_text": "Tool completed cleanly.", "tools_used": ["browser-agent"]}'
            yield ""

    monkeypatch.setattr(vg, "_stream_harness_chat_proxy", fake_stream_proxy)
    monkeypatch.setattr(vg, "_stream_direct_llm", fake_direct_llm)
    monkeypatch.setattr(vg, "build_tts_adapter", lambda *a, **kw: _FakeTTS(delay_s=0.002))
    monkeypatch.setattr(vg, "WS_PING_INTERVAL_S", 0.5)
    monkeypatch.setattr(vg, "WS_PONG_TIMEOUT_S", 2.0)

    app = vg.create_app()
    rt = app.state.runtime
    rt.tts = _FakeTTS(delay_s=0.002)

    async def _fake_health():
        return True, {"has_llm_key": True, "llm": {"hasKey": True, "provider": "openai", "model": "mock"}}

    monkeypatch.setattr(rt, "check_harness_health", _fake_health)

    sid = "soak-ws-30"
    turn_latencies: list[float] = []
    barge_in_turns = {7, 14, 21}

    with TestClient(app) as client:
        monkeypatch.setattr(rt.http_client, "stream", lambda *a, **kw: _FakeStreamResp())

        with client.websocket_connect(f"/ws/voice/{sid}") as ws:
            init = ws.receive_json()
            assert init["state"] == "listening"

            # Verify heartbeat ping -> pong
            ws.send_json({"type": "ping", "ts": 123})
            pong = ws.receive_json()
            assert pong["type"] == "pong"

            for t in range(1, 20):
                t0 = time.perf_counter()
                if t == 1:
                    text = "My name is Alex and my project codename is Aurora with a budget of $4200. I prefer concise answers."
                elif t in barge_in_turns:
                    text = f"Explain topic {t} in detail please."
                else:
                    text = f"Continuing topic number {t}."

                ws.send_json({"type": "text_input", "text": text})
                if t in barge_in_turns:
                    # Simulate mid-speech barge-in interruption
                    ws.send_json({"type": "barge_in", "reason": "user_interrupt"})
                    events, _ = _receive_until_turn_done(ws)
                    states = [e.get("state") for e in events if e.get("type") == "agent_state"]
                    assert "interrupted" in states
                    assert states[-1] == "listening"
                else:
                    events, _ = _receive_until_turn_done(ws)
                    elapsed_ms = (time.perf_counter() - t0) * 1000.0
                    turn_latencies.append(elapsed_ms)
                    assert any(e.get("type") == "assistant_text_delta" and e.get("is_final") for e in events)

            # Respond to server ping if any
            ws.send_json({"type": "pong", "ts": time.time()})

        # Forced disconnect & reconnect using the SAME session_id
        with client.websocket_connect(f"/ws/voice/{sid}") as ws2:
            init2 = ws2.receive_json()
            assert init2["state"] == "listening"
            assert rt.memory.get_session(sid).total_turns >= 19

            # Slow Harness tool call
            slow_tool_mode["active"] = True
            ws2.send_json({"type": "text_input", "text": "Search the web for Node 22 release notes"})
            tool_events, _ = _receive_until_turn_done(ws2)
            assert any(e.get("type") == "rich_card" and e.get("title") == "browser-agent" for e in tool_events)
            assert tool_events[-1]["state"] == "listening"
            slow_tool_mode["active"] = False

            # Complete turns 21..29
            for t in range(21, 30):
                t0 = time.perf_counter()
                ws2.send_json({"type": "text_input", "text": f"Follow up step {t}."})
                events, _ = _receive_until_turn_done(ws2)
                turn_latencies.append((time.perf_counter() - t0) * 1000.0)
                assert any(e.get("type") == "assistant_text_delta" and e.get("is_final") for e in events)

            # Turn 30: Recall Turn-1 fact!
            t0 = time.perf_counter()
            ws2.send_json({"type": "text_input", "text": "What is my project codename and budget?"})
            t30_events, _ = _receive_until_turn_done(ws2)
            t30_ms = (time.perf_counter() - t0) * 1000.0
            final_ev = next(e for e in t30_events if e.get("type") == "assistant_text_delta" and e.get("is_final"))
            assert "Aurora" in final_ev["full_text"]
            assert "4200" in final_ev["full_text"]
            # Turn 30 latency must remain bounded (never linearly blowing up)
            assert t30_ms < 2000.0
            assert len(rt.memory.get_session(sid).hot_window) <= TIER1_MAX_TURNS
            assert estimate_tokens(rt.memory.get_session(sid).rolling_summary) <= TIER2_MAX_TOKENS + 5


@pytest.mark.asyncio
async def test_tts_watchdog_timeout_recovers_state_cleanly(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(vg, "TTS_CLAUSE_TIMEOUT_S", 0.08)
    app = vg.create_app()
    rt = app.state.runtime
    rt.tts = _FakeTTS(hang=True)

    sent: list[dict] = []

    class _MockWS:
        client_state = "connected"

        async def send_json(self, payload):
            sent.append(payload)

        async def send_bytes(self, data):
            pass

    session = vg.VoiceSession(session_id="tts-timeout-test", websocket=_MockWS())
    ok = await rt._speak_clause(session, 0, "This will hang", 0, timeout_s=0.05)
    assert ok is False
    assert any(p.get("type") == "error" and p.get("code") == "tts_timeout" for p in sent)
