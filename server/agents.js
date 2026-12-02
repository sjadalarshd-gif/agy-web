'use strict';
// Agent registry: every coding agent that speaks the Agent Client Protocol (ACP)
// over stdio can be driven by agy-web. Built-in presets + user-defined agents.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { AcpClient } = require('./acp');

// id, display name, launch command, docs, install hint, how to authenticate.
const PRESETS = [
  { id: 'agy', name: 'Antigravity', command: 'agy', args: ['acp'], color: '#7c8cff', vendor: 'Google',
    install: 'https://antigravity.google', auth: 'agy (then sign in)', resume: 'agy -r {id}' },
  { id: 'opencode', name: 'OpenCode', command: 'opencode', args: ['acp'], color: '#f59e0b', vendor: '75+ providers',
    install: 'npm i -g opencode-ai', auth: 'opencode auth login', resume: 'opencode -s {id}' },
  { id: 'gemini', name: 'Gemini CLI', command: 'gemini', args: ['--experimental-acp'], color: '#4f8cf7', vendor: 'Google',
    install: 'npm i -g @google/gemini-cli', auth: 'gemini', resume: '' },
  { id: 'claude', name: 'Claude Code', command: 'claude-code-acp', args: [], color: '#d97757', vendor: 'Anthropic',
    install: 'npm i -g @zed-industries/claude-code-acp', auth: 'claude /login', resume: '' },
  { id: 'codex', name: 'Codex', command: 'codex-acp', fallbackCmd: 'codex', bridge: path.join(__dirname, 'bridges', 'codex-acp.js'), args: [], color: '#10a37f', vendor: 'OpenAI',
    install: 'npm i -g @openai/codex', auth: 'codex login', resume: '' },
  { id: 'local', name: 'Local LLM', command: 'llama-server', bridge: path.join(__dirname, 'bridges', 'local-acp.js'), args: [], color: '#ec4899', vendor: 'On-device GGUF',
    install: 'pkg install llama-cpp (put .gguf in ~/models)', auth: '', resume: '' },
  { id: 'qwen', name: 'Qwen Code', command: 'qwen', args: ['--acp'], color: '#7a5af8', vendor: 'OpenAI-compatible',
    install: 'npm i -g @qwen-code/qwen-code', auth: 'qwen', resume: '' },
  { id: 'goose', name: 'Goose', command: 'goose', args: ['acp'], color: '#22c55e', vendor: '30+ providers',
    install: 'https://block.github.io/goose', auth: 'goose configure', resume: 'goose session -r --name {id}' },
  { id: 'kimi', name: 'Kimi Code', command: 'kimi', args: ['acp'], color: '#0ea5e9', vendor: 'Moonshot',
    install: 'npm i -g @moonshot-ai/kimi-code', auth: 'kimi login', resume: '' },
];
// Enabled out of the box when installed (others are one click away in Settings → Agents).
const DEFAULT_ENABLED = new Set(['agy', 'opencode']);

function which(cmd) {
  if (!cmd) return null;
  if (cmd.includes('/')) { try { fs.accessSync(cmd, fs.constants.X_OK); return cmd; } catch (_) { return null; } }
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const f = path.join(dir, cmd);
    try { fs.accessSync(f, fs.constants.X_OK); if (fs.statSync(f).isFile()) return f; } catch (_) {}
  }
  return null;
}

function parseEnv(env) {
  if (!env) return {};
  if (typeof env === 'object' && !Array.isArray(env)) return env;
  const out = {};
  for (const line of String(env).split('\n')) { const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line); if (m) out[m[1]] = m[2]; }
  return out;
}

class Agents extends EventEmitter {
  constructor({ state, save, cwd, version }) {
    super();
    this.state = state;          // persisted object: { agents: { [id]: {enabled, env, args, command, name, custom} }, defaultAgent }
    this.save = save;
    this.cwd = cwd;
    this.version = version;
    this.clients = new Map();    // id -> AcpClient
    this.state.agents = this.state.agents || {};
    this.installedCache = new Map();
  }

  // Merged definition (preset + user overrides, or a custom agent).
  def(id) {
    const preset = PRESETS.find(p => p.id === id);
    const o = this.state.agents[id] || {};
    if (!preset && !o.custom) return null;
    const d = Object.assign({ args: [], color: '#94a3b8', vendor: 'Custom' }, preset || {}, o.custom ? o : {});
    if (o.command) d.command = o.command;
    if (Array.isArray(o.args)) d.args = o.args;
    d.env = parseEnv(o.env);
    d.custom = !!o.custom;
    d.enabled = o.enabled !== undefined ? !!o.enabled : DEFAULT_ENABLED.has(id);
    return d;
  }

  ids() { return PRESETS.map(p => p.id).concat(Object.keys(this.state.agents).filter(id => this.state.agents[id].custom && !PRESETS.find(p => p.id === id))); }

  installed(id) {
    const d = this.def(id); if (!d) return false;
    const key = d.command + '|' + (d.fallbackCmd || '');
    const c = this.installedCache.get(key);
    if (c && Date.now() - c.at < 30000) return c.ok;
    const ok = !!which(d.command) || !!(d.fallbackCmd && which(d.fallbackCmd));
    this.installedCache.set(key, { ok, at: Date.now() });
    return ok;
  }

  usable(id) { const d = this.def(id); return !!(d && d.enabled && this.installed(id)); }
  enabledIds() { return this.ids().filter(id => this.usable(id)); }

  defaultAgent() {
    const want = this.state.defaultAgent;
    if (want && this.usable(want)) return want;
    return this.enabledIds()[0] || 'agy';
  }

  client(id) {
    let c = this.clients.get(id);
    if (c) return c;
    const d = this.def(id);
    if (!d) throw Object.assign(new Error('Unknown agent: ' + id), { status: 400 });
    if (!this.installed(id)) throw Object.assign(new Error(`${d.name} is not installed (\`${d.command}\` not found). Install: ${d.install || '?'}`), { status: 400 });
    let bin = d.command, args = d.args;
    if (d.bridge && (!d.fallbackCmd || !which(d.command))) {
      bin = process.execPath;
      args = [d.bridge];
    }
    c = new AcpClient({ bin, args, cwd: this.cwd, env: d.env, clientName: 'agy-web', clientVersion: this.version });
    c.agentId = id;
    c.on('status', (st, detail) => this.emit('status', id, st, detail));
    this.clients.set(id, c);
    this.emit('client', id, c);
    return c;
  }

  // Public summary for the UI.
  list() {
    return this.ids().map(id => {
      const d = this.def(id); const c = this.clients.get(id);
      const init = c && c.initResult;
      const caps = (init && init.agentCapabilities) || {};
      return {
        id, name: d.name, color: d.color, vendor: d.vendor, command: d.command, args: d.args, custom: d.custom,
        install: d.install, auth: d.auth, resume: d.resume || '',
        enabled: d.enabled, installed: this.installed(id),
        status: c ? c.status : 'stopped',
        agentInfo: init && init.agentInfo, authMethods: (init && init.authMethods) || [],
        capabilities: { loadSession: !!(caps.loadSession || caps.load_session), list: !!(caps.sessionCapabilities && caps.sessionCapabilities.list),
          delete: !!(caps.sessionCapabilities && caps.sessionCapabilities.delete), mcp: caps.mcpCapabilities || {}, prompt: caps.promptCapabilities || {} },
        envKeys: Object.keys(d.env || {}),
        error: c && c.status === 'error' ? c.stderrTail.slice(-600) : '',
        isDefault: id === this.defaultAgent(),
      };
    });
  }

  caps(id) { const c = this.clients.get(id); return (c && c.initResult && c.initResult.agentCapabilities) || {}; }

  update(id, patch) {
    const known = this.def(id);
    if (!known) throw Object.assign(new Error('Unknown agent: ' + id), { status: 404 });
    const o = this.state.agents[id] = this.state.agents[id] || {};
    const relaunch = ['command', 'args', 'env'].some(k => patch[k] !== undefined);
    for (const k of ['enabled', 'command', 'args', 'env', 'name', 'color']) if (patch[k] !== undefined) o[k] = patch[k];
    if (Array.isArray(o.args)) o.args = o.args.map(String);
    if (patch.default) this.state.defaultAgent = id;
    this.save();
    this.installedCache.clear();
    if (relaunch || patch.enabled === false) this.stop(id);
    this.emit('changed');
  }

  addCustom({ id, name, command, args, env }) {
    id = String(id || name || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '');
    if (!id || !command) throw Object.assign(new Error('name and command are required'), { status: 400 });
    if (PRESETS.find(p => p.id === id) || (this.state.agents[id] && this.state.agents[id].custom)) throw Object.assign(new Error('Agent id already exists: ' + id), { status: 400 });
    this.state.agents[id] = { custom: true, name: name || id, command: String(command), args: (Array.isArray(args) ? args : String(args || '').split(/\s+/).filter(Boolean)).map(String), env: env || '', enabled: true };
    this.save(); this.installedCache.clear(); this.emit('changed');
    return id;
  }

  removeCustom(id) {
    const o = this.state.agents[id];
    if (!o || !o.custom) throw Object.assign(new Error('Only custom agents can be removed'), { status: 400 });
    this.stop(id); delete this.state.agents[id]; this.save(); this.emit('changed');
  }

  stop(id) { const c = this.clients.get(id); if (c) { c.stop(); this.clients.delete(id); this.emit('status', id, 'stopped'); } }
  restart(id) { const c = this.clients.get(id); if (c) c.restart(); else this.client(id).start().catch(() => {}); }
  stopAll() { for (const c of this.clients.values()) c.stop(); }
}

module.exports = { Agents, PRESETS, which };
