# Contributing to agy-web

Contributions are welcome! `agy-web` intentionally stays lightweight and zero-build on the web frontend.

## Development Setup

```bash
git clone https://github.com/sjadalarshd-gif/agy-web.git
cd agy-web
npm install
npm run check        # syntax + ES module import/export checks
npm run build:web    # build static bundle into dist/
```

Start in debug mode (prints agent stderr to the console):

```bash
AGY_WEB_DEBUG=1 node server/index.js --port 4097
```

## Project Structure

- `server/index.js` — HTTP/HTTPS server, auth, SSE, WebSocket terminals, REST API
- `server/agents.js` — ACP agent registry (built-in presets + custom agents)
- `server/sessions.js` — Multi-agent session manager, edit snapshots, permissions, queue/steer
- `server/extensions.js` — Shared MCP server catalog & session injection
- `server/acp.js` — JSON-RPC 2.0 ACP stdio client
- `server/pty-bridge.py` — Cross-platform PTY bridge for xterm.js terminals
- `public/js/reducer.js` — Shared session state reducer (used by both Node and browser)
- `public/js/` — Vanilla ES modules (no bundler required)
- `android/` — Native Kotlin WebView host + `AgyBridge.kt`

## Guidelines

- Keep `public/js/` as clean vanilla ES modules with no build toolchain required for web development.
- Run `npm run check` and `npm run build:web` before opening a Pull Request.
- Never commit secrets, keystores (`*.jks`, `keystore.properties`), `local.properties`, or local Termux paths in shared config files.
- Update `README.md` or `docs/` if you add CLI flags, API endpoints, or agent presets.
