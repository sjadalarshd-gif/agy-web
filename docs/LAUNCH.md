# Community Launch Strategy & Drafts

> All drafts below are ready to review and copy. Nothing has been posted externally.

## GitHub Metadata (Already Configured)
- **Repository:** `https://github.com/sjadalarshd-gif/agy-web`
- **Description:** Every coding agent, one interface — mobile-first web UI & Kotlin Android app for ACP coding agents (Antigravity, OpenCode, Gemini CLI, Claude Code, Codex, Qwen, Goose, Kimi)
- **Topics:** `acp`, `android`, `antigravity`, `coding-agent`, `kotlin`, `mcp`, `opencode`, `termux`, `web-ui`
- **Social Preview:** Upload `assets/branding/github-social-preview.png` (1280×640) in **Repository Settings → General → Social preview**.

---

## Launch Priority Order

1. **`r/selfhosted`** — Best immediate fit (Docker, local-first security model, PTYs, Android APK).
2. **`r/LocalLLaMA`** — Strong fit for OpenCode + local llama.cpp / Ollama / Goose multi-provider users.
3. **Hacker News (`Show HN`)** — Technical deep-dive on ACP over stdio, shared reducer, zero-build ES modules, and Kotlin WebView bridge.
4. **`r/commandline` & `r/androidapps`** — Targeted CLI & Android companion audiences.
5. **Product Hunt** — Broader developer-tool discovery once initial GitHub feedback is incorporated.
6. **Open Source Directories** — `Obtainium`, `IzzyOnDroid`, `awesome-selfhosted`, `awesome-mcp-clients`, `AlternativeTo`.

## Media & Links to Attach per Post

| Platform | Primary Link | Media to Attach |
| --- | --- | --- |
| `r/selfhosted` | `https://github.com/sjadalarshd-gif/agy-web` | `assets/branding/demo-tour.gif` or `assets/screenshots/home.png` + `session.png` |
| `r/LocalLLaMA` | `https://github.com/sjadalarshd-gif/agy-web` | `assets/screenshots/agents.png` + `assets/screenshots/session.png` |
| `Show HN` | `https://github.com/sjadalarshd-gif/agy-web` | Text-only (HN format) |
| `r/commandline` | `https://github.com/sjadalarshd-gif/agy-web` | `assets/branding/demo-tour.gif` |
| `r/androidapps` | `https://github.com/sjadalarshd-gif/agy-web/releases/tag/v2.0.0` | `assets/screenshots/mobile.png` |
| `Product Hunt` | `https://sjadalarshd-gif.github.io/agy-web/` | `assets/branding/github-social-preview.png`, `demo-tour.gif`, `home.png`, `session.png`, `mobile.png` |

---

## 1. Hacker News (`Show HN`)

**Title:**
`Show HN: agy-web – One web UI and Android app for ACP coding agents`

**Text:**
Hi HN, I built `agy-web`, a zero-build web interface and native Kotlin Android companion for coding agents that speak the Agent Client Protocol (ACP) over stdio (Antigravity, OpenCode, Gemini CLI, Claude Code, Codex, Qwen Code, Goose, Kimi, or custom CLIs).

Why I built it: I wanted to run and review coding agent sessions from both desktop browsers and my phone (including Termux) without juggling separate terminal UIs, model pickers, or MCP configs for each CLI.

How it works:
- A Node.js server (`server/index.js`) spawns enabled ACP agents lazily over stdio JSON-RPC and streams updates to clients over SSE.
- A shared reducer (`public/js/reducer.js`) folds ACP updates into session state on both server and browser.
- Pre-edit snapshots capture file contents before edit tools run so you can inspect diffs and revert per edit, per file, or per session.
- Shared MCP servers (Context7, DeepWiki, GitHub, stdio/HTTP/SSE) can be toggled once and injected into new/loaded sessions for all agents.
- Real PTY terminals run via `xterm.js` + WebSockets + `server/pty-bridge.py`.
- The Android app (`android/`) bundles the vanilla ES-module UI in a WebView with a Kotlin bridge for notifications, haptics, wake-lock, Save-As exports, and Termux server launch.

Note on security: `agy-web` gives agents and terminals host-level shell/file access, so it binds to `127.0.0.1` by default and requires authentication for network use (see `SECURITY.md`).

Repo & APK: https://github.com/sjadalarshd-gif/agy-web

---

## 2. Reddit

### `r/LocalLLaMA`
**Title:** `agy-web: A single web UI & Android app for OpenCode, Goose, Qwen, Gemini, and custom ACP coding agents`

**Body:**
If you use multiple terminal coding agents (like OpenCode with local llama.cpp/Ollama models, Goose, Qwen Code, or Gemini CLI), I built `agy-web` to manage them from one browser UI or Android phone.

What it actually does:
- Speaks the Agent Client Protocol (ACP) over stdio and renders each agent's `configOptions` dynamically (provider switcher, grouped model picker, thinking/effort levels, modes).
- Starts agents lazily so it stays light on low-RAM devices.
- Injects shared MCP servers into any agent's sessions while keeping secrets on the server.
- Takes pre-edit file snapshots so you can review diffs and revert changes from the browser.
- Includes a Kotlin Android APK (`v2.0.0`) that connects to Termux on the same phone or a remote server on your LAN/Tailscale.

MIT licensed, zero build step for the web UI: https://github.com/sjadalarshd-gif/agy-web

### `r/selfhosted`
**Title:** `agy-web (MIT) – Self-hosted web UI for ACP coding agents with Docker, PTY terminals, and an Android companion`

**Body:**
Sharing `agy-web`, a self-hosted web interface for coding agents that speak the Agent Client Protocol (ACP), such as OpenCode, Goose, Gemini CLI, Claude Code, Codex, and Qwen Code.

Key details for self-hosters:
- Runs via Node.js (`>=18`) or the included `Dockerfile` / `docker-compose.yml` (unprivileged `node` user, `/home/node` & `/workspace` volumes, `/api/health` endpoint).
- Built-in HMAC token auth, `HttpOnly` cookies, IP rate-limiting (10 tries / 10 min), `--trust-proxy` for Caddy/nginx, and optional direct TLS.
- Includes real `xterm.js` PTY terminals, file browser/editor, diff snapshots, and a native Kotlin Android app.
- Because it exposes shell and file access, it binds to `127.0.0.1` by default and is meant for local, VPN (Tailscale/WireGuard), or HTTPS-protected reverse-proxy setups (`SECURITY.md` covers the threat model).

GitHub: https://github.com/sjadalarshd-gif/agy-web

### `r/commandline`
**Title:** `agy-web: Browser & Android frontend for ACP-compatible coding CLIs (OpenCode, Goose, Gemini, Claude, Codex)`

**Body:**
I wrote a lightweight web frontend for coding CLIs that support the Agent Client Protocol (ACP) over stdio. Instead of switching between different TUI layouts, `agy-web` gives them a shared timeline, `@` file mentions, `!` inline shell commands, `xterm.js` PTY tabs, diff snapshots/revert, and shared MCP servers.

It's plain Node.js + vanilla ES modules (tested on Linux and Android Termux). Happy to hear feedback on the ACP integration or CLI launcher (`./bin/agy-web`):
https://github.com/sjadalarshd-gif/agy-web

### `r/androidapps`
**Title:** `[DEV] agy-web (Open Source, MIT) – Native Kotlin companion app to control AI coding agents from your phone or Termux`

**Body:**
I built **agy-web**, a free, open-source (MIT) Kotlin Android app + self-hosted server for running coding agents (OpenCode, Antigravity, Gemini CLI, Qwen, Goose, etc.) from your phone.

- Connects to `agy-web` running locally in Termux (with a one-tap start button and `agy-web app` deep-link pairing) or on a remote PC/server over LAN/HTTPS.
- Native notifications, haptics, wake-lock while agents run, share-text-to-prompt, and Save-As exports.
- Signed APK (`v2.0.0`) is available on GitHub Releases (also Obtainium-compatible):
  https://github.com/sjadalarshd-gif/agy-web/releases/tag/v2.0.0

---

## 3. Product Hunt

- **Tagline:** Every coding agent, one web & Android interface
- **Description:**
  `agy-web` unifies terminal coding agents that speak the Agent Client Protocol (ACP) — Antigravity, OpenCode, Gemini CLI, Claude Code, Codex, Qwen Code, Goose, and Kimi — into a single fast web UI and native Kotlin Android app. Manage multi-agent sessions, switch models & providers dynamically, share MCP servers across all agents, inspect pre-edit diffs, and open real PTY terminals from anywhere.
- **Topics:** Developer Tools, Open Source, Artificial Intelligence, Android

---

## 4. Open Source Directories (Submission Targets)

- **Obtainium** (works immediately with GitHub Releases `v2.0.0`)
- **IzzyOnDroid** (Fastlane metadata prepared in `fastlane/metadata/android/en-US/`)
- **awesome-selfhosted / awesome-mcp-clients** (PRs referencing `https://github.com/sjadalarshd-gif/agy-web`)
- **AlternativeTo** (open-source self-hosted coding agent web UI)
