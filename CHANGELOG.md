# Changelog

## 2.1.0 — UI/UX redesign & mobile-first workspace

**A complete theme-aware visual and interaction redesign of AGY·WEB for desktop and mobile.**

- **Theme-aware Design System:** Soft futuristic editorial aesthetic with semantic derived tokens (`color-mix()`) that adapt cleanly across all 10 built-in themes (`Antigravity`, `OpenCode`, `Tokyo Night`, `Catppuccin`, `Dracula`, `Nord`, `Gruvbox`, `GitHub`, `Solarized`, `AMOLED`) in both Light and Dark modes (20 palettes total), with live `xterm.js` terminal palette syncing on theme switches.
- **Signature Metallic Agent Orb & Halftone Halo:** Subtle 3D pearl orb with theme-accent reflection that breathes only during real agent activity and respects `prefers-reduced-motion`.
- **Workspace Navigation & Mobile Bottom Bar:** Dedicated sidebar workspace navigation (`Workspace`, `Agents`, `Extensions`, `Terminal`, `Files`, `Settings`), quick light/dark footer toggle, and a compact mobile bottom navigation bar (`Home`, `Sessions`, `Agents`, `Files`, `Terminal`) with safe-area padding and automatic keyboard-focus hiding.
- **Redesigned Home & Conversation Experience:** Editorial Home workspace with active agent badge, quick actions, and elevated composer; Conversation view with top-bar clickable model switcher, assistant orb/agent/model headers, execution plan progress bar driven by real task steps, refined diff/edit `+N -M` badges, and updated light/dark sign-in page.
- **RTL & Arabic Polish:** Full Arabic RTL and English LTR layout support using CSS logical properties, proper LTR isolation for `AGY·WEB` brand mark, file paths, code blocks, and terminal output.
- **Android Compatible Update (`v2.1.0`, `versionCode 2`):** Bundles the redesigned v2.1.0 web UI and updates cleanly over `v2.0.0` (`dev.agyweb.app`) with the same release signing certificate.

## 2.0.0 — multi-agent

**Not just Antigravity anymore: agy web drives any ACP coding agent.**

- Agent registry with presets for Antigravity, OpenCode, Gemini CLI, Claude Code, Codex, Qwen Code, Goose and Kimi,
  plus custom agents (any ACP-over-stdio command, with its own environment variables).
- Multi-agent sessions: every session belongs to an agent; listings of all enabled agents are merged in parallel
  (a slow or starting agent never blocks the sidebar); agents without `session/list` are remembered by agy-web.
- Generic provider / model / effort / mode pickers from ACP `configOptions` (grouped, searchable — OpenCode's ~1,500 models).
- Shared MCP extensions injected into every agent's sessions (Context7, DeepWiki, GitHub, Filesystem, Memory,
  Sequential Thinking, Fetch, Brave Search, Playwright, Supabase, custom stdio/HTTP/SSE).
- Settings → Agents (enable, default, restart, sign-in command, install hints, custom agents), Defaults per agent,
  Extensions, Server (per-agent status and logs).
- Edit snapshots / review and tool cards understand OpenCode / Claude-style tool inputs.
- ACP client: per-agent env, stops respawning agents that keep failing before they are ready.
- Deployment: Dockerfile, docker-compose, systemd unit, Caddy config, optional direct TLS, `--trust-proxy`
  (real client IP, `Secure` cookies), security headers, public `/api/health`, graceful shutdown, portable launcher.
- Mobile-app readiness: origin-independent client, bearer-token auth (`/api/auth/token`), CORS for app WebViews,
  in-app "Connect to server" screen, `native.js` device bridge, `npm run build:web` static bundle, PNG/maskable icons.
- `npm run check`: syntax + import/export consistency for all modules.

## 1.1.0 — performance & UX

- Cached streaming markdown/highlight rendering, coalesced updates (fixes dropped meta updates), faster sidebar
  and file viewer, async server file I/O, gzip + ETag, debounced snapshot writes, service-worker caching.
- Keep screen on, vibration alerts, resend message, sandboxed HTML/SVG preview, login rate limiting.

## 1.0.0

- Initial opencode-serve style web UI for the Antigravity CLI.
