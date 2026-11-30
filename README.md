<p align="center">
  <img src="assets/branding/logo-readme.png" alt="agy-web logo" width="260" />
</p>

<h1 align="center">agy-web</h1>

<p align="center">
  <strong>Every coding agent, one interface.</strong><br />
  A fast, mobile-first web UI &amp; native Android app for any coding agent that speaks the
  <a href="https://agentclientprotocol.com">Agent Client Protocol (ACP)</a>.
</p>

<p align="center">
  <a href="https://github.com/sjadalarshd-gif/agy-web/actions/workflows/ci.yml"><img src="https://github.com/sjadalarshd-gif/agy-web/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg" alt="Node >= 18" />
  <img src="https://img.shields.io/badge/Android-Kotlin-7f52ff.svg" alt="Android Kotlin" />
</p>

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

```bash
git clone https://github.com/sjadalarshd-gif/agy-web.git
cd agy-web
npm install
./bin/agy-web start               # background; prints URL with generated login key
./bin/agy-web serve --hostname 0.0.0.0   # foreground, reachable on your LAN
```

Open `http://127.0.0.1:4097/?key=<password>` once — an `HttpOnly` cookie keeps you signed in.
The generated password is stored in `~/.local/share/agy-web/config.json`.

### Launcher Commands

```bash
./bin/agy-web start | stop | restart | status | logs | password
./bin/agy-web open                # start (if needed) and open in browser (Termux)
./bin/agy-web app                 # pair & open the Android app already signed in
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

```bash
cd android
./gradlew assembleRelease     # → app/build/outputs/apk/release/app-release.apk
```

Prebuilt signed APKs are published on [GitHub Releases](https://github.com/sjadalarshd-gif/agy-web/releases).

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

## Deployment

See **[docs/DEPLOY.md](docs/DEPLOY.md)** for Docker / Docker Compose (`Dockerfile`, `docker-compose.yml`), systemd (`deploy/agy-web.service`), Caddy HTTPS (`deploy/Caddyfile`), nginx, and Termux:Boot setups.

```bash
echo "AGY_WEB_PASSWORD=$(openssl rand -base64 24)" > .env
docker compose up -d --build
```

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
npm run check        # syntax + ES module import/export checks
npm run build:web    # build static UI bundle into dist/
```

See **[CONTRIBUTING.md](CONTRIBUTING.md)** for guidelines.

## License

[MIT](LICENSE)
