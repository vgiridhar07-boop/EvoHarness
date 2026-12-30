# Harness Technical Reference

This document details the architecture, component manifest, Ponytail discipline, AlphaEvolve loop, Obsidian memory layer, browser CDP/research pipeline, and security boundaries of the Harness system.

---

## 1. Architecture Overview

Harness is structured around four cooperating pillars:

1. **Harness2 Manifest (`src/harness-manifest.js`, `harness.config.json`)** — Declarative, Zod-validated configuration of 8 editable components.
2. **Ponytail Discipline (`src/ponytail.js`)** — Minimalism-first engineering policy with a 7-step ladder, 4 modes (`lite`, `full`, `ultra`, `off`), and non-negotiable `PONYTAIL_NEVER_CUT` invariants.
3. **AlphaEvolve Loop (`src/evolution-engine.js`)** — Isolated Propose–Probe–Compose evolution in `runs/candidates/<candidateId>` (with optional `git worktree`), automated `node --test` probing, metric deltas, human promotion gate, and one-command `git` rollback.
4. **Obsidian Memory Layer (`src/obsidian-memory.js`)** — Dual-backend knowledge store (Obsidian Local REST API + `./vault` filesystem fallback) with 6 structured folders, `.base` views, and strict epistemic hygiene.

### Harness2: 8 Editable Components

Defined in `HARNESS_COMPONENT_NAMES` (`src/schemas.js`) and configured in `harness.config.json`:

| Component | Purpose | Primary Entries |
| --- | --- | --- |
| `systemPrompts` | Core system prompts and always-on instructions | `src/ponytail.js` |
| `guardrails` | Secret redaction, injection scanning, and approval gates | `src/security.js`, `src/approval-gate.js` |
| `memory` | Obsidian vault & REST memory persistence | `src/obsidian-memory.js` |
| `toolGuidance` | Tool selection guidance and research provider priority | `src/research-engine.js`, `src/browser-agent.js` |
| `subagents` | Role-specialized subagent definitions and allowlists | `planner`, `researcher`, `browser`, `memory`, `evolution`, `auditor` |
| `skills` | Installed Ponytail, Obsidian, and discovered GitHub skills | `src/skill-registry.js` |
| `scripts` | Execution, evolution, and verification scripts | `src/evolution-engine.js` |
| `plugins` | External MCP servers and plugin connectors | `src/mcp-client.js` |

Manifest helpers in `src/harness-manifest.js`: `createDefaultManifest()`, `loadManifest()`, `saveManifest()`, `validateManifest()`, and `diffManifests()`.

---

## 2. Ponytail Skill Wiring & 7-Step Ladder

`src/ponytail.js` wires installed `ponytail*` skills from `DEFAULT_PONYTAIL_SKILLS_DIR` (`C:\Users\vgiri\.gemini\config\skills`) via `loadInstalledPonytailSkills()` and exposes `getPonytailPolicy(mode)`.

### Modes (`PONYTAIL_MODES`)

Resolved via `resolvePonytailMode(explicitMode)` using `explicitMode || process.env.PONYTAIL_DEFAULT_MODE || 'full'`:

- **`lite`**: Build what was asked. Name the smaller option in one line and let the user pick.
- **`full`** _(default)_: The smallest complete change, a check where logic needs one, and a reply naming skipped work and risks.
- **`ultra`**: Also questions the request and pushes back before building on any part the need does not justify.
- **`off`**: Ponytail mode disabled.

### 7-Step Ladder (`PONYTAIL_LADDER`)

1. **Does it need to exist?** — Skip features, options, and flexibility nobody asked for.
2. **Already in this codebase?** — Reuse existing helpers, components, services, or patterns.
3. **Standard library or platform feature?** — Use Node/platform built-ins unless the project has its own.
4. **An installed dependency?** — Use an installed package; never add a dependency for a few lines.
5. **Can it be one readable line?** — One line a reader gets at a glance.
6. **Minimum code that works** — Smallest complete change with no speculative abstractions.
7. **Check & shortcut marker** — Leave one small test/assert for non-trivial logic; mark limits with `shortcut: <limit>, <when to upgrade>`.

### Never Cut (`PONYTAIL_NEVER_CUT`)

`AuditorAgent` (`src/auditor-agent.js`) enforces that Ponytail minimalism never compromises:
- Validation at trust boundaries
- Error handling that prevents data loss
- Security
- Accessibility
- Calibration real hardware needs
- Anything the user explicitly asked for

---

## 3. AlphaEvolve Isolated Evolution Loop

`EvolutionEngine` (`src/evolution-engine.js`) implements an isolated **Propose → Probe → Compose** cycle:

1. **Propose (`proposeCandidate`)**
   - Creates an isolated workspace at `runs/candidates/<candidateId>` (using `git worktree add --detach` when `useWorktree: true` and `HEAD` exists, or safe relative-path file copying).
   - Applies file mutations inside the isolated candidate directory without touching production files.
   - Records baseline `ExecutionMetrics` via `captureBaselineTrace()`.
2. **Probe (`probeCandidate`)**
   - Runs `node --test` (or a custom `testRunner`) inside `worktreePath`.
   - Computes `ExecutionMetrics` (`latencyMs`, `stepCount`, `toolErrors`, `auditScore`, `completionScore`) and `computeMetricDeltas()` against the baseline.
   - Scores the candidate with `scoreCandidate(candidate, rubric)` (checks `testPassed`, `minAuditScore`, and `minCompositeDelta`).
3. **Compose / Promote (`promoteCandidate`)**
   - Requires explicit human approval (`approval.approved === true` and `approval.approvedBy`).
   - Copies candidate files to `targetRoot`, stores pre-promotion backups/HEAD ref, and optionally creates a `git commit` (`evolution(<candidateId>): approved by <approvedBy>`).
   - Persists verified outcome notes to `05-Evolution/<candidateId>.md` and `06-Lessons/lesson-<candidateId>.md`.
4. **Rollback (`rollbackCandidate`)**
   - Reverts via `git revert --no-edit <commitHash>` when committed, `git checkout <prePromotionRef> -- <files>` when uncommitted with a git ref, or restores pre-promotion backups.
   - Updates evolution and lesson notes and logs `evolution_candidate_rolled_back` to `logs/audit.jsonl`.

---

## 4. Obsidian Memory Layer

`ObsidianMemory` (`src/obsidian-memory.js`) provides persistent, auditable memory with strict epistemic hygiene:

- **Backends**:
  - **Local REST API**: Connects to `OBSIDIAN_REST_URL` (`http://127.0.0.1:27123`) using Bearer auth (`OBSIDIAN_REST_API_KEY`).
  - **Filesystem Adapter**: Uses `OBSIDIAN_VAULT_PATH` (`./vault`) automatically when REST is not configured or unreachable.
- **Folder Structure (`VAULT_FOLDERS`)**:
  - `01-Tasks/` (includes `Tasks.base`)
  - `02-Strategies/`
  - `03-Skills/`
  - `04-Telemetry/`
  - `05-Evolution/` (includes `Evolution.base`)
  - `06-Lessons/` (includes `Lessons.base`)
- **Epistemic Hygiene (`EPISTEMIC_STATUSES`)**:
  - Notes default to `unverified`.
  - Promotion to `verified` requires `hasVerificationProof()` (either passing test + audit score `>= 0.7`, or explicit human approval).
  - Failed/blocked items are recorded as `rejected`.
- **Safety**: All note content is passed through `redactSecrets()` before writing, and `scanUntrustedInput()` flags prompt-injection patterns on read.

---

## 5. Installation, `.env`, Chrome CDP & CLI

### Exact `.env.example` Variables

```dotenv
PONYTAIL_DEFAULT_MODE=full
GITHUB_TOKEN=
FIRECRAWL_API_KEY=
CHROME_CDP_URL=http://127.0.0.1:9222
OBSIDIAN_VAULT_PATH=./vault
OBSIDIAN_REST_URL=http://127.0.0.1:27123
OBSIDIAN_REST_API_KEY=
VOICE_GATEWAY_URL=http://127.0.0.1:8001
```

## Provider-Agnostic LLM Router & Voice Bridge

- **`src/llm-router.js`**: Canonical `LLMProvider` / `LLMRouter` over native Node.js 22 `fetch` supporting **Google Gemini (BYOK)**, **Anthropic (Claude `/v1/messages`)**, **xAI (Grok)**, **Groq**, and **Open-Source / Custom OpenAI-compatible** (keyless local Ollama/vLLM/LM Studio supported). Normalizes roles (`system`, `user`, `assistant`, `tool`), translates tool/MCP JSON schemas, falls back to structured JSON tool invocation when `capabilities.tools === false`, validates only the active provider's key, and propagates `AbortSignal` everywhere.
- **`src/voice-bridge.js`**:
  - `GET /api/voice/config` & `POST /api/voice/config`: Independent `llm`, `stt` (`auto|gemini|browser|groq|openai|custom`), and `tts` (`edge_tts|openai|cartesia|elevenlabs|deepgram`) configuration stored in `models.config.json`. Never leaks raw keys; `auto` resolves `gemini` if a Gemini BYOK key exists, otherwise zero-key `browser` STT (`requiresExtraKey: false`).
  - `POST /api/voice/stt-transcribe`: Reuses EvoHarness's BYOK Gemini key for audio transcription (or optional explicit Groq/OpenAI/Custom Whisper).
  - `POST /api/voice/chat-stream` & `POST /api/harness/stream`: Route through `LLMRouter` with SSE streaming and disconnect abort cleanup.
  - `POST /api/memory/recall` (`<200ms` cached vault index) & `POST /api/memory/flush` (redacted timestamped session notes under `04-Telemetry/voice-sessions/`).
  - `POST /api/harness/approval`: Resolves paused high-risk `tool_approval_req` actions from voice or UI.

### Chrome CDP Launch (`--remote-debugging-port=9222`)

`BrowserAgent` (`src/browser-agent.js`) attaches to an existing Chrome instance via `chromium.connectOverCDP(CHROME_CDP_URL)`:

- **Windows**: `"C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="%TEMP%\chrome-cdp-9222"`
- **macOS**: `/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --remote-debugging-port=9222 --user-data-dir="/tmp/chrome-cdp-9222"`
- **Linux**: `google-chrome --remote-debugging-port=9222 --user-data-dir="/tmp/chrome-cdp-9222"`

`BrowserAgent` also enforces:
- Multi-tab tracking and clean HTML-to-Markdown / accessibility snapshots scanned by `scanUntrustedInput()`.
- Sandboxed `downloads/` and `screenshots/` directories.
- Pause-for-human-takeover on CAPTCHA / auth walls (`onHumanTakeover`).
- Confirmation gate on consequential actions (`submit`, `delete`, `purchase`, `pay`, `checkout`, `transfer`, `confirm`, `publish`, `deploy`, `destroy`).

### CLI Commands (`src/cli.js` & `package.json`)

| Command | Description |
| --- | --- |
| `npm run harness -- status` | Print manifest version, Ponytail mode, skill/tool counts, vault path, and audit event count |
| `npm run harness -- run <objective>` | Execute `HarnessOrchestrator.run()` (plan, discover, research, audit, persist) |
| `npm run harness -- discover <query>` | Search and security-scan GitHub skills/MCP servers via `GitHubDiscovery` |
| `npm run harness -- evolve --file <path>` | Propose and probe an isolated candidate; pass `--approve-by <name>` to promote |
| `npm run harness -- rollback <id>` | Roll back a candidate via `git revert`, `git checkout`, or backup restoration |
| `npm run demo` | Run `src/demo-e2e.js` (9-step end-to-end prototype demo) |

---

## 6. Security Boundaries (`src/security.js` & `src/approval-gate.js`)

1. **Secret Redaction (`redactSecrets`)**: Strips `Bearer`/`Basic` headers, `Cookie`/`Set-Cookie`, GitHub/Firecrawl/OpenAI/Anthropic/Google/Slack tokens, query-string secrets, and active `ENV_SECRET_KEYS` (`GITHUB_TOKEN`, `FIRECRAWL_API_KEY`, `OBSIDIAN_REST_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`) before any log, note, or audit entry is written.
2. **Untrusted Input Scanning (`scanUntrustedInput`)**: Detects prompt-injection phrases and dangerous shell hooks (`curl|sh`, encoded PowerShell, `rm -rf /`, `child_process`, `eval(`) across web pages, GitHub READMEs, MCP responses, and vault reads.
3. **Role-Based Tool Allowlists (`ROLE_TOOL_ALLOWLISTS`, `assertToolAllowed`)**:
   - `coordinator`: `['*']`
   - `planner`: `['skill_registry', 'obsidian_read', 'github_search', 'security_scan', 'task_plan']`
   - `researcher`: `['firecrawl', 'github_api', 'playwright_read', 'mcp_call', 'security_scan']`
   - `browser`: `['playwright_cdp', 'playwright_navigate', 'playwright_snapshot', 'playwright_action', 'playwright_screenshot']`
   - `memory`: `['obsidian_read', 'obsidian_write', 'obsidian_rest', 'obsidian_fs']`
   - `evolution`: `['worktree_create', 'test_runner', 'evaluator', 'git_diff', 'git_rollback']`
   - `auditor`: `['read_file', 'security_scan', 'ponytail_audit', 'obsidian_read']`
   - `readonly`: `['read_file', 'obsidian_read', 'security_scan']`
4. **Approval Gate (`src/approval-gate.js`)**: Enforces explicit approval before gated actions (`install_skill`, `connect_mcp`, `promote_evolution`, `browser_consequential_action`, `git_push`) and logs redacted decisions to `logs/audit.jsonl`.
5. **Audit Trail (`logAuditEvent`, `readAuditLog`)**: Appends redacted JSONL events to `logs/audit.jsonl`.
