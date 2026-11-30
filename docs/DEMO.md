# Demo & Video Production Guide

## Automated Visual Assets Included

- `assets/branding/demo-tour.gif` — Lightweight animated walkthrough built from real Chromium screenshots (`home.png` → `agents.png` → `extensions.png` → `session.png`).
- `assets/screenshots/` — Real UI captures from `agy-web` running on Node.js + ACP agents.

## Short Demo Video Storyboard (45–60 seconds)

### Target Sequence & Interactions to Record

| Time | Screen / Action | What to Show |
| --- | --- | --- |
| 0:00–0:08 | Terminal / Quick Start | Run `./bin/agy-web start`, open `http://127.0.0.1:4097/?key=...` in browser. |
| 0:08–0:18 | Home & Multi-Agent Picker | Click the agent pill (`Antigravity` / `OpenCode`), select a project, send a prompt. |
| 0:18–0:28 | Settings → Agents & Extensions | Toggle another ACP agent on; enable a shared MCP server (e.g., Context7 / DeepWiki). |
| 0:28–0:40 | Live Session, Diffs & Approval | Show streaming markdown, tool card diff, inline permission approval, and Review panel revert. |
| 0:40–0:52 | PTY Terminal & Android App | Open the built-in PTY terminal (`Ctrl+``), then show pairing the Kotlin Android app via `agy-web app`. |

### English Voiceover / Caption Script

> **0:00** — "Meet `agy-web` — one lightweight web UI and Android app for every coding agent that speaks the Agent Client Protocol."
> **0:10** — "Instead of juggling separate terminals for Antigravity, OpenCode, Gemini CLI, Claude Code, Codex, or Goose, run all of your sessions side by side in one workspace."
> **0:20** — "Enable any installed ACP agent in one click, and share MCP servers like Context7 or GitHub across all of them."
> **0:30** — "Every edit is snapshotted automatically, so you can inspect real diffs, approve tool calls inline, or revert any change."
> **0:42** — "Need a shell? Open a real PTY terminal tab, or pair the native Kotlin Android app on your phone with `agy-web app`."
> **0:52** — "Open source under MIT. Clone, run in seconds, and connect your agents."

## Recording Locally (Optional High-FPS Video)

1. Start `agy-web` on a clean demo workspace: `AGY_WEB_DATA=$(mktemp -d) ./bin/agy-web serve --port 4097`
2. Record at `1280x720` or `1440x900` (30 fps) using OBS Studio or `wf-recorder`/`ffmpeg`.
3. Convert MP4 to optimized GIF if needed:
   ```bash
   ffmpeg -i demo.mp4 -vf "fps=12,scale=960:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse" -loop 0 demo.gif
   ```
