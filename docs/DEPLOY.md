# Deploying agy-web

agy-web runs coding agents **with shell and file access on the host**. Treat access to it like SSH access.

## Security checklist

- Keep the default `--hostname 127.0.0.1` unless you need remote access.
- Remote access → always behind **HTTPS** (reverse proxy or `--tls-cert/--tls-key`) and a **strong password**
  (`AGY_WEB_PASSWORD`). Never combine `--no-auth` with a public address (the server warns you).
- Login is rate-limited (10 failures / 10 min per IP). Behind a proxy set `--trust-proxy` so the real client IP is used
  and cookies get the `Secure` flag.
- Prefer private networks (Tailscale / WireGuard / ZeroTier) over exposing the port to the internet.
- Run as an unprivileged user (the Docker image uses `node`), and mount only the projects the agents should touch.
- Provider API keys belong to the agents (env vars or each CLI's own login), not to agy-web. Secrets you enter for shared
  MCP extensions are stored in `$AGY_WEB_DATA/state.json` with mode 600 and are never sent back to the browser.

## Termux (Android)

```bash
pkg install nodejs python git
cd agy-web && npm install
./bin/agy-web start              # Termux:Widget shortcut: ~/.shortcuts/Agy-Web → "agy-web open"
```
Start on boot with **Termux:Boot** — `~/.termux/boot/agy-web`:
```bash
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
~/projects/agy-web/bin/agy-web start
```
LAN access from other devices: `./bin/agy-web restart --hostname 0.0.0.0`.

## Docker / Compose

```bash
echo "AGY_WEB_PASSWORD=$(openssl rand -base64 24)" > .env
docker compose up -d --build     # http://localhost:4097
```
- Choose the agents baked into the image with the `AGENTS` build arg (npm packages), e.g.
  `opencode-ai @google/gemini-cli @qwen-code/qwen-code @zed-industries/claude-code-acp @zed-industries/codex-acp`.
- Sign agents in once: `docker compose exec agy-web opencode auth login` (logins persist in the `/home/node` volume),
  or pass provider keys as environment variables (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`…).
- Projects live in `./workspace` (mounted at `/workspace`).
- Health check: `GET /api/health` (no auth).

## systemd (Linux server / desktop)

```bash
npm install --omit=dev
cp deploy/agy-web.service ~/.config/systemd/user/     # adjust ExecStart path
systemctl --user daemon-reload && systemctl --user enable --now agy-web
loginctl enable-linger $USER
```

## Reverse proxy with HTTPS

**Caddy** (automatic certificates) — [`deploy/Caddyfile`](../deploy/Caddyfile):
```
agy.example.com {
	encode gzip
	reverse_proxy 127.0.0.1:4097 { flush_interval -1 }
}
```

**nginx** — SSE needs buffering off, terminals need WebSocket upgrade:
```nginx
location / {
    proxy_pass http://127.0.0.1:4097;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;            # Server-Sent Events
    proxy_read_timeout 1d;          # long agent turns / idle terminals
    client_max_body_size 40m;       # image attachments
}
```
Start agy-web with `--hostname 127.0.0.1 --trust-proxy`.

**Direct TLS** (no proxy): `agy-web serve --hostname 0.0.0.0 --tls-cert cert.pem --tls-key key.pem`.

## Upgrading

```bash
git pull && npm install --omit=dev && ./bin/agy-web restart     # or: docker compose up -d --build
```
State (`$AGY_WEB_DATA`) is forward compatible; sessions themselves are stored by each agent.
