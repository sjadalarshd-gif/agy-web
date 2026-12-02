#!/usr/bin/env node
'use strict';
// Built-in ACP-over-stdio bridge for local on-device LLMs via `llama-server` (llama.cpp).
// Automatically discovers GGUF models in ~/models (or LOCAL_MODELS_DIR) and lazy-starts
// `llama-server` on demand with zero idle RAM usage.
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const MODELS_DIR = process.env.LOCAL_MODELS_DIR || path.join(os.homedir(), 'models');
const CTX_SIZE = parseInt(process.env.LOCAL_CTX_SIZE || '2048', 10);
const THREADS = parseInt(process.env.LOCAL_THREADS || '4', 10);
const MODES = [
  { id: 'fast', name: 'Fast', description: 'Direct replies without thinking overhead (best on phone)' },
  { id: 'thinking', name: 'Thinking', description: 'Enable step-by-step reasoning tokens' },
];

const sessions = new Map(); // sessionId -> { id, cwd, model, mode, history: [], abort: null }
let srvProc = null;
let srvPort = 0;
let srvModelPath = '';
let srvStarting = null;

function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }
function reply(id, result) { send({ jsonrpc: '2.0', id, result }); }
function replyErr(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }
function notify(sessionId, update) { send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } }); }

function discoverModels() {
  const out = [];
  try {
    for (const f of fs.readdirSync(MODELS_DIR).sort()) {
      if (!/\.gguf$/i.test(f)) continue;
      const full = path.join(MODELS_DIR, f);
      const sz = (fs.statSync(full).size / (1024 * 1024)).toFixed(0);
      const clean = f.replace(/\.gguf$/i, '');
      out.push({ modelId: full, name: `${clean} (${sz} MB)` });
    }
  } catch (_) {}
  // Prefer Q4_K_M as default if present
  out.sort((a, b) => (/Q4_K_M/i.test(b.modelId) - /Q4_K_M/i.test(a.modelId)));
  return out;
}

function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
    s.on('error', rej);
  });
}

function stopServer() {
  if (srvProc) { try { srvProc.kill('SIGTERM'); } catch (_) {} srvProc = null; }
  srvModelPath = '';
  srvPort = 0;
  srvStarting = null;
}

function checkHealth(port) {
  return new Promise(res => {
    const req = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 1500 }, r => {
      let d = ''; r.on('data', c => d += c); r.on('end', () => res(r.statusCode === 200));
    });
    req.on('error', () => res(false));
    req.on('timeout', () => { req.destroy(); res(false); });
  });
}

async function ensureServer(modelPath) {
  if (!modelPath || !fs.existsSync(modelPath)) throw new Error('No local GGUF model found in ' + MODELS_DIR);
  if (srvProc && srvModelPath === modelPath && await checkHealth(srvPort)) return srvPort;
  if (srvStarting && srvModelPath === modelPath) return srvStarting;
  stopServer();
  srvModelPath = modelPath;
  srvStarting = (async () => {
    const port = await freePort();
    const args = ['-m', modelPath, '--host', '127.0.0.1', '--port', String(port), '-c', String(CTX_SIZE), '-np', '1', '-t', String(THREADS)];
    const p = spawn('llama-server', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    srvProc = p;
    srvPort = port;
    let errTail = '';
    p.stderr.setEncoding('utf8');
    p.stderr.on('data', d => { errTail = (errTail + d).slice(-1200); });
    p.on('exit', () => { if (srvProc === p) { srvProc = null; srvStarting = null; } });

    for (let i = 0; i < 120; i++) {
      if (!srvProc) throw new Error('llama-server exited early: ' + errTail.slice(-300));
      if (await checkHealth(port)) return port;
      await new Promise(r => setTimeout(r, 400));
    }
    throw new Error('llama-server startup timed out');
  })();
  try { return await srvStarting; } finally { srvStarting = null; }
}

function promptToText(prompt) {
  if (typeof prompt === 'string') return prompt;
  if (!Array.isArray(prompt)) return '';
  return prompt.map(b => {
    if (!b) return '';
    if (b.type === 'text') return b.text || '';
    if (b.type === 'resource_link') return `@${b.name || b.uri}`;
    if (b.type === 'resource' && b.resource && b.resource.text) return `\n\`\`\`\n${b.resource.text}\n\`\`\`\n`;
    return '';
  }).filter(Boolean).join('\n');
}

async function runTurn(s, text) {
  const port = await ensureServer(s.model);
  s.history.push({ role: 'user', content: text });
  const messages = [
    { role: 'system', content: 'Be helpful and concise. Reply in the user language.' },
    ...s.history.slice(-12),
  ];
  const body = JSON.stringify({
    messages, stream: true, temperature: 0.7, max_tokens: 512,
    chat_template_kwargs: { enable_thinking: s.mode === 'thinking' },
  });

  return new Promise((resolve, reject) => {
    let fullReply = '';
    let inThink = false;
    let carry = '';
    let cancelled = false;
    const req = http.request({
      host: '127.0.0.1', port, path: '/v1/chat/completions', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, res => {
      if (res.statusCode !== 200) {
        let e = ''; res.on('data', c => e += c);
        res.on('end', () => reject(new Error(`llama-server HTTP ${res.statusCode}: ${e.slice(0, 300)}`)));
        return;
      }
      let buf = '';
      res.setEncoding('utf8');
      const emitPiece = (delta) => {
        if (!delta) return;
        carry += delta;
        while (carry.length) {
          if (!inThink) {
            const idx = carry.indexOf('<think>');
            if (idx >= 0) {
              const before = carry.slice(0, idx);
              if (before) { fullReply += before; notify(s.id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: before } }); }
              carry = carry.slice(idx + 7);
              inThink = true;
            } else if (carry.endsWith('<') || carry.endsWith('<t') || carry.endsWith('<th') || carry.endsWith('<thi') || carry.endsWith('<thin') || carry.endsWith('<think')) {
              break;
            } else {
              fullReply += carry;
              notify(s.id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: carry } });
              carry = '';
            }
          } else {
            const idx = carry.indexOf('</think>');
            if (idx >= 0) {
              const th = carry.slice(0, idx);
              if (th) notify(s.id, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: th } });
              carry = carry.slice(idx + 8);
              inThink = false;
            } else if (carry.endsWith('<') || carry.endsWith('</') || carry.endsWith('</t') || carry.endsWith('</th') || carry.endsWith('</thi') || carry.endsWith('</thin') || carry.endsWith('</think')) {
              break;
            } else {
              notify(s.id, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: carry } });
              carry = '';
            }
          }
        }
      };

      res.on('data', chunk => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') continue;
          try {
            const j = JSON.parse(payload);
            const d = j.choices && j.choices[0] && j.choices[0].delta;
            if (!d) continue;
            if (d.reasoning_content) notify(s.id, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: d.reasoning_content } });
            if (d.content) emitPiece(d.content);
          } catch (_) {}
        }
      });
      res.on('end', () => {
        if (carry) {
          if (inThink) notify(s.id, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: carry } });
          else { fullReply += carry; notify(s.id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: carry } }); }
        }
        if (fullReply.trim()) s.history.push({ role: 'assistant', content: fullReply.trim() });
        s.abort = null;
        resolve({ stopReason: cancelled ? 'cancelled' : 'end_turn' });
      });
    });
    s.abort = () => { cancelled = true; req.destroy(); resolve({ stopReason: 'cancelled' }); };
    req.on('error', err => { s.abort = null; if (!cancelled) reject(err); });
    req.write(body);
    req.end();
  });
}

let inBuf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  inBuf += chunk;
  let i;
  while ((i = inBuf.indexOf('\n')) >= 0) {
    const line = inBuf.slice(0, i).trim();
    inBuf = inBuf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch (_) { continue; }
    onMessage(msg);
  }
});

async function onMessage(msg) {
  const { id, method, params } = msg;
  if (!method) return;
  try {
    if (method === 'initialize') {
      return reply(id, {
        protocolVersion: 1,
        agentInfo: { name: 'Local LLM (llama.cpp)', version: '2.1.0' },
        agentCapabilities: { loadSession: false, promptCapabilities: { image: false, embeddedContext: true } },
      });
    }
    if (method === 'session/new') {
      const models = discoverModels();
      const curModel = models[0] ? models[0].modelId : '';
      const sid = 'local-' + crypto.randomBytes(6).toString('hex');
      const s = { id: sid, cwd: (params && params.cwd) || os.homedir(), model: curModel, mode: 'fast', history: [], abort: null };
      sessions.set(sid, s);
      return reply(id, {
        sessionId: sid,
        modes: { currentModeId: s.mode, availableModes: MODES },
        models: { currentModelId: curModel, availableModels: models },
      });
    }
    if (method === 'session/set_mode') {
      const s = sessions.get(params && params.sessionId);
      if (s && params.modeId) {
        s.mode = params.modeId;
        notify(s.id, { sessionUpdate: 'current_mode_update', currentModeId: s.mode });
      }
      return reply(id, {});
    }
    if (method === 'session/set_model') {
      const s = sessions.get(params && params.sessionId);
      if (s && params.modelId) s.model = params.modelId;
      return reply(id, {});
    }
    if (method === 'session/cancel') {
      const s = sessions.get(params && params.sessionId);
      if (s && s.abort) s.abort();
      if (id !== undefined) reply(id, {});
      return;
    }
    if (method === 'session/prompt') {
      const s = sessions.get(params && params.sessionId);
      if (!s) return replyErr(id, -32000, 'Session not found');
      const text = promptToText(params.prompt);
      const res = await runTurn(s, text);
      return reply(id, res);
    }
    if (id !== undefined) replyErr(id, -32601, 'Method not found: ' + method);
  } catch (err) {
    if (id !== undefined) replyErr(id, -32000, err.message || String(err));
  }
}

process.on('SIGTERM', () => { stopServer(); process.exit(0); });
process.on('SIGINT', () => { stopServer(); process.exit(0); });
process.on('exit', stopServer);
