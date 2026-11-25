#!/usr/bin/env node
'use strict';
/*
 * agy-web — an opencode-serve style web interface for the Antigravity CLI.
 * Usage: agy-web [--port 4097] [--hostname 127.0.0.1] [--no-auth] [--password X] [--open]
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const zlib = require('zlib');
const fsp = fs.promises;
const { spawn, execFile } = require('child_process');
const { URL } = require('url');
const { WebSocketServer } = require('ws');
const { Sessions, AGY_DIR } = require('./sessions');
const { Agents } = require('./agents');
const { Extensions } = require('./extensions');

// ---------------- config ----------------
const argv = process.argv.slice(2);
function flag(name, def) {
  const i = argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  if (v === undefined || v.startsWith('--')) return true;
  return v;
}
if (flag('help')) {
  console.log(`agy-web [options]
  --port 4097            listen port (env AGY_WEB_PORT)
  --hostname 127.0.0.1   bind address, 0.0.0.0 for LAN/server (env AGY_WEB_HOST)
  --password PASS        server password (env AGY_WEB_PASSWORD, default: generated)
  --no-auth              disable the password (only on trusted networks)
  --tls-cert FILE --tls-key FILE   serve HTTPS directly (env AGY_WEB_TLS_CERT / AGY_WEB_TLS_KEY)
  --trust-proxy          use X-Forwarded-For / -Proto from a reverse proxy (env AGY_WEB_TRUST_PROXY=1)
  --cors ORIGINS         extra allowed origins, comma separated (env AGY_WEB_CORS)
  --dir PROJECT          add a project directory
  --open                 open the browser (Termux)`);
  process.exit(0);
}
const HOME = os.homedir();
const DATA_DIR = process.env.AGY_WEB_DATA || path.join(HOME, '.local', 'share', 'agy-web');
fs.mkdirSync(DATA_DIR, { recursive: true });
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const config = (() => { try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch (_) { return {}; } })();
if (!config.password) config.password = crypto.randomBytes(18).toString('base64url');
if (!config.secret) config.secret = crypto.randomBytes(32).toString('hex');
fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 1), { mode: 0o600 });

const PORT = parseInt(flag('port', process.env.AGY_WEB_PORT || config.port || 4097), 10);
const HOST = flag('hostname', process.env.AGY_WEB_HOST || config.hostname || '127.0.0.1');
const PASSWORD = String(flag('password', process.env.AGY_WEB_PASSWORD || config.password));
const NO_AUTH = !!flag('no-auth', process.env.AGY_WEB_NO_AUTH === '1' || config.noAuth);
const TLS_CERT = flag('tls-cert', process.env.AGY_WEB_TLS_CERT || config.tlsCert || '');
const TLS_KEY = flag('tls-key', process.env.AGY_WEB_TLS_KEY || config.tlsKey || '');
const TRUST_PROXY = !!flag('trust-proxy', process.env.AGY_WEB_TRUST_PROXY === '1' || config.trustProxy);
// Origins allowed to call the API cross-origin with a bearer token (the mobile app's WebView).
const CORS_ORIGINS = new Set(['https://appassets.androidplatform.net', 'capacitor://localhost', 'https://localhost', 'ionic://localhost']
  .concat(String(flag('cors', process.env.AGY_WEB_CORS || config.cors || '')).split(',').map(s => s.trim()).filter(s => s && s !== 'true')));
const PUBLIC = path.join(__dirname, '..', 'public');
const NM = path.join(__dirname, '..', 'node_modules');
const VERSION = require('../package.json').version;

const sessions = new Sessions(DATA_DIR);
const agents = new Agents({ state: sessions.state, save: () => sessions.save(), cwd: HOME, version: VERSION });
const extensions = new Extensions({ state: sessions.state, save: () => sessions.save() });
sessions.attach(agents, extensions);
const startDir = flag('dir', null);
if (startDir && startDir !== true) sessions.addProject(path.resolve(String(startDir)));
function overallStatus() {
  const st = agents.enabledIds().map(id => (agents.clients.get(id) || {}).status || 'stopped');
  if (st.includes('ready')) return 'ready';
  if (st.includes('starting')) return 'starting';
  return st.length ? 'error' : 'stopped';
}

// ---------------- auth ----------------
const TOKEN = crypto.createHmac('sha256', config.secret).update(PASSWORD).digest('hex');
function parseCookies(h) { const o = {}; (h || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }); return o; }
function safeEq(a, b) { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); }
function authed(req, url) {
  if (NO_AUTH) return true;
  const c = parseCookies(req.headers.cookie);
  if (c.agyweb && safeEq(c.agyweb, TOKEN)) return true;
  const h = req.headers.authorization || '';
  if (h.startsWith('Basic ')) {
    const [, pw] = Buffer.from(h.slice(6), 'base64').toString().split(':');
    if (pw && safeEq(pw, PASSWORD)) return true;
  }
  if (h.startsWith('Bearer ') && (safeEq(h.slice(7), PASSWORD) || safeEq(h.slice(7), TOKEN))) return true;
  if (url && url.searchParams.get('token') && safeEq(url.searchParams.get('token'), TOKEN)) return true;
  return false;
}
const isHttps = req => !!(req.socket && req.socket.encrypted) || (TRUST_PROXY && /^https/i.test(String(req.headers['x-forwarded-proto'] || '')));
const cookieFor = req => `agyweb=${TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 365}${isHttps(req) ? '; Secure' : ''}`;
// 10 wrong passwords within 10 minutes → that IP is locked out for 10 minutes.
const loginFails = new Map(); // ip -> {n, first, until}
const clientIp = req => (TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || (req.socket && req.socket.remoteAddress) || '?';
function loginBlocked(ip) { const f = loginFails.get(ip); return !!(f && f.until && f.until > Date.now()); }
function loginFailed(ip) {
  const now = Date.now();
  let f = loginFails.get(ip);
  if (!f || now - f.first > 10 * 60000) f = { n: 0, first: now, until: 0 };
  if (++f.n >= 10) f.until = now + 10 * 60000;
  loginFails.set(ip, f);
  if (loginFails.size > 1000) for (const [k, v] of loginFails) if (now - v.first > 20 * 60000) loginFails.delete(k);
}

// ---------------- helpers ----------------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
function send(res, code, body, type) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  const payload = isObj ? JSON.stringify(body) : body;
  const headers = { 'Content-Type': type || (isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8'), 'Cache-Control': 'no-store' };
  // Compress large JSON for remote (LAN) clients; on loopback the CPU cost isn't worth it.
  const req = res.req;
  if (isObj && payload.length > 16384 && req && !isLoopback(req) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    return zlib.gzip(payload, { level: 5 }, (err, gz) => {
      if (err) { res.writeHead(code, headers); return res.end(payload); }
      res.writeHead(code, Object.assign(headers, { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }));
      res.end(gz);
    });
  }
  res.writeHead(code, headers);
  res.end(payload);
}
function isLoopback(req) { const a = (req.socket && req.socket.remoteAddress) || ''; return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; }
function readBody(req, limit = 40 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { const s = Buffer.concat(chunks).toString('utf8'); if (!s) return resolve({}); try { resolve(JSON.parse(s)); } catch (e) { reject(new Error('invalid JSON')); } });
    req.on('error', reject);
  });
}
function serveFile(res, file, extraHeaders) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    res.writeHead(200, Object.assign({ 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache' }, extraHeaders || {}));
    fs.createReadStream(file).pipe(res);
  });
}
// App + vendor assets: ETag revalidation (304) and gzip, compressed once and kept in memory.
const COMPRESSIBLE = /\.(js|mjs|css|html|svg|json|webmanifest|txt)$/i;
const gzCache = new Map(); // file -> {key, gz}
function serveAsset(req, res, file, extraHeaders) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const etag = `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const base = Object.assign({ 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding' }, extraHeaders || {});
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, base); return res.end(); }
    const wantGz = COMPRESSIBLE.test(file) && st.size > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (!wantGz) { res.writeHead(200, Object.assign(base, { 'Content-Length': st.size })); return fs.createReadStream(file).pipe(res); }
    const c = gzCache.get(file);
    if (c && c.key === etag) { res.writeHead(200, Object.assign(base, { 'Content-Encoding': 'gzip', 'Content-Length': c.gz.length })); return res.end(c.gz); }
    fs.readFile(file, (e2, buf) => {
      if (e2) return send(res, 500, 'read error');
      zlib.gzip(buf, { level: 9 }, (e3, gz) => {
        if (e3) { res.writeHead(200, Object.assign(base, { 'Content-Length': buf.length })); return res.end(buf); }
        gzCache.set(file, { key: etag, gz });
        res.writeHead(200, Object.assign(base, { 'Content-Encoding': 'gzip', 'Content-Length': gz.length }));
        res.end(gz);
      });
    });
  });
}
function run(cmd, args, opts = {}) {
  return new Promise(resolve => {
    const env = Object.assign({}, process.env); for (const k of Object.keys(env)) if (k.startsWith('ANTIGRAVITY_')) delete env[k];
    execFile(cmd, args, Object.assign({ maxBuffer: 32 * 1024 * 1024, timeout: 60000, env }, opts), (err, stdout, stderr) => resolve({ code: err ? (err.code || 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}
const stripAnsi = s => s.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').replace(/\r/g, '');
const VENDOR = require('./vendor');

// ---------------- file search ----------------
const IGNORE = new Set(['.git', 'node_modules', '.next', 'dist', 'build', '.cache', '__pycache__', '.venv', 'venv', '.gradle', '.dart_tool', 'target', '.idea', '.turbo', 'coverage', '.pytest_cache']);
const fileCache = new Map();
async function listProjectFiles(cwd) {
  const c = fileCache.get(cwd);
  if (c && Date.now() - c.at < 20000) return c.files;
  let files = [];
  const g = await run('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd, timeout: 15000 });
  if (g.code === 0 && g.stdout.trim()) files = g.stdout.split('\n').filter(Boolean).slice(0, 50000);
  else {
    const walk = async (dir, rel, depth) => {
      if (files.length > 20000 || depth > 8) return;
      let ents; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch (_) { return; }
      for (const e of ents) {
        if (IGNORE.has(e.name)) continue;
        const r = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) await walk(path.join(dir, e.name), r, depth + 1);
        else if (e.isFile()) files.push(r);
      }
    };
    await walk(cwd, '', 0);
  }
  fileCache.set(cwd, { at: Date.now(), files });
  return files;
}
function fuzzyScore(q, s) {
  q = q.toLowerCase(); const l = s.toLowerCase();
  if (!q) return 1;
  const base = l.slice(l.lastIndexOf('/') + 1);
  if (base === q) return 1000;
  if (base.startsWith(q)) return 800 - base.length;
  const i = l.indexOf(q); if (i >= 0) return 500 - i - l.length / 10;
  let qi = 0, score = 0, last = -1;
  for (let k = 0; k < l.length && qi < q.length; k++) if (l[k] === q[qi]) { score += (k === last + 1) ? 3 : 1; last = k; qi++; }
  return qi === q.length ? score - l.length / 20 : -1;
}

// ---------------- SSE ----------------
const clients = new Set();
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) { try { c.write(msg); } catch (_) {} }
}
sessions.on('update', (id, update) => broadcast('update', { id, update }));
sessions.on('list', () => broadcast('list', {}));
sessions.on('projects', () => broadcast('projects', sessions.state.projects));
sessions.on('attention', (id, kind, text) => broadcast('attention', { id, kind, text }));
// agent status changes → one coalesced 'agents' event (+ legacy 'acp' overall status)
let agentsT = null;
function pushAgents() { if (agentsT) return; agentsT = setTimeout(() => { agentsT = null; broadcast('agents', agents.list()); broadcast('acp', { status: overallStatus() }); }, 150); }
agents.on('status', pushAgents);
agents.on('changed', () => { pushAgents(); broadcast('list', {}); });
setInterval(() => { for (const c of clients) { try { c.write('event: ping\ndata: {}\n\n'); } catch (_) {} } }, 20000);

// ---------------- terminals ----------------
const terms = new Map(); // id -> {id, cwd, title, proc, buf, sockets:Set, exited}
let termSeq = 0;
function createTerm(cwd, rows, cols) {
  const id = 't' + (++termSeq) + '-' + Date.now().toString(36);
  const env = Object.assign({}, process.env); for (const k of Object.keys(env)) if (k.startsWith('ANTIGRAVITY_')) delete env[k];
  const shell = sessions.state.settings.terminalShell || process.env.SHELL || ['/data/data/com.termux/files/usr/bin/bash', '/bin/bash', '/bin/sh'].find(f => fs.existsSync(f));
  const proc = spawn('python3', [path.join(__dirname, 'pty-bridge.py'), cwd, shell, String(rows || 24), String(cols || 80)], { cwd, env, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
  const t = { id, cwd, title: path.basename(cwd), proc, buf: '', sockets: new Set(), exited: false, createdAt: Date.now() };
  proc.stdout.on('data', d => {
    const s = d.toString('utf8');
    t.buf = (t.buf + s).slice(-200000);
    for (const ws of t.sockets) try { ws.send(s); } catch (_) {}
  });
  proc.stderr.on('data', d => { for (const ws of t.sockets) try { ws.send(d.toString()); } catch (_) {} });
  proc.on('exit', code => {
    t.exited = true;
    for (const ws of t.sockets) try { ws.send(`\r\n\x1b[90m[process exited with code ${code}]\x1b[0m\r\n`); ws.close(); } catch (_) {}
    terms.delete(id);
    broadcast('terminals', listTerms());
  });
  terms.set(id, t);
  broadcast('terminals', listTerms());
  return t;
}
function listTerms() { return [...terms.values()].map(t => ({ id: t.id, cwd: t.cwd, title: t.title, createdAt: t.createdAt })); }

// ---------------- info ----------------
let infoCache = null;
async function getInfo(force) {
  if (infoCache && !force && Date.now() - infoCache.at < 60000) return infoCache.data;
  const hasAgy = agents.installed('agy');
  const none = { stdout: '', stderr: '' };
  const [ver, mcp, plugins] = hasAgy ? await Promise.all([run('agy', ['--version']), run('agy', ['mcp', 'list']), run('agy', ['plugin', 'list'])]) : [none, none, none];
  const skills = [];
  const skillDirs = [path.join(HOME, '.agents', 'skills'), path.join(AGY_DIR, 'skills'), path.join(AGY_DIR, 'builtin', 'skills')];
  for (const d of skillDirs) {
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (_) {}
    for (const e of ents) {
      if (!e.isDirectory()) continue;
      const f = path.join(d, e.name, 'SKILL.md');
      let desc = '', name = e.name;
      try {
        const txt = fs.readFileSync(f, 'utf8').slice(0, 3000);
        const nm = txt.match(/^name:\s*(.+)$/m); if (nm) name = nm[1].trim();
        const dm = txt.match(/^description:\s*>?-?\s*\n?([\s\S]*?)\n[a-z-]+:/m); if (dm) desc = dm[1].replace(/\s+/g, ' ').trim();
      } catch (_) { continue; }
      skills.push({ name, description: desc.slice(0, 300), path: f, scope: d.includes('builtin') ? 'builtin' : d.includes('.agents') ? 'user' : 'agy' });
    }
  }
  let settings = {}; try { settings = JSON.parse(fs.readFileSync(path.join(AGY_DIR, 'settings.json'), 'utf8')); } catch (_) {}
  const ac = agents.clients.get('agy');
  const data = {
    version: VERSION, agyVersion: stripAnsi(ver.stdout).trim(), home: HOME, agyDir: AGY_DIR, dataDir: DATA_DIR,
    hostname: HOST, port: PORT, platform: process.platform, node: process.version, tls: !!(TLS_CERT && TLS_KEY), auth: !NO_AUTH,
    hasAgy, mcp: stripAnsi(mcp.stdout + mcp.stderr).trim(), plugins: stripAnsi(plugins.stdout + plugins.stderr).trim(),
    skills, agySettings: settings, agents: agents.list(),
    acp: ac ? { status: ac.status, agentInfo: ac.initResult && ac.initResult.agentInfo, authMethods: ac.initResult && ac.initResult.authMethods, capabilities: ac.initResult && ac.initResult.agentCapabilities, stderr: ac.stderrTail.slice(-1500) } : { status: 'stopped' },
  };
  infoCache = { at: Date.now(), data };
  return data;
}

// ---------------- routes ----------------
const routes = [];
function route(method, pattern, fn) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, fn });
}
function ok(v) { return v === undefined ? { ok: true } : v; }

route('GET', '/api/health', async () => ({ ok: true, version: VERSION, acp: overallStatus() }));
route('GET', '/api/bootstrap', async () => ({
  version: VERSION, home: HOME, acp: overallStatus(), projects: sessions.state.projects, settings: sessions.state.settings,
  terminals: listTerms(), auth: !NO_AUTH, agents: agents.list(), defaultAgent: agents.defaultAgent(),
}));
route('GET', '/api/info', async (req, url) => getInfo(url.searchParams.get('force') === '1'));
route('POST', '/api/acp/restart', async () => { for (const id of agents.enabledIds()) agents.restart(id); return ok(); });
route('GET', '/api/acp/log', async () => { const c = agents.clients.get('agy'); return { stderr: c ? c.stderrTail : '' }; });

// agents (ACP backends)
route('GET', '/api/agents', async () => agents.list());
route('POST', '/api/agents', async (req, url, body) => { const id = agents.addCustom(body); return { id }; });
route('PATCH', '/api/agents/:id', async (req, url, body, p) => { agents.update(p.id, body || {}); return agents.list().find(a => a.id === p.id); });
route('DELETE', '/api/agents/:id', async (req, url, body, p) => { agents.removeCustom(p.id); return ok(); });
route('POST', '/api/agents/:id/restart', async (req, url, body, p) => { agents.restart(p.id); return ok(); });
route('POST', '/api/agents/:id/stop', async (req, url, body, p) => { agents.stop(p.id); return ok(); });
route('GET', '/api/agents/:id/log', async (req, url, body, p) => { const c = agents.clients.get(p.id); return { stderr: c ? c.stderrTail : '' }; });
// agent-native MCP listing (read-only), for agents that have such a command
const NATIVE_MCP = { agy: ['mcp', 'list'], opencode: ['mcp', 'list'], gemini: ['mcp', 'list'], qwen: ['mcp', 'list'], claude: null };
route('GET', '/api/agents/:id/mcp', async (req, url, body, p) => {
  const d = agents.def(p.id); const args = NATIVE_MCP[p.id];
  if (!d || !args || !agents.installed(p.id)) return { output: '' };
  const bin = p.id === 'claude' ? 'claude' : d.command;
  const r = await run(bin, args, { timeout: 30000 });
  return { output: stripAnsi(r.stdout + r.stderr).trim() };
});

// shared MCP extensions (injected into every session of every agent)
route('GET', '/api/extensions', async () => extensions.list());
route('POST', '/api/extensions', async (req, url, body) => ({ id: extensions.addCustom(body || {}) }));
route('PATCH', '/api/extensions/:id', async (req, url, body, p) => { extensions.update(p.id, body || {}); return extensions.list().find(x => x.id === p.id); });
route('DELETE', '/api/extensions/:id', async (req, url, body, p) => { extensions.remove(p.id); return ok(); });

// projects
route('GET', '/api/projects', async () => sessions.state.projects);
route('POST', '/api/projects', async (req, url, body) => {
  const dir = path.resolve(String(body.path || '').replace(/^~(?=$|\/)/, HOME));
  if (body.create) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw Object.assign(new Error('Not a directory: ' + dir), { status: 400 });
  return sessions.addProject(dir);
});
route('PATCH', '/api/projects', async (req, url, body) => { sessions.updateProject(body.path, body.patch || {}); return ok(); });
route('DELETE', '/api/projects', async (req, url) => { sessions.removeProject(url.searchParams.get('path')); return ok(); });

// settings (server-side defaults)
route('GET', '/api/settings', async () => sessions.state.settings);
route('PATCH', '/api/settings', async (req, url, body) => { Object.assign(sessions.state.settings, body || {}); sessions.save(); return sessions.state.settings; });

// sessions
route('GET', '/api/sessions', async (req, url) => {
  const list = await sessions.list(url.searchParams.get('force') === '1');
  const cwd = url.searchParams.get('cwd');
  return cwd ? list.filter(s => s.cwd === cwd) : list;
});
route('POST', '/api/sessions', async (req, url, body) => {
  const s = await sessions.create(body.cwd, { agent: body.agent, model: body.model, mode: body.mode });
  if (body.prompt && body.prompt.length) sessions.prompt(s.id, body.prompt).catch(() => {});
  return s;
});
route('GET', '/api/sessions/:id', async (req, url, body, p) => sessions.ensureLoaded(p.id, url.searchParams.get('cwd') || undefined, url.searchParams.get('agent') || undefined));
route('PATCH', '/api/sessions/:id', async (req, url, body, p) => { sessions.setMeta(p.id, body); if (body.title !== undefined) sessions.emitUpdate(p.id, { sessionUpdate: 'x_meta', meta: { customTitle: body.title } }); return ok(); });
route('DELETE', '/api/sessions/:id', async (req, url, body, p) => { await sessions.remove(p.id); return ok(); });
route('POST', '/api/sessions/:id/prompt', async (req, url, body, p) => sessions.prompt(p.id, body.prompt || [{ type: 'text', text: String(body.text || '') }], { steer: !!body.steer }));
route('POST', '/api/sessions/:id/cancel', async (req, url, body, p) => { await sessions.cancel(p.id); return ok(); });
route('POST', '/api/sessions/:id/mode', async (req, url, body, p) => { await sessions.setMode(p.id, body.modeId); return ok(); });
route('POST', '/api/sessions/:id/model', async (req, url, body, p) => { await sessions.setModel(p.id, body.modelId); return ok(); });
route('POST', '/api/sessions/:id/config', async (req, url, body, p) => ok(await sessions.setConfig(p.id, body.configId, body.value)));
route('POST', '/api/sessions/:id/permission', async (req, url, body, p) => { sessions.respondPermission(p.id, body.permissionId, body.optionId, !!body.always); return ok(); });
route('POST', '/api/sessions/:id/auto-approve', async (req, url, body, p) => { sessions.setAutoApprove(p.id, !!body.enabled); return ok(); });
route('DELETE', '/api/sessions/:id/queue/:qid', async (req, url, body, p) => { sessions.removeQueued(p.id, p.qid); return ok(); });
route('POST', '/api/sessions/:id/shell', async (req, url, body, p) => { await sessions.ensureLoaded(p.id).catch(() => {}); return { id: sessions.shell(p.id, String(body.command || '')) }; });
route('POST', '/api/shell/:sid/kill', async (req, url, body, p) => { sessions.killShell(p.sid); return ok(); });
route('GET', '/api/sessions/:id/changes', async (req, url, body, p) => sessions.changes(p.id));
route('POST', '/api/sessions/:id/revert', async (req, url, body, p) => {
  if (body.toolCallId) return { files: sessions.revertTool(p.id, body.toolCallId) };
  if (body.path) { sessions.revertFile(p.id, body.path); return ok(); }
  const ch = sessions.changes(p.id); for (const c of ch) sessions.revertFile(p.id, c.path); return { files: ch.map(c => c.path) };
});

// files
function resolvePath(p, cwd) { p = String(p || '').replace(/^file:\/\//, '').replace(/^~(?=$|\/)/, HOME); return path.resolve(cwd || HOME, p); }
route('GET', '/api/fs/list', async (req, url) => {
  const dir = resolvePath(url.searchParams.get('path') || HOME);
  const showHidden = url.searchParams.get('hidden') === '1';
  const ents = await fsp.readdir(dir, { withFileTypes: true });
  const out = [];
  for (const e of ents) {
    if (!showHidden && e.name.startsWith('.')) continue;
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) { try { isDir = (await fsp.stat(path.join(dir, e.name))).isDirectory(); } catch (_) {} }
    out.push({ name: e.name, path: path.join(dir, e.name), dir: isDir, ignored: IGNORE.has(e.name) });
  }
  out.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
  return { path: dir, parent: path.dirname(dir), entries: out };
});
route('GET', '/api/fs/read', async (req, url) => {
  const f = resolvePath(url.searchParams.get('path'), url.searchParams.get('cwd'));
  const st = await fsp.stat(f);
  if (st.isDirectory()) throw Object.assign(new Error('Is a directory'), { status: 400 });
  const ext = path.extname(f).toLowerCase();
  if (/\.(png|jpe?g|gif|webp|svg|ico|bmp)$/.test(ext)) return { path: f, size: st.size, kind: 'image' };
  if (st.size > 2 * 1024 * 1024) return { path: f, size: st.size, kind: 'large' };
  const buf = await fsp.readFile(f);
  if (buf.subarray(0, 8000).includes(0)) return { path: f, size: st.size, kind: 'binary' };
  return { path: f, size: st.size, kind: 'text', content: buf.toString('utf8'), mtime: st.mtimeMs };
});
route('PUT', '/api/fs/write', async (req, url, body) => { const f = resolvePath(body.path); await fsp.mkdir(path.dirname(f), { recursive: true }); await fsp.writeFile(f, String(body.content ?? '')); fileCache.clear(); return ok(); });
route('POST', '/api/fs/mkdir', async (req, url, body) => { const f = resolvePath(body.path); await fsp.mkdir(f, { recursive: true }); return { path: f }; });
route('GET', '/api/fs/search', async (req, url) => {
  const cwd = resolvePath(url.searchParams.get('cwd'));
  const q = (url.searchParams.get('q') || '').trim();
  const files = await listProjectFiles(cwd);
  const dirs = new Set(); for (const f of files) { const i = f.lastIndexOf('/'); if (i > 0) dirs.add(f.slice(0, i) + '/'); }
  const pool = files.concat([...dirs]);
  const scored = [];
  for (const f of pool) { const s = fuzzyScore(q, f); if (s >= 0) scored.push([s, f]); }
  scored.sort((a, b) => b[0] - a[0] || a[1].length - b[1].length);
  return scored.slice(0, 50).map(x => x[1]);
});

// git
route('GET', '/api/git/status', async (req, url) => {
  const cwd = resolvePath(url.searchParams.get('cwd'));
  const [st, br] = await Promise.all([run('git', ['status', '--porcelain=v1', '-uall'], { cwd }), run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd })]);
  if (st.code !== 0) return { repo: false };
  const files = st.stdout.split('\n').filter(Boolean).map(l => ({ status: l.slice(0, 2), path: l.slice(3).replace(/^"|"$/g, '') }));
  const ns = await run('git', ['diff', 'HEAD', '--numstat'], { cwd });
  const stats = {}; ns.stdout.split('\n').filter(Boolean).forEach(l => { const [a, d, f] = l.split('\t'); stats[f] = { add: +a || 0, del: +d || 0 }; });
  files.forEach(f => Object.assign(f, stats[f.path] || {}));
  return { repo: true, branch: br.stdout.trim(), files };
});
route('GET', '/api/git/diff', async (req, url) => {
  const cwd = resolvePath(url.searchParams.get('cwd'));
  const file = url.searchParams.get('path');
  let d = await run('git', ['diff', 'HEAD', '--', file], { cwd });
  if (!d.stdout.trim()) {
    const full = path.resolve(cwd, file);
    let content = ''; try { content = fs.readFileSync(full, 'utf8'); } catch (_) {}
    return { before: '', after: content, untracked: true };
  }
  const show = await run('git', ['show', 'HEAD:' + file], { cwd });
  let after = ''; try { after = fs.readFileSync(path.resolve(cwd, file), 'utf8'); } catch (_) {}
  return { before: show.code === 0 ? show.stdout : '', after, patch: d.stdout };
});
route('GET', '/api/git/log', async (req, url) => {
  const cwd = resolvePath(url.searchParams.get('cwd'));
  const r = await run('git', ['log', '-30', '--pretty=format:%h%x09%an%x09%ar%x09%s'], { cwd });
  return r.stdout.split('\n').filter(Boolean).map(l => { const [hash, author, when, subject] = l.split('\t'); return { hash, author, when, subject }; });
});

// terminals
route('GET', '/api/terminals', async () => listTerms());
route('POST', '/api/terminals', async (req, url, body) => { const t = createTerm(resolvePath(body.cwd || HOME), body.rows, body.cols); return { id: t.id, cwd: t.cwd, title: t.title }; });
route('PATCH', '/api/terminals/:id', async (req, url, body, p) => { const t = terms.get(p.id); if (t && body.title) { t.title = String(body.title); broadcast('terminals', listTerms()); } return ok(); });
route('DELETE', '/api/terminals/:id', async (req, url, body, p) => { const t = terms.get(p.id); if (t) { try { t.proc.kill('SIGTERM'); } catch (_) {} } return ok(); });

// agy management
route('POST', '/api/agy/mcp', async (req, url, body) => { const args = ['mcp'].concat((body.args || []).map(String)); const r = await run('agy', args); infoCache = null; return { code: r.code, output: stripAnsi(r.stdout + r.stderr) }; });
route('POST', '/api/agy/plugin', async (req, url, body) => { const args = ['plugin'].concat((body.args || []).map(String)); const r = await run('agy', args, { timeout: 180000 }); infoCache = null; return { code: r.code, output: stripAnsi(r.stdout + r.stderr) }; });
route('GET', '/api/agy/changelog', async () => { const r = await run('agy', ['changelog']); return { output: stripAnsi(r.stdout + r.stderr) }; });

// ---------------- server ----------------
const LOGIN_HTML = fs.readFileSync(path.join(PUBLIC, 'login.html'), 'utf8');
const SECURITY_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'SAMEORIGIN' };
async function handler(req, res) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (_) { return send(res, 400, 'bad url'); }
  const p = url.pathname;
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);

  // CORS for the mobile app (token auth only — cookies are never accepted cross-origin)
  const origin = req.headers.origin;
  if (origin && CORS_ORIGINS.has(origin) && p.startsWith('/api/')) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  }
  if (p === '/api/health') return send(res, 200, { ok: true, version: VERSION, acp: overallStatus() });

  // login (with brute-force throttling per client IP)
  if ((p === '/api/login' || p === '/api/auth/token') && req.method === 'POST') {
    const ip = clientIp(req);
    if (loginBlocked(ip)) return send(res, 429, { error: 'Too many attempts, try again later' });
    const body = await readBody(req).catch(() => ({}));
    if (NO_AUTH || (body.password && safeEq(body.password, PASSWORD))) {
      loginFails.delete(ip);
      // /api/auth/token: for apps (bearer token, no cookie); /api/login: browser cookie
      if (p === '/api/auth/token') return send(res, 200, { token: NO_AUTH ? '' : TOKEN, version: VERSION, auth: !NO_AUTH });
      res.writeHead(200, { 'Set-Cookie': cookieFor(req), 'Content-Type': 'application/json' }); return res.end('{"ok":true}');
    }
    loginFailed(ip);
    return send(res, 401, { error: 'Wrong password' });
  }
  if (url.searchParams.get('key')) {
    const ip = clientIp(req);
    if (!loginBlocked(ip) && safeEq(url.searchParams.get('key'), PASSWORD)) {
      loginFails.delete(ip);
      url.searchParams.delete('key');
      res.writeHead(302, { 'Set-Cookie': cookieFor(req), Location: url.pathname + (url.search || '') + (url.hash || '') });
      return res.end();
    }
    loginFailed(ip);
  }
  const isPublicAsset = p === '/manifest.webmanifest' || p.startsWith('/icons/') || p === '/sw.js';
  if (!isPublicAsset && !authed(req, url)) {
    if (p.startsWith('/api/')) return send(res, 401, { error: 'unauthorized' });
    return send(res, 200, LOGIN_HTML, 'text/html; charset=utf-8');
  }
  if (p === '/api/logout') { res.writeHead(302, { 'Set-Cookie': 'agyweb=; Path=/; Max-Age=0', Location: '/' }); return res.end(); }

  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(`event: hello\ndata: ${JSON.stringify({ acp: overallStatus(), version: VERSION })}\n\n`);
    res.write(`event: agents\ndata: ${JSON.stringify(agents.list())}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (p === '/api/fs/raw') {
    const f = resolvePath(url.searchParams.get('path'), url.searchParams.get('cwd'));
    return serveFile(res, f);
  }
  if (p.startsWith('/api/')) {
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = p.match(r.re);
      if (!m) continue;
      const params = {}; r.keys.forEach((k, i) => params[k] = decodeURIComponent(m[i + 1]));
      try {
        const body = (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') ? await readBody(req) : {};
        const out = await r.fn(req, url, body, params);
        return send(res, 200, out === undefined ? { ok: true } : out);
      } catch (e) {
        return send(res, e.status || (e.code === 'ENOENT' ? 404 : 500), { error: e.message || String(e) });
      }
    }
    return send(res, 404, { error: 'not found' });
  }
  if (p.startsWith('/vendor/')) {
    const v = VENDOR[p.slice(8)];
    if (!v) return send(res, 404, 'Not found');
    return serveAsset(req, res, path.join(NM, v), { 'Cache-Control': 'public, max-age=86400' });
  }
  // static
  let f = path.normalize(path.join(PUBLIC, decodeURIComponent(p)));
  if (!f.startsWith(PUBLIC)) return send(res, 403, 'Forbidden');
  if (p === '/' || !path.extname(p)) f = path.join(PUBLIC, 'index.html');
  return serveAsset(req, res, f, p === '/sw.js' ? { 'Service-Worker-Allowed': '/' } : null);
}
let server;
if (TLS_CERT && TLS_KEY && TLS_CERT !== true && TLS_KEY !== true) {
  server = require('https').createServer({ cert: fs.readFileSync(String(TLS_CERT)), key: fs.readFileSync(String(TLS_KEY)) }, handler);
} else server = http.createServer(handler);

// websocket terminals
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  let url; try { url = new URL(req.url, 'http://localhost'); } catch (_) { return socket.destroy(); }
  if (!url.pathname.startsWith('/api/terminals/') || !authed(req, url)) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy(); }
  const id = decodeURIComponent(url.pathname.split('/')[3] || '');
  const t = terms.get(id);
  if (!t) { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); return socket.destroy(); }
  wss.handleUpgrade(req, socket, head, ws => {
    t.sockets.add(ws);
    if (t.buf) ws.send(t.buf);
    ws.on('message', (data, isBinary) => {
      const s = data.toString();
      if (!isBinary && s.startsWith('\x00{')) {
        try { const m = JSON.parse(s.slice(1)); if (m.type === 'resize' && m.rows && m.cols) t.proc.stdio[3].write(`resize ${m.rows | 0} ${m.cols | 0}\n`); } catch (_) {}
        return;
      }
      try { t.proc.stdin.write(s); } catch (_) {}
    });
    ws.on('close', () => t.sockets.delete(ws));
  });
});

// Start only the default agent at boot so RAM stays low on phones;
// other enabled agents start lazily when first opened or used.
const defAgent = agents.defaultAgent();
if (agents.usable(defAgent)) {
  try {
    const c = agents.client(defAgent);
    c.on('stderr', d => { if (process.env.AGY_WEB_DEBUG) process.stderr.write(`[${defAgent}] ` + d); });
    c.start().catch(e => console.error(`[agy-web] failed to start ${defAgent}:`, e.message));
  } catch (e) { console.error('[agy-web]', e.message); }
}

server.listen(PORT, HOST, () => {
  try { fs.writeFileSync(path.join(DATA_DIR, 'server.pid'), String(process.pid)); } catch (_) {}
  const shown = HOST === '0.0.0.0' ? '127.0.0.1' : HOST;
  const scheme = TLS_CERT && TLS_KEY && TLS_CERT !== true ? 'https' : 'http';
  console.log(`agy-web ${VERSION} listening on ${scheme}://${shown}:${PORT}`);
  console.log(`agents: ${agents.enabledIds().join(', ') || 'none enabled'}`);
  const loopback = HOST === '127.0.0.1' || HOST === 'localhost' || HOST === '::1';
  if (NO_AUTH && !loopback) console.warn('WARNING: --no-auth on a non-loopback address: anyone on the network can run agents and shell commands on this machine.');
  if (!loopback && scheme === 'http') console.warn('NOTE: serving plain HTTP on the network. Put it behind HTTPS (reverse proxy or --tls-cert/--tls-key) for anything beyond a trusted LAN.');
  if (!NO_AUTH) {
    console.log(`server password ${PASSWORD}`);
    console.log(`open: ${scheme}://${shown}:${PORT}/?key=${encodeURIComponent(PASSWORD)}`);
  }
  if (flag('open')) spawn('termux-open-url', [`${scheme}://${shown}:${PORT}/` + (NO_AUTH ? '' : `?key=${encodeURIComponent(PASSWORD)}`)], { stdio: 'ignore', detached: true }).on('error', () => {});
});

function shutdown() {
  try { sessions.flushSnapshots(); } catch (_) {}
  agents.stopAll();
  for (const t of terms.values()) try { t.proc.kill(); } catch (_) {}
  server.close();
  setTimeout(() => process.exit(0), 300).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', e => console.error('[agy-web] uncaught', e));
process.on('unhandledRejection', e => console.error('[agy-web] unhandled', e));
