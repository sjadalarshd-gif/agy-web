# agy web

**Every coding agent, one interface.** A fast, mobile-first web UI (and soon a phone app) for any
coding agent that speaks the [Agent Client Protocol (ACP)](https://agentclientprotocol.com):

| Agent | Command | Models / providers |
| --- | --- | --- |
| **Antigravity** (agy) | `agy acp` | Gemini, Claude, GPT models of your plan |
| **OpenCode** | `opencode acp` | 75+ providers — Anthropic, OpenAI, Google, Groq, OpenRouter, Hugging Face, local llama.cpp/Ollama… |
| **Gemini CLI** | `gemini --experimental-acp` | Gemini |
| **Claude Code** | `claude-code-acp` | Claude |
| **Codex** | `codex-acp` | OpenAI |
| **Qwen Code** | `qwen --acp` | any OpenAI-compatible endpoint |
| **Goose** | `goose acp` | 30+ providers (switchable per session) |
| **Kimi Code** | `kimi acp` | Moonshot |
| *Custom* | anything ACP over stdio | — |

Built for Termux / Android first, runs anywhere Node.js ≥ 18 runs (Linux, macOS, Windows/WSL, Docker).

## Quick start

```bash
npm install                       # in this directory
./bin/agy-web start               # background; prints the URL with the login key
./bin/agy-web open                # start (if needed) and open the browser (Termux)
./bin/agy-web status | stop | restart | logs | password
./bin/agy-web serve --hostname 0.0.0.0     # foreground, reachable on your LAN
```

Open `http://127.0.0.1:4097/?key=<password>` once — a cookie keeps you signed in.
The password is generated on first start and stored in `~/.local/share/agy-web/config.json`.

Then **Settings → Agents**: agy and OpenCode are enabled by default when installed; every other
installed agent is one toggle away, and missing ones show their install command.

## Features

| Area | What you get |
| --- | --- |
| **Multi-agent** | Run sessions on different agents side by side. Agent picker on the home composer, *New session with agent…* (Alt+Shift+N), per-agent badges and filter chips in the sidebar, per-agent default model & mode. Agents start lazily, restart with back-off, and stop retrying when they cannot start (e.g. not signed in). |
| **Providers & models** | Each agent's own options are rendered generically from ACP `configOptions`: provider selector (Goose), searchable model picker grouped by provider (OpenCode lists ~1,500 models), effort/thinking level, modes (Build/Plan, Auto/Approve…), plus any extra option an agent exposes. |
| **Shared MCP extensions** | Enable popular MCP servers once for **all** agents: Context7, DeepWiki, GitHub, Filesystem, Memory, Sequential Thinking, Fetch, Brave Search, Playwright, Supabase — or add your own (stdio / HTTP / SSE). Secrets are stored server-side only. Each agent's native MCP config is shown too. |
| **Sessions** | Projects (saved + discovered), search, pin, rename, archive, delete, running / permission badges, resume commands for each CLI. |
| **Timeline** | Streaming markdown with cached rendering, thinking blocks, tool cards (shell, diffs, reads, searches, sub-agents, todos), HTML/SVG live preview (sandboxed), timings & tokens; 5 detail presets. |
| **Composer** | `@` file mentions, `/` slash commands (agent + local), `!` shell mode, image/file attachments, history, queue or steer follow-ups, resend. |
| **Permissions** | Inline approval dock with diff/command preview, allow once / always (per tool) / deny, auto-approve per session or globally. |
| **Review** | Snapshots before every edit (works for all agents) → real diffs, revert file / all / single edit; Git changes view. |
| **Files & terminal** | File tree, highlighted viewer, quick edit; real PTY terminals over WebSocket with a mobile key bar. |
| **App-like** | Command palette (Ctrl+K), customisable shortcuts, 10 themes, English / العربية (RTL), notifications, sounds, vibration, keep-screen-on, PWA install. |
| **Performance** | gzip + ETag for assets, async file I/O, coalesced streaming renders, highlight cache, debounced snapshot writes, service-worker caching. |

## Configuration

| Flag | Env | Default | |
| --- | --- | --- | --- |
| `--port` | `AGY_WEB_PORT` | `4097` | |
| `--hostname` | `AGY_WEB_HOST` | `127.0.0.1` | `0.0.0.0` for LAN / server |
| `--password` | `AGY_WEB_PASSWORD` | generated | |
| `--no-auth` | `AGY_WEB_NO_AUTH=1` | off | trusted networks only |
| `--tls-cert`, `--tls-key` | `AGY_WEB_TLS_CERT`, `AGY_WEB_TLS_KEY` | — | serve HTTPS directly |
| `--trust-proxy` | `AGY_WEB_TRUST_PROXY=1` | off | honour `X-Forwarded-*` behind a reverse proxy |
| `--cors` | `AGY_WEB_CORS` | app origins | extra origins allowed to use the API with a bearer token |
| — | `AGY_WEB_DATA` | `~/.local/share/agy-web` | state, snapshots, config |
| `--dir` | — | — | add a project at start-up |

Agents, extensions and defaults are managed in the UI and persisted in `$AGY_WEB_DATA/state.json` (mode 600).

## Deployment

See **[docs/DEPLOY.md](docs/DEPLOY.md)** — Docker / Compose, systemd, reverse proxy (Caddy/nginx) with HTTPS, Termux:Boot, security checklist.

## Android app

A native **Kotlin** app lives in [`android/`](android) — see **[docs/MOBILE.md](docs/MOBILE.md)**.
It bundles the UI, connects to any agy-web server (or starts the one in Termux on the same phone), and adds
notifications, haptics, keep-awake, share-to-agent, save-as export and back-button navigation.

```bash
cd android && bash ./gradlew assembleRelease
agy-web app        # in Termux: start the server and open the app already signed in
```

## Architecture

```
browser / app ──HTTP + SSE + WS──> server/index.js ──stdio JSON-RPC (ACP)──> agy acp
                                    ├─ agents.js      agent registry: presets, custom agents,  ├─> opencode acp
                                    │                 lazy start, status, env               ├─> gemini --experimental-acp
                                    ├─ sessions.js    multi-agent sessions, listing, queue,  └─> …any ACP agent
                                    │                 permissions, edit snapshots
                                    ├─ extensions.js  shared MCP servers → ACP mcpServers
                                    ├─ acp.js         ACP client (auto-restart with limits)
                                    └─ pty-bridge.py  real PTYs for terminals
public/js/reducer.js is shared by server and browser to fold ACP updates into a session model.
```

### HTTP API (selection)

| | |
| --- | --- |
| `GET /api/health` | public liveness probe |
| `POST /api/auth/token` `{password}` | → `{token}` for apps (send as `Authorization: Bearer`, or `?token=` for SSE/WS) |
| `GET /api/agents` · `PATCH /api/agents/:id` · `POST /api/agents` · `POST /api/agents/:id/restart` | agent management |
| `GET /api/extensions` · `PATCH /api/extensions/:id` · `POST /api/extensions` | shared MCP servers |
| `GET /api/sessions` · `POST /api/sessions {cwd, agent, prompt?}` · `POST /api/sessions/:id/prompt` | sessions |
| `GET /api/events` | Server-Sent Events: `update`, `list`, `agents`, `attention`, `terminals` |

## Development

```bash
npm run check        # syntax + import/export consistency of every module
npm run build:web    # static bundle in dist/ (mobile app / static hosting)
AGY_WEB_DEBUG=1 node server/index.js   # agents' stderr in the console
```

No build step for the web UI itself — plain ES modules served as-is.

## License

MIT
