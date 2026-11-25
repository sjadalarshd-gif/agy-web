'use strict';
// Session manager: bridges ACP sessions of many agents (agy, opencode, gemini, …) to agy-web clients.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const R = require('../public/js/reducer.js');

const HOME = process.env.HOME || '/root';
const AGY_DIR = process.env.AGY_APP_DATA_DIR || path.join(HOME, '.gemini', 'antigravity-cli');

function readJSON(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return d; } }
function writeJSON(f, v, mode) { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 1), mode ? { mode } : undefined); fs.renameSync(t, f); }
function readFileOrNull(p) { try { const st = fs.statSync(p); if (st.size > 4 * 1024 * 1024) return undefined; return fs.readFileSync(p, 'utf8'); } catch (_) { return null; } }
const err = (msg, status) => Object.assign(new Error(msg), { status });

class Sessions extends EventEmitter {
  constructor(dataDir) {
    super();
    this.dataDir = dataDir;
    this.stateFile = path.join(dataDir, 'state.json');
    this.state = readJSON(this.stateFile, {});
    this.state.projects = this.state.projects || [];
    this.state.meta = this.state.meta || {};
    this.state.settings = this.state.settings || {};
    this.sessions = new Map();      // id -> reducer state
    this.owner = new Map();         // id -> agent id (learned from listings / creation)
    this.loading = new Map();       // id -> Promise
    this.permWaiters = new Map();   // permId -> respond fn
    this.snapshots = new Map();     // id -> {baseline:{path:content|null}, tools:{toolId:{path:content|null}}}
    this.agentLists = new Map();    // agent id -> {at, items}
    this.shells = new Map();
    this.permSeq = 0;
  }

  // Wire up after construction (the agent + extension managers share this.state for persistence).
  attach(agents, extensions) {
    this.agents = agents;
    this.extensions = extensions;
    const wire = (id, acp) => {
      acp.on('notification', (method, params) => {
        if (method === 'session/update' && params) { if (!this.owner.has(params.sessionId)) this.owner.set(params.sessionId, id); this._onUpdate(params.sessionId, params.update); }
      });
      acp.on('request', (method, params, respond) => this._onRequest(id, method, params, respond));
      acp.on('ready', () => { this.agentLists.delete(id); this.emit('list'); });
      acp.on('exit', () => {
        for (const s of this.sessions.values()) {
          if (this.agentOf(s.id) !== id) continue;
          s.loaded = false;
          if (s.running) this.emitUpdate(s.id, { sessionUpdate: 'x_turn_end', stopReason: 'error', error: `${id} process exited` });
          for (const p of s.permissions) this.emitUpdate(s.id, { sessionUpdate: 'x_permission_remove', id: p.id });
        }
        for (const [pid, w] of this.permWaiters) if (this.agentOf(w.sid) === id) this.permWaiters.delete(pid);
      });
    };
    agents.on('client', wire);
    for (const [id, c] of agents.clients) wire(id, c);
  }

  save() { try { writeJSON(this.stateFile, this.state, 0o600); } catch (e) { console.error('save state', e.message); } }

  agentOf(id) { return this.owner.get(id) || (this.state.meta[id] || {}).agent || 'agy'; }
  acpFor(id) { return this.agents.client(this.agentOf(id)); }
  mcpFor(agentId, cwd) {
    if (!this.extensions) return [];
    const caps = this.agents.caps(agentId);
    return this.extensions.forSession(cwd, caps.mcpCapabilities);
  }

  // ---------- events ----------
  emitUpdate(id, update) {
    const s = this.sessions.get(id);
    if (s) R.apply(s, update);
    this.emit('update', id, update);
  }

  _onUpdate(id, update) {
    if (!update) return;
    let s = this.sessions.get(id);
    if (!s) { s = R.createSession(id, ''); s.agent = this.agentOf(id); this.sessions.set(id, s); }
    if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') this._snapshot(id, update);
    if (update.sessionUpdate === 'session_info_update' && update.title) this._touchList(id, { title: update.title });
    this.emitUpdate(id, update);
  }

  // Record file contents before an edit tool runs, so the review panel can diff and revert.
  _snapshot(id, u) {
    if (u.kind !== 'edit' && u.kind !== 'delete' && u.kind !== 'move' && !/write|edit|replace|create|delete|move|patch/i.test(u.name || u.title || '')) return;
    if (u.status === 'completed' || u.status === 'failed') return;
    const paths = new Set();
    for (const l of u.locations || []) if (l && l.path) paths.add(l.path);
    const inp = u.rawInput || u.args || {};
    for (const k of ['Path', 'path', 'TargetFile', 'file_path', 'filePath', 'AbsolutePath', 'file']) if (typeof inp[k] === 'string') paths.add(inp[k]);
    for (const c of u.content || []) if (c && c.type === 'diff' && c.path) paths.add(c.path);
    if (!paths.size) return;
    const s = this.sessions.get(id);
    let snap = this.snapshots.get(id) || this._loadSnap(id);
    snap.tools[u.toolCallId] = snap.tools[u.toolCallId] || {};
    let changed = false;
    for (let p of paths) {
      if (!path.isAbsolute(p)) { if (!s || !s.cwd) continue; p = path.resolve(s.cwd, p); }
      if (!(p in snap.tools[u.toolCallId])) { const c = readFileOrNull(p); if (c === undefined) continue; snap.tools[u.toolCallId][p] = c; changed = true; }
      if (!(p in snap.baseline)) { snap.baseline[p] = snap.tools[u.toolCallId][p]; changed = true; }
    }
    if (changed) { this.snapshots.set(id, snap); this._saveSnap(id); }
  }
  _snapFile(id) { return path.join(this.dataDir, 'snapshots', id.replace(/[^a-zA-Z0-9_-]/g, '') + '.json'); }
  _loadSnap(id) { const s = readJSON(this._snapFile(id), null) || { baseline: {}, tools: {} }; this.snapshots.set(id, s); return s; }
  // Snapshots live in memory; disk writes are debounced so a burst of edit tool
  // calls doesn't rewrite (possibly multi-MB) JSON synchronously each time.
  _saveSnap(id) {
    this.snapTimers = this.snapTimers || new Map();
    if (this.snapTimers.has(id)) return;
    this.snapTimers.set(id, setTimeout(() => this._writeSnap(id), 400));
  }
  _writeSnap(id) {
    const t = this.snapTimers && this.snapTimers.get(id);
    if (t) { clearTimeout(t); this.snapTimers.delete(id); }
    try { writeJSON(this._snapFile(id), this.snapshots.get(id)); } catch (_) {}
  }
  flushSnapshots() { if (this.snapTimers) for (const id of [...this.snapTimers.keys()]) this._writeSnap(id); }

  changes(id) {
    const snap = this.snapshots.get(id) || this._loadSnap(id);
    const out = [];
    for (const [p, before] of Object.entries(snap.baseline)) {
      const after = readFileOrNull(p);
      if (before === after) continue;
      out.push({ path: p, before, after, status: before === null ? 'added' : after === null ? 'deleted' : 'modified' });
    }
    return out;
  }

  revertFile(id, p) {
    const snap = this.snapshots.get(id) || this._loadSnap(id);
    if (!(p in snap.baseline)) throw new Error('no snapshot for ' + p);
    const before = snap.baseline[p];
    if (before === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, before); }
    return true;
  }

  revertTool(id, toolId) {
    const snap = this.snapshots.get(id) || this._loadSnap(id);
    const t = snap.tools[toolId];
    if (!t) throw new Error('no snapshot for this tool call');
    for (const [p, before] of Object.entries(t)) {
      if (before === null) { try { fs.unlinkSync(p); } catch (_) {} }
      else fs.writeFileSync(p, before);
    }
    return Object.keys(t);
  }

  // ---------- agent → client requests ----------
  _onRequest(agentId, method, params, respond) {
    if (method === 'session/request_permission') {
      const sid = params.sessionId;
      if (!this.owner.has(sid)) this.owner.set(sid, agentId);
      const tc = params.toolCall || {};
      const auto = this.autoApprove(sid);
      const allowOpt = (params.options || []).find(o => /^allow/.test(o.kind));
      const meta = this.state.meta[sid] || {};
      const always = (meta.alwaysAllow || []).includes(tc.name || tc.kind);
      if ((auto || always) && allowOpt) {
        respond({ outcome: { outcome: 'selected', optionId: allowOpt.optionId } });
        return;
      }
      const id = 'perm' + (++this.permSeq);
      this.permWaiters.set(id, { respond, sid, toolCall: tc, options: params.options || [] });
      if (tc.toolCallId) this._onUpdate(sid, Object.assign({}, tc, { sessionUpdate: 'tool_call_update' }));
      this.emitUpdate(sid, { sessionUpdate: 'x_permission_add', permission: { id, toolCall: tc, options: params.options || [], time: Date.now() } });
      this.emit('attention', sid, 'permission', tc.title || tc.name || 'Permission required');
      return;
    }
    respond(undefined, { code: -32601, message: 'Method not supported by agy-web: ' + method });
  }

  respondPermission(sid, permId, optionId, always) {
    const w = this.permWaiters.get(permId);
    if (!w) throw new Error('permission request expired');
    this.permWaiters.delete(permId);
    if (optionId) w.respond({ outcome: { outcome: 'selected', optionId } });
    else w.respond({ outcome: { outcome: 'cancelled' } });
    if (always) {
      const key = w.toolCall.name || w.toolCall.kind;
      const m = this.state.meta[sid] = this.state.meta[sid] || {};
      m.alwaysAllow = Array.from(new Set([...(m.alwaysAllow || []), key]));
      this.save();
    }
    this.emitUpdate(sid, { sessionUpdate: 'x_permission_remove', id: permId });
  }

  autoApprove(sid) {
    const m = this.state.meta[sid];
    if (m && typeof m.autoApprove === 'boolean') return m.autoApprove;
    return !!this.state.settings.autoApprove;
  }

  setAutoApprove(sid, v) {
    const m = this.state.meta[sid] = this.state.meta[sid] || {};
    m.autoApprove = !!v; this.save();
    this.emitUpdate(sid, { sessionUpdate: 'x_meta', meta: { autoApprove: !!v } });
    if (v) for (const [pid, w] of this.permWaiters) if (w.sid === sid) {
      const allow = w.options.find(o => /^allow/.test(o.kind));
      if (allow) this.respondPermission(sid, pid, allow.optionId);
    }
  }

  // ---------- listing ----------
  _touchList(id, patch) {
    for (const l of this.agentLists.values()) { const e = l.items.find(x => x.id === id); if (e) Object.assign(e, patch, { updatedAt: new Date().toISOString() }); }
    const m = this.state.meta[id];
    if (m && m.known) { m.known.updatedAt = new Date().toISOString(); if (patch.title) m.known.title = patch.title; }
    this.emit('list');
  }

  // Sessions of one agent: its own session/list when supported, otherwise the ones
  // agy-web created/remembered for it (e.g. Gemini CLI has no session/list).
  async _listAgent(agentId, force) {
    const cached = this.agentLists.get(agentId);
    if (cached && !force && Date.now() - cached.at < 15000) return cached.items;
    const known = Object.entries(this.state.meta).filter(([, m]) => m.agent === agentId && m.known && !m.deleted).map(([id, m]) => Object.assign({ id }, m.known));
    let acp;
    try { acp = this.agents.client(agentId); } catch (_) { return known; }
    // never let a slow / not-yet-started agent block the whole sidebar
    if (acp.status !== 'ready') {
      acp.start().catch(() => {});
      return (cached && cached.items) || known;
    }
    const caps = this.agents.caps(agentId);
    const items = [];
    if (caps.sessionCapabilities && caps.sessionCapabilities.list) {
      let cursor;
      try {
        for (let i = 0; i < 10 && items.length < 500; i++) {
          const r = await acp.call('session/list', cursor ? { cursor } : {}, 30000);
          for (const x of (r && r.sessions) || []) items.push({ id: x.sessionId, cwd: x.cwd, title: x.title || '', updatedAt: x.updatedAt });
          cursor = r && r.nextCursor;
          if (!cursor) break;
        }
      } catch (e) { if (!items.length) return (cached && cached.items) || known; }
    }
    for (const k of known) if (!items.find(x => x.id === k.id)) items.push(k);
    for (const x of items) this.owner.set(x.id, agentId);
    this.agentLists.set(agentId, { at: Date.now(), items });
    return items;
  }

  async list(force) {
    const ids = this.agents.enabledIds();
    const per = await Promise.all(ids.map(id => this._listAgent(id, force).then(items => items.map(x => Object.assign({ agent: id }, x))).catch(() => [])));
    const all = [].concat(...per);
    // sessions created during this server's life that the agent may not list yet
    for (const s of this.sessions.values()) if (s.cwd && !all.find(x => x.id === s.id) && ids.includes(this.agentOf(s.id))) all.push({ id: s.id, agent: this.agentOf(s.id), cwd: s.cwd, title: s.title, updatedAt: new Date(s.updatedAt).toISOString() });
    return this.decorate(all);
  }

  decorate(list) {
    return list.filter(x => !(this.state.meta[x.id] || {}).deleted).map(x => {
      const m = this.state.meta[x.id] || {};
      const s = this.sessions.get(x.id);
      return Object.assign({}, x, {
        title: m.title || (s && s.title) || x.title || 'Untitled session',
        agentTitle: (s && s.title) || x.title,
        pinned: !!m.pinned, archived: !!m.archived,
        running: !!(s && s.running), permissions: s ? s.permissions.length : 0,
        updatedAt: s && s.running ? new Date().toISOString() : x.updatedAt,
      });
    }).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  setMeta(id, patch) {
    const m = this.state.meta[id] = this.state.meta[id] || {};
    for (const k of Object.keys(patch)) { if (patch[k] === null) delete m[k]; else m[k] = patch[k]; }
    this.save();
    this.emit('list');
  }

  async remove(id) {
    const agentId = this.agentOf(id);
    const s = this.sessions.get(id);
    if (s && s.running) await this.cancel(id);
    let acp = null; try { acp = this.agents.client(agentId); } catch (_) {}
    const caps = this.agents.caps(agentId);
    if (acp && s && s.loaded && caps.sessionCapabilities && caps.sessionCapabilities.close) { try { await acp.call('session/close', { sessionId: id }, 15000); } catch (_) {} }
    this.sessions.delete(id);
    if (agentId === 'agy') {
      // agy keeps conversations as sqlite files: move them to agy-web's trash (recoverable)
      const trash = path.join(this.dataDir, 'trash');
      fs.mkdirSync(trash, { recursive: true });
      for (const f of [id + '.db', id + '.db-wal', id + '.db-shm']) {
        const src = path.join(AGY_DIR, 'conversations', f);
        try { if (fs.existsSync(src)) fs.renameSync(src, path.join(trash, f)); } catch (e) { try { fs.copyFileSync(src, path.join(trash, f)); fs.unlinkSync(src); } catch (_) {} }
      }
    } else if (acp && caps.sessionCapabilities && caps.sessionCapabilities.delete) {
      try { await acp.call('session/delete', { sessionId: id }, 15000); } catch (_) {}
    }
    this.setMeta(id, { deleted: true });
    for (const l of this.agentLists.values()) l.items = l.items.filter(x => x.id !== id);
    this.emit('list');
  }

  // ---------- lifecycle ----------
  _applyInit(s, res) {
    const meta = {};
    if (res.models) meta.models = res.models;
    if (res.modes) meta.modes = res.modes;
    if (res.configOptions) meta.configOptions = res.configOptions;
    if (res._meta && res._meta.antigravity && res._meta.antigravity.tier) meta.tier = res._meta.antigravity.tier;
    meta.autoApprove = this.autoApprove(s.id);
    meta.agent = this.agentOf(s.id);
    this.emitUpdate(s.id, { sessionUpdate: 'x_meta', meta });
  }

  async create(cwd, opts = {}) {
    cwd = path.resolve(cwd || HOME);
    if (!fs.existsSync(cwd)) throw new Error('Directory not found: ' + cwd);
    const agentId = opts.agent || this.agents.defaultAgent();
    if (!this.agents.usable(agentId)) throw err(`Agent "${agentId}" is not enabled or not installed`, 400);
    const acp = this.agents.client(agentId);
    await acp.start();
    const res = await acp.call('session/new', { cwd, mcpServers: this.mcpFor(agentId, cwd) }, 120000);
    const s = R.createSession(res.sessionId, cwd);
    s.loaded = true;
    this.owner.set(s.id, agentId);
    this.sessions.set(s.id, s);
    // remember ownership (and a listing entry for agents without session/list)
    const m = this.state.meta[s.id] = this.state.meta[s.id] || {};
    m.agent = agentId; m.known = { cwd, title: '', updatedAt: new Date().toISOString() };
    this.save();
    this._applyInit(s, res);
    this.addProject(cwd);
    if (opts.model) await this.setModel(s.id, opts.model).catch(() => {});
    if (opts.mode) await this.setMode(s.id, opts.mode).catch(() => {});
    const l = this.agentLists.get(agentId);
    if (l) l.items.unshift({ id: s.id, cwd, title: '', updatedAt: new Date().toISOString() });
    this.emit('list');
    return s;
  }

  async ensureLoaded(id, cwdHint, agentHint) {
    if (agentHint && !this.owner.has(id)) this.owner.set(id, agentHint);
    let s = this.sessions.get(id);
    if (s && s.loaded) return s;
    if (this.loading.has(id)) return this.loading.get(id);
    const p = (async () => {
      let cwd = cwdHint || (s && s.cwd) || ((this.state.meta[id] || {}).known || {}).cwd;
      if (!cwd) {
        const l = await this.list();
        const e = l.find(x => x.id === id);
        if (!e) throw err('Session not found: ' + id, 404);
        cwd = e.cwd;
      }
      const agentId = this.agentOf(id);
      const acp = this.agents.client(agentId);
      await acp.start();
      const caps = this.agents.caps(agentId);
      if (!(caps.loadSession || caps.load_session)) throw err(`${agentId} cannot re-open previous sessions`, 400);
      if (!s) { s = R.createSession(id, cwd); this.sessions.set(id, s); }
      s.cwd = cwd; s.agent = agentId;
      this.emitUpdate(id, { sessionUpdate: 'x_replay_start' });
      try {
        const res = await acp.call('session/load', { sessionId: id, cwd, mcpServers: this.mcpFor(agentId, cwd) }, 180000);
        this._applyInit(s, res || {});
      } finally {
        this.emitUpdate(id, { sessionUpdate: 'x_replay_end' });
      }
      const m = this.state.meta[id];
      if (m && m.title) this.emitUpdate(id, { sessionUpdate: 'x_meta', meta: { customTitle: m.title } });
      return s;
    })();
    this.loading.set(id, p);
    try { return await p; } finally { this.loading.delete(id); }
  }

  get(id) { return this.sessions.get(id); }

  async prompt(id, blocks, opts = {}) {
    const s = await this.ensureLoaded(id);
    if (s.running && !opts.force) {
      if (opts.steer) {
        s._steer = { blocks, opts };
        await this.cancel(id);
        return { steered: true };
      }
      const q = s.queue.concat([{ id: 'q' + Date.now() + Math.random().toString(36).slice(2, 6), blocks, preview: previewOf(blocks) }]);
      this.emitUpdate(id, { sessionUpdate: 'x_queue', queue: q });
      return { queued: true };
    }
    this._run(s, blocks);
    return { started: true };
  }

  async _run(s, blocks) {
    const id = s.id;
    const parts = R.contentToParts(blocks.map(b => b.type === 'resource' ? Object.assign({}, b, { resource: { uri: b.resource.uri } }) : b));
    this.emitUpdate(id, { sessionUpdate: 'x_user_prompt', parts, time: Date.now() });
    const started = Date.now();
    this.emitUpdate(id, { sessionUpdate: 'x_turn_start', time: started });
    this._touchList(id, {});
    let res, error;
    try {
      res = await this.acpFor(id).call('session/prompt', { sessionId: id, prompt: blocks });
    } catch (e) { error = e.message || String(e); }
    // drop any permissions left behind
    for (const [pid, w] of this.permWaiters) if (w.sid === id) { this.permWaiters.delete(pid); this.emitUpdate(id, { sessionUpdate: 'x_permission_remove', id: pid }); }
    this.emitUpdate(id, {
      sessionUpdate: 'x_turn_end', time: Date.now(), duration: Date.now() - started,
      stopReason: res ? res.stopReason : 'error', usage: res && res.usage, error,
    });
    if (error) this.emitUpdate(id, { sessionUpdate: 'x_error', error });
    this.emit('attention', id, error ? 'error' : 'done', error || (s.title || 'Session') + ' finished');
    this._touchList(id, {});
    // steering / queue
    if (s._steer) { const st = s._steer; s._steer = null; return this._run(s, st.blocks); }
    if (s.queue.length && !error) {
      const [next, ...rest] = s.queue;
      this.emitUpdate(id, { sessionUpdate: 'x_queue', queue: rest });
      return this._run(s, next.blocks);
    }
  }

  removeQueued(id, qid) {
    const s = this.sessions.get(id);
    if (!s) return;
    this.emitUpdate(id, { sessionUpdate: 'x_queue', queue: s.queue.filter(q => q.id !== qid) });
  }

  async cancel(id) {
    try { this.acpFor(id).notify('session/cancel', { sessionId: id }); } catch (_) {}
    for (const [pid, w] of this.permWaiters) if (w.sid === id) {
      this.permWaiters.delete(pid);
      w.respond({ outcome: { outcome: 'cancelled' } });
      this.emitUpdate(id, { sessionUpdate: 'x_permission_remove', id: pid });
    }
  }

  async setMode(id, modeId) {
    const s = await this.ensureLoaded(id);
    // agents without the `modes` API expose the mode as a config option (e.g. opencode)
    const modeOpt = !s.modes && (s.configOptions || []).find(o => o.category === 'mode' || o.id === 'mode');
    if (modeOpt) return this.setConfig(id, modeOpt.id, modeId);
    await this.acpFor(id).call('session/set_mode', { sessionId: id, modeId }, 30000);
    this.emitUpdate(id, { sessionUpdate: 'current_mode_update', currentModeId: modeId });
  }

  async setModel(id, modelId) {
    const s = await this.ensureLoaded(id);
    const modelOpt = (s.configOptions || []).find(o => o.category === 'model' || o.id === 'model');
    const inModels = s.models && s.models.availableModels.some(m => m.modelId === modelId);
    if (!inModels && modelOpt) return this.setConfig(id, modelOpt.id, modelId);
    await this.acpFor(id).call('session/set_model', { sessionId: id, modelId }, 30000);
    if (s.models) this.emitUpdate(id, { sessionUpdate: 'x_meta', meta: { models: Object.assign({}, s.models, { currentModelId: modelId }) } });
  }

  async setConfig(id, configId, value) {
    const s = await this.ensureLoaded(id);
    const r = await this.acpFor(id).call('session/set_config_option', { sessionId: id, configId, value }, 30000);
    if (r && r.configOptions) this.emitUpdate(id, { sessionUpdate: 'config_option_update', configOptions: r.configOptions });
    // keep models.currentModelId coherent with model + thought_level config (agy)
    const opts = (r && r.configOptions) || s.configOptions || [];
    const fam = (opts.find(o => o.id === 'model') || {}).currentValue;
    const lvl = (opts.find(o => o.id === 'thought_level') || {}).currentValue;
    if (s.models && fam) {
      const cand = s.models.availableModels.find(m => m.modelId === fam + '-' + lvl) || s.models.availableModels.find(m => m.modelId === fam);
      if (cand) this.emitUpdate(id, { sessionUpdate: 'x_meta', meta: { models: Object.assign({}, s.models, { currentModelId: cand.modelId }) } });
    }
    return r;
  }

  // ---------- shell mode (! command) ----------
  shell(id, command) {
    const s = this.sessions.get(id);
    const cwd = (s && s.cwd) || HOME;
    const sid = 'sh' + Date.now().toString(36);
    this.emitUpdate(id, { sessionUpdate: 'x_shell', id: sid, command });
    const env = Object.assign({}, process.env, { TERM: 'dumb' });
    for (const k of Object.keys(env)) if (k.startsWith('ANTIGRAVITY_')) delete env[k];
    const p = spawn(process.env.SHELL || 'bash', ['-lc', command], { cwd, env });
    this.shells.set(sid, p);
    let pend = '', timer = null, total = 0;
    const flush = () => { timer = null; if (pend) { this.emitUpdate(id, { sessionUpdate: 'x_shell', id: sid, append: pend }); pend = ''; } };
    const onData = d => {
      const t = d.toString('utf8'); total += t.length;
      if (total > 512 * 1024) return;
      pend += t; if (!timer) timer = setTimeout(flush, 80);
    };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.on('close', code => { clearTimeout(timer); flush(); this.shells.delete(sid); this.emitUpdate(id, { sessionUpdate: 'x_shell', id: sid, done: true, exitCode: code }); });
    p.on('error', e => { onData(Buffer.from(String(e))); });
    return sid;
  }

  killShell(sid) { const p = this.shells.get(sid); if (p) p.kill('SIGTERM'); }

  // ---------- projects ----------
  addProject(dir) {
    dir = path.resolve(dir);
    let p = this.state.projects.find(x => x.path === dir);
    if (!p) { p = { path: dir, name: path.basename(dir) || dir, addedAt: Date.now() }; this.state.projects.push(p); }
    p.lastUsed = Date.now();
    this.save();
    this.emit('projects');
    return p;
  }

  removeProject(dir) {
    this.state.projects = this.state.projects.filter(x => x.path !== dir);
    this.save(); this.emit('projects');
  }

  updateProject(dir, patch) {
    const p = this.state.projects.find(x => x.path === dir);
    if (p) Object.assign(p, patch);
    this.save(); this.emit('projects');
  }
}

function previewOf(blocks) {
  const t = blocks.filter(b => b.type === 'text').map(b => b.text).join(' ');
  const n = blocks.length - blocks.filter(b => b.type === 'text').length;
  return (t.length > 140 ? t.slice(0, 140) + '…' : t) + (n ? ` (+${n})` : '');
}

module.exports = { Sessions, AGY_DIR };
