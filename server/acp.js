'use strict';
// Minimal JSON-RPC 2.0 client for `agy acp` (Agent Client Protocol over stdio).
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

class AcpClient extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.bin = opts.bin || 'agy';
    this.args = opts.args || ['acp'];
    this.cwd = opts.cwd || process.env.HOME;
    this.extraEnv = opts.env || {};
    this.clientName = opts.clientName || 'agy-web';
    this.clientVersion = opts.clientVersion || '1.0.0';
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.ready = null;
    this.status = 'stopped';
    this.initResult = null;
    this.restarts = 0;
    this.stopping = false;
    this.stderrTail = '';
  }

  start() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      this.status = 'starting';
      this.emit('status', this.status);
      const env = Object.assign({}, process.env);
      // never inherit an outer agent's language-server wiring
      for (const k of Object.keys(env)) if (k.startsWith('ANTIGRAVITY_')) delete env[k];
      Object.assign(env, this.extraEnv);
      const p = spawn(this.bin, this.args, { cwd: this.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
      this.proc = p;
      let buf = '';
      p.stdout.setEncoding('utf8');
      p.stdout.on('data', d => {
        buf += d;
        let n;
        while ((n = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, n).trim();
          buf = buf.slice(n + 1);
          if (line) this._onLine(line);
        }
      });
      p.stderr.setEncoding('utf8');
      p.stderr.on('data', d => { this.stderrTail = (this.stderrTail + d).slice(-4000); this.emit('stderr', d); });
      p.on('error', err => { this.status = 'error'; this.proc = null; this.ready = null; this.emit('status', this.status, String(err)); reject(err); });
      p.on('exit', (code, sig) => {
        const wasReady = this.status === 'ready';
        this.status = 'stopped';
        this.proc = null;
        this.ready = null;
        for (const [, pr] of this.pending) pr.reject(new Error('agy acp exited (' + (code ?? sig) + ')'));
        this.pending.clear();
        this.emit('exit', code, sig);
        this.emit('status', this.status);
        if (!this.stopping) {
          this.restarts++;
          // An agent that keeps dying before it is ready (not installed properly, not logged in…)
          // is left in "error" after a few attempts instead of respawning forever.
          if (!wasReady && this.restarts > 5) { this.status = 'error'; this.emit('status', this.status, this.stderrTail.slice(-600)); return; }
          const delay = Math.min(30000, 1000 * Math.pow(2, Math.min(this.restarts, 5)));
          setTimeout(() => { if (!this.proc && !this.stopping) this.start().catch(() => {}); }, wasReady ? 500 : delay);
        }
      });
      this.request('initialize', {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: this.clientName, title: 'agy web', version: this.clientVersion },
      }, 120000).then(res => {
        this.initResult = res;
        this.status = 'ready';
        this.restarts = 0;
        this.emit('status', this.status);
        this.emit('ready', res);
        resolve(res);
      }, err => { this.status = 'error'; this.emit('status', this.status, String(err)); reject(err); try { p.kill(); } catch (_) {} });
    });
    this.ready.catch(() => {});
    return this.ready;
  }

  _killProc(p) {
    if (!p) return;
    try {
      if (process.platform !== 'win32' && p.pid) process.kill(-p.pid, 'SIGTERM');
      else p.kill('SIGTERM');
    } catch (_) { try { p.kill('SIGTERM'); } catch (_) {} }
    // Ensure wrapper/child processes (e.g. gemini node child) don't stay orphaned if SIGTERM is ignored
    const t = setTimeout(() => {
      try {
        if (process.platform !== 'win32' && p.pid) process.kill(-p.pid, 'SIGKILL');
        else p.kill('SIGKILL');
      } catch (_) {}
    }, 1500);
    t.unref();
  }

  stop() {
    this.stopping = true;
    this._killProc(this.proc);
  }

  restart() {
    this.stopping = false;
    this.restarts = 0;
    if (this.proc) this._killProc(this.proc);
    else this.start().catch(() => {});
  }

  _write(obj) {
    if (!this.proc) throw new Error('agy acp is not running');
    this.proc.stdin.write(JSON.stringify(obj) + '\n');
  }

  _onLine(line) {
    let m;
    try { m = JSON.parse(line); } catch (_) { this.emit('stderr', 'non-json: ' + line + '\n'); return; }
    if (m.method && m.id !== undefined && m.id !== null) {
      // request from agent → client
      this.emit('request', m.method, m.params, (result, error) => {
        try {
          if (error) this._write({ jsonrpc: '2.0', id: m.id, error });
          else this._write({ jsonrpc: '2.0', id: m.id, result: result === undefined ? null : result });
        } catch (_) {}
      });
    } else if (m.method) {
      this.emit('notification', m.method, m.params);
    } else if (m.id !== undefined && this.pending.has(m.id)) {
      const pr = this.pending.get(m.id);
      this.pending.delete(m.id);
      clearTimeout(pr.timer);
      if (m.error) { const e = new Error(m.error.message || 'ACP error'); e.code = m.error.code; e.data = m.error.data; pr.reject(e); }
      else pr.resolve(m.result);
    }
  }

  request(method, params, timeout) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const pr = { resolve, reject, timer: null };
      if (timeout) pr.timer = setTimeout(() => { this.pending.delete(id); reject(new Error(method + ' timed out')); }, timeout);
      this.pending.set(id, pr);
      try { this._write({ jsonrpc: '2.0', id, method, params }); }
      catch (e) { this.pending.delete(id); clearTimeout(pr.timer); reject(e); }
    });
  }

  async call(method, params, timeout) {
    await this.start();
    return this.request(method, params, timeout);
  }

  notify(method, params) {
    try { this._write({ jsonrpc: '2.0', method, params }); } catch (_) {}
  }
}

module.exports = { AcpClient };
