'use strict';
// Shared MCP extensions: configured once in agy-web and injected into every ACP
// session (session/new + session/load) of every agent that supports the transport.
// Agents keep their own native MCP config too; this layer just makes the popular
// servers one toggle away for all of them.

// fields: transport stdio|http|sse, command/args or url, secrets the user must provide
// (`{NAME}` placeholders are filled from the saved secrets; `{cwd}` is the session directory).
const CATALOG = [
  { id: 'context7', name: 'Context7', desc: 'Up-to-date library & framework docs for the model', transport: 'http', url: 'https://mcp.context7.com/mcp', headers: { CONTEXT7_API_KEY: '{CONTEXT7_API_KEY}' }, secrets: [{ key: 'CONTEXT7_API_KEY', optional: true, label: 'API key (optional, higher limits)' }], tags: ['docs'] },
  { id: 'deepwiki', name: 'DeepWiki', desc: 'Ask questions about any public GitHub repository', transport: 'http', url: 'https://mcp.deepwiki.com/mcp', tags: ['docs', 'github'] },
  { id: 'github', name: 'GitHub', desc: 'Issues, pull requests, code search, actions (official remote server)', transport: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: 'Bearer {GITHUB_TOKEN}' }, secrets: [{ key: 'GITHUB_TOKEN', label: 'Personal access token' }], tags: ['github'] },
  { id: 'filesystem', name: 'Filesystem', desc: 'Read/write files inside the session directory', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '{cwd}'], tags: ['files'] },
  { id: 'memory', name: 'Memory', desc: 'Persistent knowledge-graph memory across sessions', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'], tags: ['memory'] },
  { id: 'sequential-thinking', name: 'Sequential Thinking', desc: 'Structured step-by-step reasoning tool', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking'], tags: ['reasoning'] },
  { id: 'fetch', name: 'Fetch', desc: 'Fetch web pages and convert them to markdown', transport: 'stdio', command: 'uvx', args: ['mcp-server-fetch'], tags: ['web'], requires: 'uv' },
  { id: 'brave-search', name: 'Brave Search', desc: 'Web and local search via the Brave API', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-brave-search'], env: { BRAVE_API_KEY: '{BRAVE_API_KEY}' }, secrets: [{ key: 'BRAVE_API_KEY', label: 'Brave API key' }], tags: ['web'] },
  { id: 'playwright', name: 'Playwright', desc: 'Browser automation (needs a desktop browser; not on Termux)', transport: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'], tags: ['browser'] },
  { id: 'supabase', name: 'Supabase', desc: 'Manage Supabase projects, databases and edge functions', transport: 'http', url: 'https://mcp.supabase.com/mcp', headers: { Authorization: 'Bearer {SUPABASE_ACCESS_TOKEN}' }, secrets: [{ key: 'SUPABASE_ACCESS_TOKEN', label: 'Access token' }], tags: ['database'] },
];

function fill(str, secrets, cwd) {
  let missing = false;
  const v = String(str).replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (m, k) => {
    if (k === 'cwd') return cwd || '';
    if (secrets && secrets[k]) return secrets[k];
    missing = true; return '';
  });
  return { v, missing };
}

class Extensions {
  constructor({ state, save }) {
    this.state = state;
    this.save = save;
    this.state.extensions = this.state.extensions || {}; // id -> {enabled, secrets, custom def}
  }

  def(id) {
    const c = CATALOG.find(x => x.id === id);
    const o = this.state.extensions[id];
    if (c) return Object.assign({}, c);
    if (o && o.custom) return Object.assign({ custom: true }, o.def);
    return null;
  }

  ids() { return CATALOG.map(c => c.id).concat(Object.keys(this.state.extensions).filter(id => this.state.extensions[id].custom)); }

  // UI listing (secret values are never sent back, only whether they are set).
  list() {
    return this.ids().map(id => {
      const d = this.def(id); const o = this.state.extensions[id] || {};
      const secrets = o.secrets || {};
      return {
        id, name: d.name, desc: d.desc || '', transport: d.transport, command: d.command, args: d.args, url: d.url, tags: d.tags || [], requires: d.requires,
        custom: !!d.custom, enabled: !!o.enabled,
        secrets: (d.secrets || []).map(s => Object.assign({}, s, { set: !!secrets[s.key] })),
      };
    });
  }

  update(id, { enabled, secrets }) {
    const d = this.def(id);
    if (!d) throw Object.assign(new Error('Unknown extension: ' + id), { status: 404 });
    const o = this.state.extensions[id] = this.state.extensions[id] || {};
    if (enabled !== undefined) o.enabled = !!enabled;
    if (secrets && typeof secrets === 'object') {
      o.secrets = o.secrets || {};
      for (const [k, v] of Object.entries(secrets)) { if (v === null || v === '') delete o.secrets[k]; else o.secrets[k] = String(v); }
    }
    if (o.enabled) {
      const miss = (d.secrets || []).filter(s => !s.optional && !(o.secrets || {})[s.key]);
      if (miss.length) { o.enabled = false; this.save(); throw Object.assign(new Error('Missing: ' + miss.map(s => s.label || s.key).join(', ')), { status: 400 }); }
    }
    this.save();
  }

  addCustom({ name, transport, command, args, url, env, headers }) {
    const id = 'x-' + String(name || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '');
    if (id === 'x-') throw Object.assign(new Error('name is required'), { status: 400 });
    transport = transport || (url ? 'http' : 'stdio');
    if (transport === 'stdio' && !command) throw Object.assign(new Error('command is required'), { status: 400 });
    if (transport !== 'stdio' && !/^https?:\/\//.test(url || '')) throw Object.assign(new Error('a valid http(s) url is required'), { status: 400 });
    const kv = s => { if (s && typeof s === 'object') return s; const o = {}; String(s || '').split('\n').forEach(l => { const m = /^\s*([^=:\s]+)\s*[=:]\s*(.*)$/.exec(l); if (m) o[m[1]] = m[2]; }); return o; };
    const def = { name, desc: transport === 'stdio' ? [command].concat(args || []).join(' ') : url, transport, command, args: Array.isArray(args) ? args : String(args || '').split(/\s+/).filter(Boolean), url, env: kv(env), headers: kv(headers) };
    this.state.extensions[id] = { custom: true, enabled: true, def };
    this.save();
    return id;
  }

  remove(id) {
    const o = this.state.extensions[id];
    if (!o || !o.custom) throw Object.assign(new Error('Only custom extensions can be removed'), { status: 400 });
    delete this.state.extensions[id]; this.save();
  }

  // ACP `mcpServers` for a session, filtered by what the agent supports.
  // stdio is mandatory in ACP; http/sse only when advertised in mcpCapabilities.
  forSession(cwd, mcpCaps) {
    mcpCaps = mcpCaps || {};
    const out = [];
    for (const id of this.ids()) {
      const o = this.state.extensions[id] || {};
      if (!o.enabled) continue;
      const d = this.def(id); if (!d) continue;
      const secrets = o.secrets || {};
      const pairs = (obj) => Object.entries(obj || {}).map(([name, val]) => ({ name, ...fill(val, secrets, cwd) })).filter(p => !p.missing).map(p => ({ name: p.name, value: p.v }));
      if (d.transport === 'stdio') {
        out.push({ name: id, command: d.command, args: (d.args || []).map(a => fill(a, secrets, cwd).v), env: pairs(d.env) });
      } else if ((d.transport === 'http' && mcpCaps.http) || (d.transport === 'sse' && mcpCaps.sse)) {
        out.push({ type: d.transport, name: id, url: fill(d.url, secrets, cwd).v, headers: pairs(d.headers) });
      }
    }
    return out;
  }
}

module.exports = { Extensions, CATALOG };
