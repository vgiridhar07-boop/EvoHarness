"""Sub-100ms deterministic intent router, approval detector, and semantic EOT estimator."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field
from typing import Literal, Sequence

IntentRoute = Literal["fast_chat", "harness_action"]
HarnessMode = Literal["auto", "fast_only", "harness_always"]

_FAST_CHAT_PATTERNS = re.compile(
    r"^\s*(?:"
    r"hi|hello|hey|yo|sup|howdy|hiya|good\s+(?:morning|afternoon|evening)|"
    r"hold\s+on|one\s+second|just\s+a\s+sec|wait(?:\s+a\s+minute)?|hang\s+on|"
    r"thanks?(?:\s+a\s+lot)?|thank\s+you|appreciate\s+it|"
    r"ok(?:ay)?|got\s+it|sounds\s+good|cool|nice|great|awesome|makes\s+sense|"
    r"yes|yeah|yep|no|nope|sure|fine|never\s+mind|bye|see\s+you|good\s+night|"
    r"how\s+are\s+you(?:\s+doing)?|what'?s\s+up|who\s+are\s+you|"
    r"let'?s\s+brainstorm|help\s+me\s+think|what\s+do\s+you\s+think"
    r")[\s\.,!?\-]*$",
    re.IGNORECASE,
)

_HARNESS_ACTION_SIGNALS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("obsidian", re.compile(r"\b(?:obsidian|vault|second\s+brain|my\s+notes?|check\s+.*notes?|save\s+.*note)\b", re.I)),
    ("web_research", re.compile(r"\b(?:search\s+(?:the\s+web|online|google|browser|for)|research|look\s+up|find\s+(?:online|out)|firecrawl|scrape|crawl|live\s+(?:data|info|news|price|score|weather|rate)|latest\s+(?:news|headlines?|price|score|release|version)|breaking\s+news|current\s+(?:weather|temperature|price|rate|score|news|events?)|today'?s\s+(?:news|weather|price|rate|score)|weather\s+(?:in|at|for)|temperature\s+(?:in|at|for)|(?:bitcoin|btc|ethereum|eth|solana|sol|crypto)\s*(?:price|rate|today)?|stock\s+price|share\s+price|exchange\s+rate|\b(?:usd|eur|gbp|inr|jpy)\s+(?:to|in|into)\s+(?:usd|eur|gbp|inr|jpy)|who\s+won|match\s+score|right\s+now)\b", re.I)),
    ("browser", re.compile(r"\b(?:browse|browser|playwright|open\s+(?:the\s+)?(?:site|website|page|url|tab)|navigate\s+to|click\s+on|screenshot|https?://)\b", re.I)),
    ("filesystem", re.compile(r"\b(?:read|write|create|edit|modify|update|delete|remove|list|find|open|inspect|overwrite)\s+(?:(?:the|my|a|an)\s+)?(?:[a-z0-9._-]+\s+){0,3}(?:file|folder|dir(?:ectory)?|codebase|repo(?:sitory)?|script|config|log)s?\b", re.I)),
    ("code_exec", re.compile(r"\b(?:run\s+(?:the\s+)?(?:tests?|build|script|command|npm|pytest|git|python|node)|execute|shell|terminal|deploy|commit|push|pull\s+request|fix\s+the\s+bug)\b", re.I)),
    ("mcp_skill", re.compile(r"\b(?:mcp|skill|plugin|tool|marketplace|install\s+|github\s+repo|connector|harness|orchestrator|workflow)\b", re.I)),
    ("comms", re.compile(r"\b(?:send\s+(?:an?\s+)?(?:email|message|slack|dm)|draft\s+(?:an?\s+)?email|check\s+(?:my\s+)?(?:email|inbox|calendar|schedule))\b", re.I)),
    ("memory_ops", re.compile(r"\b(?:remember\s+this|save\s+to\s+memory|recall\s+from|what\s+did\s+i\s+write)\b", re.I)),
)

_HIGH_RISK_SIGNALS = re.compile(
    r"\b(?:delete|remove|wipe|drop|destroy|send\s+(?:an?\s+)?(?:email|message|slack|dm)|"
    r"install\s+|uninstall|deploy|push\s+(?:to\s+)?(?:main|master|prod)|rm\s+-rf|"
    r"modify\s+(?:the\s+)?(?:file|config|env)|overwrite)\b",
    re.I,
)

_APPROVE_RE = re.compile(
    r"^\s*(?:yes|yeah|yep|yup|sure|ok(?:ay)?|go\s+ahead|confirm|confirmed|approve|approved|proceed|do\s+it|run\s+it|please\s+do|sounds\s+good)[\s\.,!]*$",
    re.IGNORECASE,
)
_DENY_RE = re.compile(
    r"^\s*(?:no|nope|nah|cancel|stop|abort|deny|denied|reject|don'?t(?:\s+do\s+it)?|never\s+mind|hold\s+off|wait)[\s\.,!]*$",
    re.IGNORECASE,
)

_INCOMPLETE_END_WORDS = frozenset(
    {
        "and",
        "but",
        "or",
        "so",
        "because",
        "if",
        "when",
        "while",
        "although",
        "though",
        "that",
        "which",
        "who",
        "where",
        "with",
        "without",
        "about",
        "from",
        "into",
        "onto",
        "over",
        "under",
        "between",
        "to",
        "for",
        "of",
        "in",
        "on",
        "at",
        "the",
        "a",
        "an",
        "my",
        "your",
        "like",
        "um",
        "uh",
        "well",
        "actually",
    }
)


@dataclass(frozen=True)
class IntentResult:
    route: IntentRoute
    confidence: float
    reason: str
    matched_signals: list[str] = field(default_factory=list)
    needs_approval: bool = False
    latency_ms: float = 0.0


def classify_intent(
    utterance: str,
    recent_turns: Sequence[dict[str, str]] | None = None,
    harness_mode: HarnessMode = "auto",
) -> IntentResult:
    """Classify utterance into fast_chat vs harness_action in <1ms (budget <100ms)."""
    started = time.perf_counter()
    text = (utterance or "").strip()
    mode = harness_mode if harness_mode in ("auto", "fast_only", "harness_always") else "auto"

    if mode == "fast_only":
        return IntentResult(
            route="fast_chat",
            confidence=1.0,
            reason="harness_mode=fast_only",
            latency_ms=(time.perf_counter() - started) * 1000.0,
        )

    if mode == "harness_always":
        return IntentResult(
            route="harness_action",
            confidence=1.0,
            reason="harness_mode=harness_always",
            needs_approval=bool(_HIGH_RISK_SIGNALS.search(text)),
            latency_ms=(time.perf_counter() - started) * 1000.0,
        )

    if not text or _FAST_CHAT_PATTERNS.match(text):
        return IntentResult(
            route="fast_chat",
            confidence=0.98,
            reason="greeting_or_acknowledgement",
            latency_ms=(time.perf_counter() - started) * 1000.0,
        )

    matched = [name for name, pat in _HARNESS_ACTION_SIGNALS if pat.search(text)]
    if matched:
        return IntentResult(
            route="harness_action",
            confidence=min(0.99, 0.78 + 0.07 * len(matched)),
            reason=f"action_signals:{','.join(matched)}",
            matched_signals=matched,
            needs_approval=bool(_HIGH_RISK_SIGNALS.search(text)),
            latency_ms=(time.perf_counter() - started) * 1000.0,
        )

    # Short conversational follow-ups stay fast unless previous turn explicitly ran a tool
    # and user asks to retry/continue that exact tool action.
    if recent_turns and re.match(r"^\s*(?:retry|run\s+that\s+again|do\s+that\s+again|try\s+again)\b", text, re.I):
        last_assistant = next((t for t in reversed(recent_turns) if t.get("role") == "assistant"), None)
        if last_assistant and last_assistant.get("route") == "harness_action":
            return IntentResult(
                route="harness_action",
                confidence=0.82,
                reason="retry_previous_harness_action",
                matched_signals=["retry"],
                latency_ms=(time.perf_counter() - started) * 1000.0,
            )

    return IntentResult(
        route="fast_chat",
        confidence=0.85,
        reason="conversational_default",
        latency_ms=(time.perf_counter() - started) * 1000.0,
    )


def detect_approval_response(utterance: str) -> bool | None:
    """Detect spoken yes/go-ahead vs no/cancel when a tool_approval_req is pending."""
    text = (utterance or "").strip()
    if not text:
        return None
    if _DENY_RE.match(text):
        return False
    if _APPROVE_RE.match(text):
        return True
    lower = text.lower()
    if any(phrase in lower for phrase in ("go ahead", "confirm that", "yes please", "approve it", "do it")):
        return True
    if any(phrase in lower for phrase in ("cancel that", "don't do", "do not run", "abort that", "stop that")):
        return False
    return None


def estimate_eot_pause_s(partial_text: str) -> float:
    """Semantic end-of-turn VAD pause tuning: 1.1s incomplete vs 0.55s complete."""
    text = (partial_text or "").strip()
    if not text:
        return 1.1
    if text.endswith(("...", "…", ",", ";", ":", "-", "—")):
        return 1.1
    if text.endswith(("?", "!", ".")):
        return 0.55
    last_word = re.findall(r"[A-Za-z']+", text)
    if last_word and last_word[-1].lower() in _INCOMPLETE_END_WORDS:
        return 1.1
    if len(text.split()) >= 4:
        return 0.55
    return 0.85
