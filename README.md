<p align="center">
  <img src="assets/branding/logo-readme.png" alt="agy-web logo" width="240" />
</p>

<h1 align="center">agy-web</h1>

<p align="center">
  <strong>Every coding agent, one interface.</strong><br />
  A lightweight, mobile-first web UI &amp; native Kotlin Android app for any coding agent that speaks the
  <a href="https://agentclientprotocol.com">Agent Client Protocol (ACP)</a>.
</p>

<p align="center">
  <a href="https://github.com/sjadalarshd-gif/agy-web/actions/workflows/ci.yml"><img src="https://github.com/sjadalarshd-gif/agy-web/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/sjadalarshd-gif/agy-web/releases"><img src="https://img.shields.io/github/v/release/sjadalarshd-gif/agy-web?label=release" alt="Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg" alt="Node >= 18" />
  <img src="https://img.shields.io/badge/Android-Kotlin-7f52ff.svg" alt="Android Kotlin" />
</p>

<p align="center">
  <a href="https://sjadalarshd-gif.github.io/agy-web/">Website</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#supported-coding-agents">Agents</a> ·
  <a href="#android-app-kotlin">Android APK</a> ·
  <a href="docs/DEPLOY.md">Deploy</a> ·
  <a href="SECURITY.md">Security</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="https://github.com/sjadalarshd-gif/agy-web/issues">Issues</a>
</p>

---

## Why agy-web?

Terminal-based coding agents are powerful, but using them across multiple tools and devices has friction:
- **Fragmented workflows:** Switching between `agy`, `opencode`, `gemini`, `claude`, `codex`, `qwen`, `goose`, or `kimi` means separate terminals, separate session histories, and separate MCP configurations.
- **Hard to use on mobile:** Rich markdown, diffs, file trees, and interactive approvals are cramped in a raw phone terminal.
- **No unified safety net:** Reviewing or reverting edits across different agents usually requires manual `git` cleanup.

`agy-web` solves this by driving any ACP-compatible CLI over `stdio` JSON-RPC and exposing a single, zero-build browser UI (and native Android app) with unified sessions, shared MCP extensions, automatic pre-edit snapshots, and real PTY terminals.

<p align="center">
  <img src="assets/branding/demo-tour.gif" alt="agy-web walkthrough" width="820" />
</p>

---

## Screenshots

<table>
  <tr>
    <td align="center" width="50%">
      <img src="assets/screenshots/home.png" alt="Home and multi-agent launcher" /><br />
      <sub><strong>Home &amp; Multi-Agent Launcher</strong></sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/screenshots/session.png" alt="Live session view" /><br />
      <sub><strong>Session Timeline &amp; Dynamic Model/Mode Pills</strong></sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="assets/screenshots/agents.png" alt="Agents settings" /><br />
      <sub><strong>Settings → Agents (Built-in &amp; Custom ACP)</strong></sub>
    </td>
    <td align="center" width="50%">
      <img src="assets/screenshots/extensions.png" alt="Shared MCP extensions" /><br />
      <sub><strong>Shared MCP Extensions Across All Agents</strong></sub>
    </td>
  </tr>
</table>

<details>
  <summary>Mobile &amp; Android view</summary>
  <p align="center">
    <img src="assets/screenshots/mobile.png" alt="Mobile responsive view" width="320" />
  </p>
</details>

---

## Supported Coding Agents

Any CLI that speaks **ACP over stdio** works out of the box. Built-in presets:

| Agent | Command | Providers & Models |
| --- | --- | --- |
| **Antigravity** (`agy`) | `agy acp` | Gemini, Claude, GPT models of your plan |
| **OpenCode** | `opencode acp` | 75+ providers — Anthropic, OpenAI, Google, Groq, OpenRouter, Hugging Face, local llama.cpp / Ollama |
| **Gemini CLI** | `gemini --experimental-acp` | Gemini |
| **Claude Code** | `claude-code-acp` | Claude |
| **Codex** | `codex-acp` | OpenAI |
| **Qwen Code** | `qwen --acp` | OpenAI-compatible endpoints |
| **Goose** | `goose acp` | 30+ providers (switchable per session) |
| **Kimi Code** | `kimi acp` | Moonshot |
| **Custom** | Any ACP CLI | Your own command, args, and environment variables |

Agents start lazily on demand so memory stays low on phones and small VPS instances.

---

## Quick Start

### 1. From Source (Linux / macOS / Termux)

```bash
git clone https://github.com/sjadalarshd-gif/agy-web.git
cd agy-web
npm install
./bin/agy-web start                      # background; prints URL with generated password
```

Open `http://127.0.0.1:4097/?key=<password>` once — an `HttpOnly` cookie keeps you signed in.
The generated password is stored in `~/.local/share/agy-web/config.json`.

### 2. Docker (Prebuilt Multi-Arch Image on GHCR)

```bash
docker pull ghcr.io/sjadalarshd-gif/agy-web:latest
docker run -d --name agy-web \
  -p 127.0.0.1:4097:4097 \
  -e AGY_WEB_PASSWORD=change-me \
  -v agyweb-home:/home/node \
  -v "$PWD:/workspace" \
  ghcr.io/sjadalarshd-gif/agy-web:latest
```

Or build locally with Docker Compose:

```bash
echo "AGY_WEB_PASSWORD=$(openssl rand -base64 24)" > .env
docker compose up -d
```

### Launcher Commands

```bash
./bin/agy-web start | stop | restart | status | logs | password
./bin/agy-web serve --hostname 0.0.0.0   # foreground, reachable on your LAN
./bin/agy-web open                       # start (if needed) and open in browser (Termux)
./bin/agy-web app                        # pair & open the Android app already signed in
```

---

## Key Features

| Area | Capabilities |
| --- | --- |
| **Multi-Agent Hub** | Run sessions on different agents side by side, filter by agent in the sidebar, set per-agent default models & modes, and inspect per-agent stderr logs. |
| **Generic Providers & Models** | Renders each agent's ACP `configOptions` dynamically: provider selector, grouped searchable model picker, thinking/effort levels, and session modes. |
| **Shared MCP Extensions** | Enable popular MCP servers once for **all** agents (Context7, DeepWiki, GitHub, Filesystem, Memory, Sequential Thinking, Fetch, Brave Search, Playwright, Supabase) or add custom `stdio`/`HTTP`/`SSE` servers. Secrets stay on the server (`0600`). |
| **Session Timeline** | Cached streaming markdown, thinking blocks, tool cards (shell output, diffs, file reads, searches, sub-agents, live task plans), sandboxed HTML/SVG preview, token & timing stats, 5 detail presets. |
| **Composer** | `@` fuzzy file mentions, `/` slash commands, `!` inline shell execution, image/file attachments (paste, drag-drop, picker), prompt history, queue or steer running turns, one-click resend. |
| **Permissions & Review** | Inline approval dock with diff/command preview (Allow once / Always allow / Deny). Automatic pre-edit file snapshots → real diffs and one-click revert (per edit, per file, or all). |
| **Files & PTY Terminals** | File tree, syntax-highlighted viewer with line-to-prompt `@` mentions, quick editor, and real PTY terminals (`xterm.js` over WebSocket + `pty-bridge.py`) with a mobile key bar. |
| **Mobile & UX** | Command palette (`Ctrl+K`), customizable shortcuts, 10 themes, English / العربية (RTL), desktop notifications, sounds, haptics, screen wake-lock, PWA support. |

---

## Android App (Kotlin)

A native **Kotlin** Android app lives in [`android/`](android) — see **[docs/MOBILE.md](docs/MOBILE.md)**.
It bundles the web UI into the APK, connects to any `agy-web` server (Termux on the same phone, LAN PC, or remote HTTPS server), and adds native notifications, haptics, wake-lock, share-to-composer, Save-As exports, and one-tap Termux server launch.

* **Download signed APK:** [GitHub Releases](https://github.com/sjadalarshd-gif/agy-web/releases/latest)
* **Build from source:**
  ```bash
  cd android
  ./gradlew assembleRelease     # → app/build/outputs/apk/release/app-release.apk
  ```

---

## Supported Environments & Limitations

| Environment | Status | Notes |
| --- | --- | --- |
| **Linux (x86_64 / ARM64)** | Supported | Node.js ≥ 18, Python 3 (for PTY terminals), Git (for file search & Git review). |
| **Termux (Android)** | Supported | Built and tested on Android `aarch64`. Set `allow-external-apps = true` in `~/.termux/termux.properties` for one-tap start from the Android app. |
| **macOS** | Supported | Standard Node.js + Python 3 + Git. |
| **Docker** | Supported | `node:22-bookworm-slim` multi-arch (`amd64` / `arm64`), includes Python 3 & Git. |
| **Windows** | Via WSL2 | `pty-bridge.py` relies on POSIX `pty`/`termios`; native Windows `cmd.exe` is not supported for PTY terminals. |

**Limitations:**
- `agy-web` does not bundle LLM API keys or CLI binaries — you install and sign into whichever ACP agents you want to use.
- On-device background notifications stop if Android kills the WebView/SSE connection when the app is force-closed (see roadmap in [docs/MOBILE.md](docs/MOBILE.md)).

---

## Troubleshooting

- **Agent stays in `error` or `stopped`:** Open **Settings → Server** and click `log` next to the agent to view its `stderr`, or run `AGY_WEB_DEBUG=1 node server/index.js`. Often the CLI simply needs its one-time login (e.g. `opencode auth login`, `goose configure`).
- **Locked out after wrong passwords (`429 Too many attempts`):** Login throttling resets automatically after 10 minutes per IP.
- **Android app cannot start Termux server:** Ensure Termux is installed and `~/.termux/termux.properties` contains `allow-external-apps = true`, then restart Termux.
- **Forgot password:** Run `./bin/agy-web password` or inspect `~/.local/share/agy-web/config.json`.
- **PTY terminal fails to spawn:** Verify `python3` is installed and on `PATH`.

---

## Configuration & Security

| Flag | Environment Variable | Default | Notes |
| --- | --- | --- | --- |
| `--port` | `AGY_WEB_PORT` | `4097` | Listen port |
| `--hostname` | `AGY_WEB_HOST` | `127.0.0.1` | Use `0.0.0.0` for LAN/server |
| `--password` | `AGY_WEB_PASSWORD` | generated | Server password |
| `--no-auth` | `AGY_WEB_NO_AUTH=1` | off | Loopback/trusted networks only |
| `--tls-cert`, `--tls-key` | `AGY_WEB_TLS_CERT`, `AGY_WEB_TLS_KEY` | — | Direct HTTPS |
| `--trust-proxy` | `AGY_WEB_TRUST_PROXY=1` | off | Honour `X-Forwarded-*` behind proxy |
| `--cors` | `AGY_WEB_CORS` | app origins | Extra allowed Bearer-auth origins |
| — | `AGY_WEB_DATA` | `~/.local/share/agy-web` | State, snapshots, config |

`agy-web` grants shell and file access on the host machine. Read **[SECURITY.md](SECURITY.md)** and **[docs/DEPLOY.md](docs/DEPLOY.md)** before exposing it beyond `127.0.0.1`.

---

## Architecture

```
browser / Android app ──HTTP + SSE + WS──> server/index.js ──stdio JSON-RPC (ACP)──> agy acp
                                            ├─ agents.js      presets, custom agents,  ├─> opencode acp
                                            │                 lazy start, env          ├─> gemini --experimental-acp
                                            ├─ sessions.js    multi-agent sessions,    └─> …any ACP agent
                                            │                 queue, permissions, snapshots
                                            ├─ extensions.js  shared MCP servers → ACP mcpServers
                                            ├─ acp.js         ACP client (bounded auto-restart)
                                            └─ pty-bridge.py  real PTYs for terminals
public/js/reducer.js is shared by Node and the browser to fold ACP updates into session state.
```

---

## Development & Contributing

```bash
npm test             # unit + server integration + syntax & import checks
npm run build:web    # build static UI bundle into dist/
```

See **[CONTRIBUTING.md](CONTRIBUTING.md)** for guidelines, **[docs/DEMO.md](docs/DEMO.md)** for demo recording notes, and **[CHANGELOG.md](CHANGELOG.md)** for release history.

## License

[MIT](LICENSE)
