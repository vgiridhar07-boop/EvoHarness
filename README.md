# EvoHarness

Self-evolving agentic harness combining **Harness2** (8 editable components), **Ponytail** engineering discipline, **AlphaEvolve** isolated Propose-Probe-Compose evolution, **Obsidian** persistent memory, **Playwright CDP** browser automation, **Firecrawl / GitHub** research, and **MCP** integration.

See [docs/HARNESS.md](docs/HARNESS.md) for the full architecture, security boundaries, and module reference.

## About

EvoHarness was built using Google's evolving-agent workflow for self-improving AI systems:

- **Google Evolving-Agent Architecture:** Built on concepts and reference workflows from [google-research/harness2](https://github.com/google-research/harness2) (8-component editable harness), [google-deepmind/alphaevolve](https://github.com/google-deepmind/alphaevolve), and [Google-Cloud-AI/alphaevolve-on-googlecloud](https://github.com/Google-Cloud-AI/alphaevolve-on-googlecloud) (isolated Propose–Probe–Compose evolution with human-approved promotion and rollback).
- **Skill Suites & Guidelines:** Integrates [Ponytail](https://github.com/DietrichGebert/ponytail), [Obsidian Skills](https://github.com/obsidianmd/obsidian-skills), [Superpowers](https://github.com/obra/superpowers), [Karpathy Guidelines](https://github.com/multica-ai/andrej-karpathy-skills), `untangle-codebase`, and [LifeOS](https://github.com/danielmiessler/LifeOS) (`97` reusable skills).
- **Local Control Surface:** Includes a local-only web UI (`http://127.0.0.1:3456`) with Lucide icons, tinted action buttons, nano micro-animations, chat history replay, token-generation loading states, a dedicated **Skills** browser, and a live **MCP Marketplace** with real server icons and security scanning.

## Requirements

- **Node.js** `>=22.0.0` (ESM, built-in `node --test`)
- **Git** (used for isolated worktree evolution and one-command rollback)
- Optional: **Google Chrome / Chromium** (for CDP browser attachment on port `9222`)
- Optional: **Obsidian** with the **Local REST API** plugin (falls back automatically to `./vault` on the filesystem)

## Provider-Agnostic LLM, Independent STT & TTS (Voice Agent)

EvoHarness uses a canonical `LLMRouter` (`src/llm-router.js`) over native Node.js 22 `fetch` with zero mandatory provider lock-in and decoupled voice pipelines:

- **5 First-Class LLM Providers** (hot-switchable anytime via API & LLM Keys UI or profiles):
  1. **Google Gemini (BYOK)** — first-class option, never required globally.
  2. **Anthropic (Claude)** — native `/v1/messages` REST adapter (top-level `system`, alternating-turn merging, `tool_use`/`tool_result` translation).
  3. **xAI (Grok)** — OpenAI-compatible (`https://api.x.ai/v1`).
  4. **Groq** — OpenAI-compatible (`https://api.groq.com/openai/v1`).
  5. **Open-Source / Custom OpenAI-Compatible** — editable `baseUrl` / `model` with optional empty API key for Ollama, vLLM, LM Studio, OpenRouter, Together, Fireworks, and DeepSeek.
- **Zero Extra STT Key Guarantee**: Voice STT is independent of the active LLM.
  - `auto` _(default)_: uses **Gemini Audio (BYOK)** automatically if a Gemini key is configured in EvoHarness's vault/env (even while chatting with Claude, Grok, Groq, or Open-Source), otherwise falls back seamlessly to **Browser Web Speech API** (zero-key).
  - Optional `groq`, `openai`, or `custom` (`/audio/transcriptions`) Whisper endpoints are only used when explicitly selected.
- **Zero-Key TTS Default**: **Edge TTS** (`edge_tts`) streams neural audio with tone presets (`calm_studio`, `crisp_assistant`, `energetic_partner`, `deep_analytical`) and `<50ms` barge-in cutoff across every LLM/STT combination.

Start both servers for full live voice:

```bash
# Terminal 1: EvoHarness Node.js UI & Bridge (http://127.0.0.1:3456)
node src/ui-server.js

# Terminal 2: FastAPI Streaming Voice Gateway (http://127.0.0.1:8001)
cd voice_gateway
.\.venv\Scripts\uvicorn.exe voice_gateway:app --host 0.0.0.0 --port 8001
```

## Installation & `.env` Setup

```bash
npm install
cp .env.example .env
```

`.env.example` defines the core environment variables (all LLM/STT keys are optional — configure BYOK keys in the UI encrypted vault or use Browser STT + Edge TTS + local Ollama with zero keys):

| Variable | Default / Example | Purpose |
| --- | --- | --- |
| `PONYTAIL_DEFAULT_MODE` | `full` | Default Ponytail discipline mode (`lite`, `full`, `ultra`, `off`) |
| `GITHUB_TOKEN` | _(empty)_ | GitHub REST API token for higher rate limits in `GitHubDiscovery` and `ResearchEngine` |
| `FIRECRAWL_API_KEY` | _(empty)_ | Firecrawl API key for primary web scraping/search (falls back honestly if unset) |
| `CHROME_CDP_URL` | `http://127.0.0.1:9222` | Chrome DevTools Protocol endpoint for `BrowserAgent` |
| `OBSIDIAN_VAULT_PATH` | `./vault` | Local filesystem vault root (also used as fallback when REST is unavailable) |
| `OBSIDIAN_REST_URL` | `http://127.0.0.1:27123` | Obsidian Local REST API base URL |
| `OBSIDIAN_REST_API_KEY` | _(empty)_ | Bearer token for Obsidian Local REST API |
| `VOICE_GATEWAY_URL` | `http://127.0.0.1:8001` | FastAPI streaming voice gateway base URL |

## Chrome CDP Launch (`--remote-debugging-port=9222`)

`BrowserAgent` (`src/browser-agent.js`) connects CDP-first via `chromium.connectOverCDP(CHROME_CDP_URL)`. Launch Chrome with remote debugging enabled before running browser-backed tasks:

- **Windows:**
  ```powershell
  "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="%TEMP%\chrome-cdp-9222"
  ```
- **macOS:**
  ```bash
  /Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --remote-debugging-port=9222 --user-data-dir="/tmp/chrome-cdp-9222"
  ```
- **Linux:**
  ```bash
  google-chrome --remote-debugging-port=9222 --user-data-dir="/tmp/chrome-cdp-9222"
  ```

If CDP is unreachable, `BrowserAgent` prints these instructions instead of silently launching a separate browser (managed Playwright fallback is only used when `{ allowManagedFallback: true }` is explicitly passed).

## Obsidian Vault Setup

`ObsidianMemory` (`src/obsidian-memory.js`) supports two backends with automatic fallback:

1. **Obsidian Local REST API (primary when configured):** Set `OBSIDIAN_REST_URL` (default `http://127.0.0.1:27123`) and `OBSIDIAN_REST_API_KEY` in `.env` with the Obsidian Local REST API plugin enabled.
2. **Local Filesystem Adapter (automatic fallback):** Uses `OBSIDIAN_VAULT_PATH` (default `./vault`).

The vault is initialized with 6 structured folders (`01-Tasks`, `02-Strategies`, `03-Skills`, `04-Telemetry`, `05-Evolution`, `06-Lessons`) and `.base` table views (`Tasks.base`, `Evolution.base`, `Lessons.base`). Notes use YAML frontmatter, `[[wikilinks]]`, callouts, secret redaction, and strict epistemic statuses (`unverified`, `verified`, `rejected`).

## CLI Usage

Run commands via `npm run harness -- <command>` or `node src/cli.js <command>`:

```bash
# Show manifest, registry, vault path, and audit event count
npm run harness -- status

# Run the full pipeline (plan -> discover -> research -> audit -> persist)
npm run harness -- run "Research international remote AI internships" --urls https://example.com --limit 5

# Discover and security-scan GitHub skills or MCP servers
npm run harness -- discover "mcp server" --limit 5

# Propose and probe an isolated evolution candidate
npm run harness -- evolve --file harness.config.json --candidate cand-001

# Promote an evolution candidate with human approval
npm run harness -- evolve --file harness.config.json --candidate cand-001 --approve-by vgiri --reason "Verified delta"

# Roll back an evolution candidate
npm run harness -- rollback cand-001 --file harness.config.json --reason "Revert test mutation"

# Run the 9-step end-to-end prototype demo
npm run demo
```

Common flags: `--ponytail <lite|full|ultra|off>`, `--discover <query>`, `--urls <u1,u2>`, `--limit <n>`, `--approve`, `--json`, `-h, --help`.

### One-Command Git Rollback

Promoted evolution changes can be rolled back in one command via the CLI or `git`:

```bash
npm run harness -- rollback <candidateId> --file <path> --reason "Rollback reason"
# or directly with git for a committed promotion:
git revert --no-edit <commitHash>
```

## Testing

```bash
npm test
```

Runs `node --test test/*.test.js`.
