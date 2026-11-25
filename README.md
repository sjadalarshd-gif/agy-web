# agy web

An **opencode-serve style web interface for the Antigravity CLI (`agy`)**.
It drives `agy acp` (Agent Client Protocol over stdio) and turns it into a full browser UI — built for Termux / Android but works anywhere Node.js runs.

## Run

```bash
agy-web start      # start in background, prints URL with login key
agy-web open       # start (if needed) and open in the phone browser
agy-web status | stop | restart | logs | password
agy-web serve --hostname 0.0.0.0 --port 4097   # foreground (LAN access)
agy-web serve --no-auth                         # disable password
```

Default address: `http://127.0.0.1:4097`. A password is generated on first start and stored in
`~/.local/share/agy-web/config.json` (open `/?key=<password>` once to log in, a cookie is set).
A Termux:Widget shortcut is installed at `~/.shortcuts/Agy-Web`.

## Features (mapped from opencode serve)

| opencode serve | agy web |
| --- | --- |
| Projects + sessions sidebar | Projects (saved + discovered from sessions), sessions per project, search, pin, rename, archive, delete, running / permission badges |
| Session timeline | Streaming markdown, thinking blocks, tool cards (shell output, edit diffs, reads, searches, sub-agents, tasks), timings & token usage |
| Timeline detail presets | Everything / Detailed / Compact / Quiet / Messages only |
| Composer | `@` file mentions (fuzzy), `/` slash commands (agy commands + skills + local), `!` shell mode, image/file attachments (paste, drag-drop, picker), history (↑) |
| Queue / Steer | Follow-ups while the agent works are queued (removable) or steer (interrupt + send) |
| Agent / model / effort | agy modes (Default, Accept edits, Auto, Plan), model picker, thinking level; cycle shortcuts |
| Permissions | Inline permission dock with diff/command preview: Allow once / Always allow (per tool, per session) / Deny; auto-accept toggle |
| Todo dock | Live task list from agy `update_steps` / ACP plans |
| Context usage | Context ring (used / window) + token totals |
| Review panel | Session changes (snapshots taken before each edit → real diffs, revert file / revert all / revert single edit) and Git changes |
| Files panel | File tree, syntax-highlighted viewer, line → add to prompt, quick edit & save, raw open, Ctrl+P file finder |
| Terminal | Real PTY terminals (xterm.js over WebSocket), multiple tabs, persist across reloads, mobile key bar |
| Command palette | Ctrl+K with every action + recent sessions |
| Keybinds | Customisable shortcuts (Settings → Shortcuts) |
| Settings | Language (English / العربية RTL), color scheme, 10 themes, fonts, notifications & sounds, agent defaults, extensions (MCP, plugins, skills), server status |
| Notifications | Desktop notifications + sounds for done / permission / error |
| Export | Markdown / JSON export, copy transcript, copy `agy -r <id>` resume command |
| Multi-client | All state lives in the server; any number of tabs/devices stay in sync over SSE |
| PWA | Installable to the home screen |

## Architecture

```
browser ──HTTP/SSE/WS──> server/index.js ──stdio JSON-RPC──> agy acp
                         ├─ sessions.js   session state, queue, permissions, edit snapshots
                         ├─ acp.js        ACP client (auto-restart)
                         └─ pty-bridge.py real PTYs for terminals
public/js/reducer.js is shared by server and browser to fold ACP updates into a session model.
```
