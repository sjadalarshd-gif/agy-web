# Security Policy

## Threat Model

`agy-web` is a **local-first developer control plane**. It spawns coding agents over ACP (`stdio`), executes shell commands (`!` mode and real PTY terminals via `server/pty-bridge.py`), and reads/writes files on the host machine.

> **Treat access to `agy-web` as equivalent to SSH access to your user account.**

## Local vs. Network / Public Deployment

| Mode | Bind Address | Risk Profile | Requirements |
| --- | --- | --- | --- |
| **Local (default)** | `127.0.0.1` | Accessible only from the same device. | Default generated password (or `--no-auth` on loopback only). |
| **Trusted LAN / VPN** | `0.0.0.0` (over Tailscale / WireGuard / LAN) | Accessible to devices on the network. | Strong password (`AGY_WEB_PASSWORD`), never `--no-auth`. |
| **Public / Reverse Proxy** | `127.0.0.1` behind Caddy/nginx + HTTPS | Exposed to internet traffic. | Mandatory HTTPS, `--trust-proxy`, strong password, firewall/VPN recommended. |

## Security Architecture & Controls

1. **Authentication (`server/index.js`)**
   - A random 18-byte URL-safe password is generated on first run and stored in `$AGY_WEB_DATA/config.json` (`0600`).
   - Browser sessions use `HttpOnly; SameSite=Lax` cookies (`Secure` when behind HTTPS/`--trust-proxy`).
   - Mobile/API clients exchange the password at `POST /api/auth/token` for an HMAC-SHA256 token sent via `Authorization: Bearer <token>`.
   - Password/token comparisons use `crypto.timingSafeEqual`.
   - Login endpoints (`/api/login`, `/api/auth/token`, `?key=`) are rate-limited to **10 failed attempts per 10 minutes per IP** (honouring `X-Forwarded-For` only when `--trust-proxy` is enabled).

2. **CORS & Security Headers**
   - Responses include `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Frame-Options: SAMEORIGIN`.
   - Cross-origin API access is restricted to explicit app WebView origins (`https://appassets.androidplatform.net`, `capacitor://localhost`, `https://localhost`, `ionic://localhost`) and `--cors`, using Bearer tokens only (cookies are never accepted cross-origin).

3. **SSE, WebSockets & `pty-bridge.py`**
   - Browser `EventSource` and `WebSocket` APIs cannot attach custom `Authorization` headers; therefore `/api/events`, `/api/terminals/:id`, and `/api/fs/raw` accept `?token=<HMAC>`. If running behind a reverse proxy, disable or scrub query-string logging in access logs.
   - `server/pty-bridge.py` spawns a PTY using the user's shell; it does not elevate privileges.
   - All `ANTIGRAVITY_*` environment variables are stripped from spawned agents and terminals so outer editor/server wiring never leaks.

4. **Agents & MCP Extensions**
   - Coding agents run with the permissions of the OS user running `agy-web`.
   - Auto-approve (`autoApprove`) is **off by default**; tool permissions must be explicitly approved in the UI unless enabled per session or globally.
   - Secrets configured for shared MCP extensions (e.g. `GITHUB_TOKEN`, `BRAVE_API_KEY`) are stored in `$AGY_WEB_DATA/state.json` (`0600`) and are **never sent back** to browsers or the mobile app.

5. **Android App (`android/`)**
   - Bundled UI is served locally from `https://appassets.androidplatform.net/` via `WebViewAssetLoader`.
   - File access (`allowFileAccess`, `allowContentAccess`) is disabled on the WebView.
   - External links open in the system browser rather than inside the app WebView.
   - `usesCleartextTraffic="true"` is enabled in `network_security_config.xml` specifically so the app can reach `http://127.0.0.1:4097` (Termux) and LAN servers; use HTTPS for remote servers.

## Reporting a Vulnerability

If you discover a security vulnerability, **do not open a public issue**. Please contact the maintainer privately via GitHub Security Advisories on `sjadalarshd-gif/agy-web`.
