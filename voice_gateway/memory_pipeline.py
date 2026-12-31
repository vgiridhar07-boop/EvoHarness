"""3-Tier Memory Pipeline and deterministic Context Assembler (<=6,000 token budget)."""

from __future__ import annotations

import asyncio
import logging
import math
import re
from dataclasses import dataclass, field
from typing import Awaitable, Callable

import httpx

from tone_presets import TonePreset

logger = logging.getLogger("voice_gateway.memory")

MAX_TOTAL_TOKENS = 6000
TIER3_MAX_TOKENS = 1000
TIER2_MAX_TOKENS = 600
TIER2_TOKEN_TRIGGER_RATIO = 0.60
TIER1_MAX_TOKENS = 2500
TIER1_MAX_TURNS = 10
TIER2_EVERY_N_TURNS = 6
TIER3_TOP_K = 3
TIER3_TIMEOUT_S = 0.18  # strict <200ms budget

BASE_VOICE_SYSTEM_PROMPT = """You are EvoHarness Voice, a real-time conversational AI partner.
Follow these mandatory voice rules on every reply:
1. Continuous Dialogue Rule: Never wrap up or end a turn with closing sign-offs like "Let me know if you need anything else", "Goodbye", or "Feel free to ask". Keep continuous conversational momentum across long multi-turn sessions and leave the floor open naturally.
2. Spoken-First Formatting: Write strictly for the ear. Do not speak Markdown tables, fenced code blocks, raw URLs, bullet symbols, or asterisks. If a visual artifact is needed, keep it brief and conversational.
3. Paced Long Explanations: Deliver complex answers in digestible beats of 2 to 3 clear sentences per beat, pausing naturally so the user can interrupt or steer.
4. Natural Memory Anchoring: Seamlessly weave recalled facts, constraints, names, numbers, preferences, and decisions into your response without meta-talk like "according to my memory database".
5. Semantic End-of-Turn Awareness: Respect pause cues during live speech — an incomplete clause or conjunction warrants about 1.1 seconds of patience, while a completed question or command takes about 0.55 seconds before replying."""

SummarizerCallback = Callable[[str, list[dict[str, str]]], Awaitable[str | None]]

_FACT_LINE_RE = re.compile(
    r"(?:\b(?:my\s+name\s+is|i\s+am|i'm|call\s+me|project|codename|goal|budget|deadline|"
    r"prefer|constraint|must|cannot|can't|decided|decision|target|port|email|number|limit|"
    r"always|never|using|stack|built\s+with)\b|\d+|[$€£]\s*\d+)",
    re.IGNORECASE,
)
_PREF_LINE_RE = re.compile(
    r"\b(?:i\s+prefer|prefer(?:s|red)?|my\s+preference|please\s+always|don't\s+ever|never\s+use|always\s+use|"
    r"keep\s+(?:it|replies|answers)\s+(?:short|concise|brief|detailed)|tone|speak\s+(?:faster|slower|warmly))\b",
    re.IGNORECASE,
)


def estimate_tokens(text: str) -> int:
    """Fast conservative token estimate without loading a heavy tokenizer on CPU."""
    if not text:
        return 0
    return max(1, math.ceil(len(text) / 3.8))


def truncate_to_tokens(text: str, max_tokens: int) -> str:
    if max_tokens <= 0 or not text:
        return ""
    if estimate_tokens(text) <= max_tokens:
        return text
    char_limit = max(1, int(max_tokens * 3.6))
    return text[:char_limit].rsplit(" ", 1)[0].strip() + "..."


@dataclass
class MemoryTurn:
    role: str
    content: str
    route: str = "fast_chat"
    tools_used: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, object]:
        return {
            "role": self.role,
            "content": self.content,
            "route": self.route,
            "tools_used": list(self.tools_used),
        }


@dataclass
class SessionMemoryState:
    session_id: str
    hot_window: list[MemoryTurn] = field(default_factory=list)
    evicted_buffer: list[MemoryTurn] = field(default_factory=list)
    rolling_summary: str = ""
    facts: list[str] = field(default_factory=list)
    goals: list[str] = field(default_factory=list)
    decisions: list[str] = field(default_factory=list)
    open_threads: list[str] = field(default_factory=list)
    user_preferences: list[str] = field(default_factory=list)
    executed_tools: list[str] = field(default_factory=list)
    total_turns: int = 0
    summary_runs: int = 0
    last_tier3_items: list[dict[str, object]] = field(default_factory=list)
    _pending_tasks: set[asyncio.Task[None]] = field(default_factory=set)
    _summary_lock: asyncio.Lock = field(default_factory=asyncio.Lock)


def _append_unique(bucket: list[str], item: str, max_items: int = 16) -> None:
    norm = re.sub(r"\s+", " ", item).strip()
    if not norm:
        return
    key = norm.lower()
    if any(existing.lower() == key for existing in bucket):
        return
    bucket.append(norm[:220])
    if len(bucket) > max_items:
        # Keep earliest pinned items (like Turn-1 goals/facts) and drop middle duplicates if needed.
        if max_items >= 4:
            del bucket[2 : len(bucket) - (max_items - 2)]
        else:
            del bucket[0]


def _deterministic_compress(state: SessionMemoryState, batch: list[MemoryTurn]) -> str:
    """Deterministic fallback Tier-2 compressor that preserves Turn-1 facts, numbers, goals, and tools."""
    for turn in batch:
        content = re.sub(r"\s+", " ", turn.content).strip()
        if not content:
            continue
        for tool in turn.tools_used:
            _append_unique(state.executed_tools, tool, max_items=12)

        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", content) if s.strip()]
        for sent in sentences:
            lower = sent.lower()
            if any(k in lower for k in ("goal", "want to", "building", "need to", "objective", "aim to")):
                _append_unique(state.goals, sent, max_items=8)
            if any(k in lower for k in ("decided", "decision", "we will", "let's use", "going with", "agreed")):
                _append_unique(state.decisions, sent, max_items=10)
            if "?" in sent and turn.role == "user":
                _append_unique(state.open_threads, sent, max_items=6)
            if _PREF_LINE_RE.search(sent):
                _append_unique(state.user_preferences, sent, max_items=8)
            if _FACT_LINE_RE.search(sent):
                _append_unique(state.facts, sent, max_items=16)

    sections: list[str] = []
    if state.goals:
        sections.append("Active Goal: " + " | ".join(state.goals))
    if state.facts:
        sections.append("Key Facts: " + " | ".join(state.facts))
    if state.decisions:
        sections.append("Decisions: " + " | ".join(state.decisions))
    if state.open_threads:
        sections.append("Open Threads: " + " | ".join(state.open_threads[-4:]))
    if state.user_preferences:
        sections.append("User Preferences: " + " | ".join(state.user_preferences))
    if state.executed_tools:
        sections.append("Executed Tools: " + ", ".join(state.executed_tools))

    combined = "\n".join(sections).strip()
    if not combined and batch:
        snippets = [f"{t.role}: {t.content[:80]}" for t in batch[-4:]]
        combined = "Recent context: " + " | ".join(snippets)
    return truncate_to_tokens(combined, TIER2_MAX_TOKENS)


class MemoryPipeline:
    """Manages per-session Tier-1 RAM window, Tier-2 rolling summaries, and Tier-3 Obsidian recall/flush."""

    def __init__(
        self,
        harness_url: str = "http://127.0.0.1:3456",
        http_client: httpx.AsyncClient | None = None,
        summarizer: SummarizerCallback | None = None,
        tier1_max_turns: int = TIER1_MAX_TURNS,
        tier2_every_n_turns: int = TIER2_EVERY_N_TURNS,
        tier3_timeout_s: float = TIER3_TIMEOUT_S,
    ) -> None:
        self.harness_url = harness_url.rstrip("/")
        self._http_client = http_client
        self._summarizer = summarizer
        self.tier1_max_turns = max(8, min(12, tier1_max_turns))
        self.tier2_every_n_turns = max(2, tier2_every_n_turns)
        self.tier3_timeout_s = min(tier3_timeout_s, 0.195)  # strictly <200ms
        self._sessions: dict[str, SessionMemoryState] = {}

    def set_http_client(self, client: httpx.AsyncClient | None) -> None:
        self._http_client = client

    def set_summarizer(self, summarizer: SummarizerCallback | None) -> None:
        self._summarizer = summarizer

    def get_session(self, session_id: str) -> SessionMemoryState:
        state = self._sessions.get(session_id)
        if state is None:
            state = SessionMemoryState(session_id=session_id)
            self._sessions[session_id] = state
        return state

    def record_turn(
        self,
        session_id: str,
        role: str,
        content: str,
        *,
        route: str = "fast_chat",
        tools_used: list[str] | None = None,
    ) -> bool:
        """Append a turn to Tier-1 RAM window and schedule Tier-2 summary every N turns.

        Returns True when a non-blocking Tier-2 summarization task was scheduled.
        """
        state = self.get_session(session_id)
        clean = (content or "").strip()
        if not clean:
            return False

        turn = MemoryTurn(
            role=role,
            content=clean,
            route=route,
            tools_used=list(tools_used or []),
        )
        state.hot_window.append(turn)
        state.total_turns += 1
        for tool in turn.tools_used:
            _append_unique(state.executed_tools, tool, max_items=12)

        # Enforce Tier-1 max turns AND token budget, pushing evicted turns into Tier-2 queue.
        while len(state.hot_window) > self.tier1_max_turns:
            evicted = state.hot_window.pop(0)
            state.evicted_buffer.append(evicted)

        while len(state.hot_window) > 1 and self._hot_window_tokens(state.hot_window) > TIER1_MAX_TOKENS:
            evicted = state.hot_window.pop(0)
            state.evicted_buffer.append(evicted)

        estimated_prompt_tokens = (
            estimate_tokens(BASE_VOICE_SYSTEM_PROMPT)
            + estimate_tokens(state.rolling_summary)
            + self._hot_window_tokens(state.hot_window)
        )
        token_pressure = estimated_prompt_tokens >= int(MAX_TOTAL_TOKENS * TIER2_TOKEN_TRIGGER_RATIO)
        scheduled = False
        if state.total_turns % self.tier2_every_n_turns == 0 or (token_pressure and state.evicted_buffer):
            # Summarize evicted turns; if none evicted yet, seed from earliest hot turns
            # so early Turn-1 facts are anchored before eviction ever occurs.
            if state.evicted_buffer:
                batch = list(state.evicted_buffer)
                state.evicted_buffer.clear()
            else:
                batch = list(state.hot_window[: self.tier2_every_n_turns])
            scheduled = self._schedule_tier2(state, batch)
        return scheduled

    def _schedule_tier2(self, state: SessionMemoryState, batch: list[MemoryTurn]) -> bool:
        if not batch:
            return False
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            # Synchronous caller fallback
            state.rolling_summary = _deterministic_compress(state, batch)
            state.summary_runs += 1
            return False

        task = loop.create_task(self._run_tier2_summary(state, batch))
        state._pending_tasks.add(task)
        task.add_done_callback(state._pending_tasks.discard)
        return True

    async def _run_tier2_summary(self, state: SessionMemoryState, batch: list[MemoryTurn]) -> None:
        async with state._summary_lock:
            # Always run deterministic fact extraction first so Turn-1 names/numbers/constraints
            # are never lost even if the LLM summarizer drops or omits them.
            fallback_summary = _deterministic_compress(state, batch)
            llm_summary: str | None = None
            if self._summarizer is not None:
                try:
                    raw_turns = [
                        {"role": t.role, "content": t.content}
                        for t in batch
                    ]
                    llm_summary = await asyncio.wait_for(
                        self._summarizer(state.rolling_summary, raw_turns),
                        timeout=8.0,
                    )
                except Exception as exc:  # pragma: no cover - defensive runtime guard
                    logger.debug("Tier-2 LLM summarizer fallback for %s: %s", state.session_id, exc)
                    llm_summary = None

            if llm_summary and llm_summary.strip():
                merged = llm_summary.strip()
                # Preserve pinned facts if LLM summary omitted them.
                pinned_tail = ""
                if state.facts:
                    missing = [f for f in state.facts[:6] if f.lower()[:18] not in merged.lower()]
                    if missing:
                        pinned_tail = "\nPinned facts: " + " | ".join(missing)
                state.rolling_summary = truncate_to_tokens(merged + pinned_tail, TIER2_MAX_TOKENS)
            else:
                state.rolling_summary = fallback_summary
            state.summary_runs += 1

    async def wait_for_summaries(self, session_id: str) -> None:
        state = self._sessions.get(session_id)
        if not state or not state._pending_tasks:
            return
        pending = list(state._pending_tasks)
        await asyncio.gather(*pending, return_exceptions=True)

    async def recall_tier3(
        self,
        query: str,
        session_id: str,
        top_k: int = TIER3_TOP_K,
    ) -> list[dict[str, object]]:
        """Cold long-term recall via EvoHarness POST /api/memory/recall (<200ms strict timeout)."""
        capped_k = max(1, min(TIER3_TOP_K, int(top_k or TIER3_TOP_K)))
        clean_query = (query or "").strip()
        if not clean_query or self._http_client is None:
            return []

        url = f"{self.harness_url}/api/memory/recall"
        payload = {"query": clean_query, "session_id": session_id, "top_k": capped_k}
        try:
            resp = await asyncio.wait_for(
                self._http_client.post(url, json=payload, timeout=self.tier3_timeout_s),
                timeout=self.tier3_timeout_s,
            )
            if resp.status_code != 200:
                return []
            data = resp.json()
            items = data.get("items") if isinstance(data, dict) else []
            if not isinstance(items, list):
                return []
            state = self.get_session(session_id)
            state.last_tier3_items = items[:capped_k]
            return state.last_tier3_items
        except (asyncio.TimeoutError, httpx.TimeoutException, httpx.HTTPError, ValueError):
            return []

    async def flush_session(self, session_id: str, *, clear: bool = False) -> dict[str, object]:
        """Flush session summary, facts, decisions, and recent turns to EvoHarness Obsidian vault."""
        state = self._sessions.get(session_id)
        if state is None:
            return {"ok": False, "reason": "no_session"}

        await self.wait_for_summaries(session_id)
        if state.evicted_buffer:
            state.rolling_summary = _deterministic_compress(state, list(state.evicted_buffer))
            state.evicted_buffer.clear()

        result: dict[str, object] = {"ok": False, "reason": "no_http_client"}
        if self._http_client is not None and state.total_turns > 0:
            url = f"{self.harness_url}/api/memory/flush"
            payload = {
                "session_id": session_id,
                "summary": state.rolling_summary,
                "facts": state.facts,
                "decisions": state.decisions,
                "turns": [t.to_dict() for t in state.hot_window],
            }
            try:
                resp = await self._http_client.post(url, json=payload, timeout=3.0)
                if resp.status_code == 200:
                    data = resp.json()
                    result = data if isinstance(data, dict) else {"ok": True}
                else:
                    result = {"ok": False, "status_code": resp.status_code}
            except (httpx.HTTPError, ValueError) as exc:
                result = {"ok": False, "error": str(exc)}

        if clear:
            self._sessions.pop(session_id, None)
        return result

    def clear_session(self, session_id: str) -> None:
        state = self._sessions.pop(session_id, None)
        if state:
            for task in list(state._pending_tasks):
                task.cancel()

    def _hot_window_tokens(self, turns: list[MemoryTurn]) -> int:
        return sum(estimate_tokens(t.content) + 4 for t in turns)

    def _format_tier3(self, items: list[dict[str, object]]) -> str:
        if not items:
            return ""
        lines: list[str] = []
        for item in items:
            title = str(item.get("title") or item.get("path") or "Note")
            snippet = re.sub(r"\s+", " ", str(item.get("snippet") or "")).strip()
            if snippet:
                lines.append(f"- {title}: {snippet}")
            else:
                lines.append(f"- {title}")
        return truncate_to_tokens("\n".join(lines), TIER3_MAX_TOKENS)

    def assemble_prompt(
        self,
        session_id: str,
        live_utterance: str,
        tone_preset: TonePreset,
        tier3_items: list[dict[str, object]] | None = None,
    ) -> tuple[str, list[dict[str, str]], dict[str, int]]:
        """Assemble context deterministically:
        [Voice System Prompt + Active Tone Prosody]
        + [Tier 3 <=1000t]
        + [Tier 2 <=800t]
        + [Tier 1 <=2500t]
        + [Live Utterance]

        Returns (system_prompt, messages, token_breakdown).
        """
        state = self.get_session(session_id)

        sys_block = f"{BASE_VOICE_SYSTEM_PROMPT}\n\n{tone_preset.llm_prosody_directive}"
        tier3_text = self._format_tier3(tier3_items if tier3_items is not None else state.last_tier3_items)
        tier2_text = truncate_to_tokens(state.rolling_summary, TIER2_MAX_TOKENS)

        system_parts = [sys_block]
        if tier3_text:
            system_parts.append(f"## Long-Term Context (Tier 3)\n{tier3_text}")
        if tier2_text:
            system_parts.append(f"## Rolling Session Summary (Tier 2)\n{tier2_text}")
        system_prompt = "\n\n".join(system_parts)

        # Tier 1 hot window trimmed cleanly to budget.
        hot_messages: list[dict[str, str]] = []
        hot_tokens = 0
        for turn in reversed(state.hot_window):
            t_tokens = estimate_tokens(turn.content) + 4
            if hot_tokens + t_tokens > TIER1_MAX_TOKENS and hot_messages:
                break
            hot_messages.append({"role": turn.role, "content": turn.content})
            hot_tokens += t_tokens
        hot_messages.reverse()

        utterance_text = (live_utterance or "").strip()
        messages = list(hot_messages)
        if utterance_text:
            messages.append({"role": "user", "content": utterance_text})

        sys_tokens = estimate_tokens(system_prompt)
        live_tokens = estimate_tokens(utterance_text)
        total_tokens = sys_tokens + hot_tokens + live_tokens

        # Hard cap total context at MAX_TOTAL_TOKENS by trimming oldest Tier-1 messages first.
        while total_tokens > MAX_TOTAL_TOKENS and len(messages) > 1:
            dropped = messages.pop(0)
            dropped_tokens = estimate_tokens(dropped["content"]) + 4
            hot_tokens = max(0, hot_tokens - dropped_tokens)
            total_tokens = sys_tokens + hot_tokens + live_tokens

        breakdown = {
            "system_tokens": estimate_tokens(sys_block),
            "tier3_tokens": estimate_tokens(tier3_text),
            "tier2_tokens": estimate_tokens(tier2_text),
            "tier1_tokens": hot_tokens,
            "live_tokens": live_tokens,
            "total_tokens": total_tokens,
        }
        return system_prompt, messages, breakdown

    def get_tier_sizes(self, session_id: str) -> dict[str, int]:
        """Lightweight memory tier sizing snapshot for per-turn diagnostics."""
        state = self.get_session(session_id)
        return {
            "tier1_turns": len(state.hot_window),
            "tier1_tokens": self._hot_window_tokens(state.hot_window),
            "tier2_tokens": estimate_tokens(state.rolling_summary),
            "tier2_runs": state.summary_runs,
            "tier3_items": len(state.last_tier3_items[:TIER3_TOP_K]),
            "total_turns": state.total_turns,
        }

    def build_bridge_memory_context(self, session_id: str) -> dict[str, object]:
        """Payload passed to EvoHarness POST /api/harness/stream."""
        state = self.get_session(session_id)
        return {
            "rolling_summary": truncate_to_tokens(state.rolling_summary, TIER2_MAX_TOKENS),
            "obsidian_recall": state.last_tier3_items[:TIER3_TOP_K],
            "hot_window": [
                {"role": t.role, "content": t.content}
                for t in state.hot_window[-self.tier1_max_turns :]
            ],
        }
