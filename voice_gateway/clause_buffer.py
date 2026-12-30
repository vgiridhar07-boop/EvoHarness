"""Spoken-first clause buffer with Markdown, code block, table, and URL extraction."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import urlparse

_HARD_PUNCT = frozenset({".", "!", "?", ";", ":", "\n"})
_ABBREVIATIONS = frozenset(
    {"mr.", "mrs.", "ms.", "dr.", "prof.", "sr.", "jr.", "vs.", "etc.", "e.g.", "i.e.", "u.s."}
)

_URL_RE = re.compile(r"https?://[^\s\)\]\>\"']+")
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://[^\s\)]+)\)")
_INLINE_CODE_RE = re.compile(r"`([^`]+)`")
_BOLD_ITALIC_RE = re.compile(r"(\*{1,3}|_{1,3})(.+?)\1")
_HEADING_RE = re.compile(r"^\s{0,3}#{1,6}\s+", re.MULTILINE)
_BULLET_RE = re.compile(r"^\s*[-*+]\s+", re.MULTILINE)
_NUMBERED_RE = re.compile(r"^\s*\d+\.\s+", re.MULTILINE)
_TABLE_SEP_RE = re.compile(r"^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$")


def _clean_domain(url: str) -> str:
    try:
        host = urlparse(url).netloc or url
        return host.removeprefix("www.")
    except ValueError:
        return "that link"


def _clean_spoken_text(text: str) -> str:
    """Strip Markdown syntax into natural spoken prose."""
    out = _HEADING_RE.sub("", text)
    out = re.sub(r"^\s*>\s*", "", out, flags=re.MULTILINE)
    out = re.sub(r"^\s*[-*_]{3,}\s*$", "", out, flags=re.MULTILINE)
    out = _BULLET_RE.sub("", out)
    out = _NUMBERED_RE.sub("", out)
    out = _INLINE_CODE_RE.sub(r"\1", out)
    out = _BOLD_ITALIC_RE.sub(r"\2", out)
    out = _URL_RE.sub(lambda m: _clean_domain(m.group(0)), out)
    out = out.replace("**", "").replace("__", "").replace("`", "").replace("*", "")
    out = re.sub(r"\s+", " ", out).strip()
    return out


def _looks_like_table(lines: list[str]) -> bool:
    if len(lines) < 2:
        return False
    return "|" in lines[0] and bool(_TABLE_SEP_RE.match(lines[1]))


def _parse_table(lines: list[str]) -> tuple[list[str], list[list[str]]]:
    def split_row(line: str) -> list[str]:
        stripped = line.strip().strip("|")
        return [cell.strip() for cell in stripped.split("|")]

    headers = split_row(lines[0])
    rows = [split_row(line) for line in lines[2:] if line.strip() and "|" in line]
    return headers, rows


def _is_sentence_boundary(buf: str, idx: int) -> bool:
    ch = buf[idx]
    if ch not in _HARD_PUNCT:
        if ch == ",":
            word_count = len(buf[: idx + 1].split())
            return word_count >= 8
        return False

    if ch == "\n":
        return True

    if ch == ".":
        # Avoid splitting decimal numbers like 3.14 or versions like 1.2.3
        prev_ch = buf[idx - 1] if idx > 0 else ""
        next_ch = buf[idx + 1] if idx + 1 < len(buf) else ""
        if prev_ch.isdigit() and next_ch.isdigit():
            return False
        # Avoid splitting ellipses
        if prev_ch == "." or next_ch == ".":
            return False
        # Avoid splitting common abbreviations
        token_match = re.search(r"([A-Za-z.]+)$", buf[: idx + 1])
        if token_match and token_match.group(1).lower() in _ABBREVIATIONS:
            return False
        # Wait if there is a following non-whitespace char that isn't a space/quote/paren/newline
        if next_ch and next_ch not in (" ", "\t", "\n", "\r", '"', "'", ")", "]"):
            return False

    if ch == ":":
        next_ch = buf[idx + 1] if idx + 1 < len(buf) else ""
        # Avoid splitting times like 10:30 or URL schemes like https://
        if next_ch.isdigit() or buf[idx : idx + 3] == "://":
            return False
        if not next_ch and buf[: idx + 1].lower().endswith(("http:", "https:")):
            return False

    return True


@dataclass
class ClauseBuffer:
    """Accumulates streamed LLM tokens and emits speakable clauses + rich cards.

    Flushes clauses on `.`, `!`, `?`, `;`, `:`, `\\n`, or `,` when >= 10 words.
    Call `flush_remaining()` unconditionally when the stream emits `[DONE]`.
    """

    comma_min_words: int = 10
    _raw_buf: str = ""
    _in_code_block: bool = False
    _code_lang: str = ""
    _code_lines: list[str] = field(default_factory=list)
    _pending_table_lines: list[str] = field(default_factory=list)
    _pending_cards: list[dict[str, object]] = field(default_factory=list)
    _code_announced: bool = False

    def reset(self) -> None:
        self._raw_buf = ""
        self._in_code_block = False
        self._code_lang = ""
        self._code_lines.clear()
        self._pending_table_lines.clear()
        self._pending_cards.clear()
        self._code_announced = False

    def drain_cards(self) -> list[dict[str, object]]:
        if not self._pending_cards:
            return []
        cards = list(self._pending_cards)
        self._pending_cards.clear()
        return cards

    def feed(self, delta: str) -> tuple[list[str], list[dict[str, object]]]:
        """Push streamed text delta and return (spoken_clauses, rich_cards)."""
        clauses = self.push(delta)
        return clauses, self.drain_cards()

    def push(self, delta: str) -> list[str]:
        """Push streamed text delta and return newly completed spoken clauses."""
        if not delta:
            return []
        self._raw_buf += delta
        return self._process(final=False)

    def flush_remaining(self) -> list[str]:
        """Flush any buffered text, open code block, or pending table at [DONE]."""
        return self._process(final=True)

    def _emit_code_card(self) -> None:
        code = "\n".join(self._code_lines).strip("\n")
        lang = self._code_lang or "text"
        self._pending_cards.append(
            {
                "card_type": "code",
                "title": f"{lang.capitalize()} snippet" if lang != "text" else "Code snippet",
                "payload": {"language": lang, "code": code},
            }
        )
        self._code_lines.clear()
        self._code_lang = ""
        self._code_announced = False

    def _emit_table_card(self, lines: list[str]) -> str:
        headers, rows = _parse_table(lines)
        self._pending_cards.append(
            {
                "card_type": "table",
                "title": "Table",
                "payload": {"headers": headers, "rows": rows},
            }
        )
        return "I put the table on screen."

    def _sanitize_urls_and_links(self, text: str) -> str:
        def replace_md_link(match: re.Match[str]) -> str:
            label = match.group(1).strip()
            url = match.group(2).strip().rstrip(".,;:")
            self._pending_cards.append(
                {
                    "card_type": "link",
                    "title": label or _clean_domain(url),
                    "payload": {"url": url, "domain": _clean_domain(url), "label": label},
                }
            )
            return label or _clean_domain(url)

        out = _MD_LINK_RE.sub(replace_md_link, text)

        def replace_raw_url(match: re.Match[str]) -> str:
            raw = match.group(0)
            trailing = ""
            while raw and raw[-1] in ".,;:!?)":
                trailing = raw[-1] + trailing
                raw = raw[:-1]
            domain = _clean_domain(raw)
            self._pending_cards.append(
                {
                    "card_type": "link",
                    "title": domain,
                    "payload": {"url": raw, "domain": domain, "label": domain},
                }
            )
            return f"the link to {domain}{trailing}"

        out = _URL_RE.sub(replace_raw_url, out)
        return out

    def _extract_tables_from_text(self, text: str, *, final: bool) -> tuple[str, list[str]]:
        """Extract contiguous Markdown tables into rich cards."""
        if "|" not in text and not self._pending_table_lines:
            return text, []

        clauses: list[str] = []
        lines = text.splitlines(keepends=True)
        prose_parts: list[str] = []

        for line in lines:
            stripped = line.strip()
            is_complete_line = line.endswith("\n") or final
            if not is_complete_line and stripped.startswith("|"):
                # Wait for newline so we can verify whether a table starts.
                self._raw_buf = line + self._raw_buf
                break

            if self._pending_table_lines:
                if stripped.startswith("|") or ("|" in stripped and stripped):
                    self._pending_table_lines.append(stripped)
                    continue
                if _looks_like_table(self._pending_table_lines):
                    clauses.append(self._emit_table_card(self._pending_table_lines))
                else:
                    prose_parts.extend(f"{ln}\n" for ln in self._pending_table_lines)
                self._pending_table_lines.clear()

            if stripped.startswith("|"):
                self._pending_table_lines.append(stripped)
                continue

            prose_parts.append(line)

        if final and self._pending_table_lines:
            if _looks_like_table(self._pending_table_lines):
                clauses.append(self._emit_table_card(self._pending_table_lines))
            else:
                prose_parts.extend(f"{ln}\n" for ln in self._pending_table_lines)
            self._pending_table_lines.clear()

        return "".join(prose_parts), clauses

    def _emit_prose_clauses(self, text: str, *, final: bool) -> tuple[list[str], str]:
        clauses: list[str] = []
        buf = text
        start = 0
        i = 0
        while i < len(buf):
            ch = buf[i]
            if ch in _HARD_PUNCT or (ch == "," and len(buf[start : i + 1].split()) >= self.comma_min_words):
                if _is_sentence_boundary(buf, i):
                    segment = buf[start : i + 1]
                    # Hold unclosed Markdown link or trailing URL until whitespace/newline/final.
                    if not final:
                        last_open_md = segment.rfind("](")
                        if last_open_md != -1 and ")" not in segment[last_open_md:]:
                            break
                        if "http://" in segment or "https://" in segment:
                            last_http = max(segment.rfind("http://"), segment.rfind("https://"))
                            tail = segment[last_http:]
                            if " " not in tail and "\n" not in tail and ")" not in tail:
                                if ch != "\n":
                                    break
                    cleaned = _clean_spoken_text(self._sanitize_urls_and_links(segment))
                    if cleaned and re.search(r"[A-Za-z0-9]", cleaned):
                        clauses.append(cleaned)
                    start = i + 1
            i += 1

        remainder = buf[start:]
        if final and remainder.strip():
            cleaned = _clean_spoken_text(self._sanitize_urls_and_links(remainder))
            if cleaned and re.search(r"[A-Za-z0-9]", cleaned):
                clauses.append(cleaned)
            remainder = ""
        return clauses, remainder

    def _process(self, *, final: bool) -> list[str]:
        out: list[str] = []

        while self._raw_buf or (final and (self._in_code_block or self._pending_table_lines)):
            if self._in_code_block:
                fence_idx = self._raw_buf.find("```")
                if fence_idx == -1:
                    if final:
                        self._code_lines.append(self._raw_buf)
                        self._raw_buf = ""
                        self._emit_code_card()
                        self._in_code_block = False
                        break
                    # Wait for closing fence, buffering lines safely
                    if "\n" in self._raw_buf:
                        head, tail = self._raw_buf.rsplit("\n", 1)
                        self._code_lines.append(head)
                        self._raw_buf = tail
                    break
                self._code_lines.append(self._raw_buf[:fence_idx])
                self._raw_buf = self._raw_buf[fence_idx + 3 :]
                if self._raw_buf.startswith("\n"):
                    self._raw_buf = self._raw_buf[1:]
                self._emit_code_card()
                self._in_code_block = False
                continue

            fence_idx = self._raw_buf.find("```")
            if fence_idx != -1:
                before = self._raw_buf[:fence_idx]
                after = self._raw_buf[fence_idx + 3 :]
                # Wait for newline after opening fence so we capture the language identifier.
                nl_idx = after.find("\n")
                if nl_idx == -1 and not final:
                    if before:
                        prose, tbl_clauses = self._extract_tables_from_text(before, final=False)
                        out.extend(tbl_clauses)
                        c_list, rem = self._emit_prose_clauses(prose, final=False)
                        out.extend(c_list)
                        self._raw_buf = rem + "```" + after
                    break
                if before:
                    prose, tbl_clauses = self._extract_tables_from_text(before, final=True)
                    out.extend(tbl_clauses)
                    c_list, _ = self._emit_prose_clauses(prose, final=True)
                    out.extend(c_list)
                if nl_idx != -1:
                    self._code_lang = after[:nl_idx].strip().split()[0] if after[:nl_idx].strip() else "text"
                    self._raw_buf = after[nl_idx + 1 :]
                else:
                    self._code_lang = after.strip() or "text"
                    self._raw_buf = ""
                self._in_code_block = True
                if not self._code_announced:
                    lang_label = self._code_lang if self._code_lang != "text" else "code"
                    out.append(f"I put the {lang_label} snippet on screen.")
                    self._code_announced = True
                continue

            # Partial trailing backticks at chunk edge: hold them briefly until next chunk
            if not final and self._raw_buf.endswith(("`", "``")):
                stripped_len = len(self._raw_buf) - len(self._raw_buf.rstrip("`"))
                if stripped_len < 3:
                    safe = self._raw_buf[:-stripped_len]
                    held = self._raw_buf[-stripped_len:]
                    if safe:
                        self._raw_buf = ""
                        prose, tbl_clauses = self._extract_tables_from_text(safe, final=False)
                        out.extend(tbl_clauses)
                        c_list, rem = self._emit_prose_clauses(prose, final=False)
                        out.extend(c_list)
                        self._raw_buf = rem + held + self._raw_buf
                    break

            chunk = self._raw_buf
            self._raw_buf = ""
            # Hold a line that might start a table until newline
            prose, tbl_clauses = self._extract_tables_from_text(chunk, final=final)
            out.extend(tbl_clauses)
            c_list, rem = self._emit_prose_clauses(prose, final=final)
            out.extend(c_list)
            if rem and not final:
                self._raw_buf = rem + self._raw_buf
            break

        return [c for c in out if c]
