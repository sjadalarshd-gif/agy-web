#!/usr/bin/env node
'use strict';
// Built-in ACP-over-stdio bridge for OpenAI Codex CLI (`codex exec --json`).
// Enables agy-web to drive the installed `codex` CLI natively without external binaries.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const CODEX_DIR = path.join(os.homedir(), '.codex');
const sessions = new Map(); // sessionId -> { id, cwd, threadId, model, mode, proc }

function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }
function reply(id, result) { send({ jsonrpc: '2.0', id, result }); }
function replyErr(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }
function notify(sessionId, update) { send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } }); }

function loadModels() {
  const models = [];
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(CODEX_DIR, 'models_cache.json'), 'utf8'));
    const list = Array.isArray(raw) ? raw : (raw.models || []);
    for (const m of list) {
      const id = m.slug || m.id || m.name;
      if (id && !models.find(x => x.modelId === id)) {
        models.push({ modelId: id, name: m.display_name || m.name || id });
      }
    }
  } catch (_) {}
  if (!models.length) {
    models.push({ modelId: 'gpt-5-codex', name: 'GPT-5 Codex' }, { modelId: 'o3', name: 'o3' });
  }
  return models;
}

function defaultModel(models) {
  try {
    const cfg = fs.readFileSync(path.join(CODEX_DIR, 'config.toml'), 'utf8');
    const m = /^\s*model\s*=\s*["']([^"']+)["']/m.exec(cfg);
    if (m && m[1]) {
      if (!models.find(x => x.modelId === m[1])) models.unshift({ modelId: m[1], name: m[1] });
      return m[1];
    }
  } catch (_) {}
  return models[0] ? models[0].modelId : '';
}

const MODES = [
  { id: 'workspace-write', name: 'Workspace Write', description: 'Can edit files in the workspace' },
  { id: 'read-only', name: 'Read Only', description: 'Inspect files without modifying' },
  { id: 'danger-full-access', name: 'Full Access', description: 'Unrestricted sandbox access' },
];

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

function runTurn(s, text) {
  return new Promise((resolve) => {
    const args = s.threadId
      ? ['exec', 'resume', s.threadId, '--json', '--skip-git-repo-check']
      : ['exec', '--json', '--skip-git-repo-check', '-C', s.cwd, '-s', s.mode || 'workspace-write'];
    if (s.model) args.push('-m', s.model);
    args.push(text);

    const p = spawn('codex', args, { cwd: s.cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    s.proc = p;
    let buf = '';
    let stderr = '';
    let usage = null;
    let cancelled = false;
    const sentText = new Map(); // itemId -> last text length

    const handleEvent = (ev) => {
      if (!ev || !ev.type) return;
      if (ev.type === 'thread.started' && ev.thread_id) {
        s.threadId = ev.thread_id;
        return;
      }
      if (ev.type === 'turn.completed') {
        if (ev.usage) {
          usage = {
            inputTokens: ev.usage.input_tokens || 0,
            outputTokens: ev.usage.output_tokens || 0,
            cachedReadTokens: ev.usage.cached_input_tokens || 0,
            thoughtTokens: ev.usage.reasoning_output_tokens || 0,
            totalTokens: (ev.usage.input_tokens || 0) + (ev.usage.output_tokens || 0),
          };
        }
        return;
      }
      const item = ev.item;
      if (!item) return;
      const itemId = item.id || 'item';
      if (item.type === 'agent_message' && typeof item.text === 'string') {
        const prev = sentText.get(itemId) || 0;
        if (item.text.length > prev) {
          notify(s.id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: item.text.slice(prev) } });
          sentText.set(itemId, item.text.length);
        }
      } else if (item.type === 'reasoning' && typeof item.text === 'string') {
        const prev = sentText.get(itemId) || 0;
        if (item.text.length > prev) {
          notify(s.id, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: item.text.slice(prev) } });
          sentText.set(itemId, item.text.length);
        }
      } else if (item.type === 'command_execution') {
        const st = ev.type === 'item.completed' ? (item.exit_code ? 'failed' : 'completed') : 'in_progress';
        notify(s.id, {
          sessionUpdate: ev.type === 'item.started' ? 'tool_call' : 'tool_call_update',
          toolCallId: itemId, name: 'bash', kind: 'execute', title: item.command || 'shell',
          status: st, rawInput: { command: item.command || '' },
          rawOutput: item.aggregated_output ? { output: item.aggregated_output } : undefined,
        });
      } else if (item.type === 'file_change') {
        const changes = Array.isArray(item.changes) ? item.changes : [];
        const paths = changes.map(c => c.path).filter(Boolean).join(', ');
        notify(s.id, {
          sessionUpdate: ev.type === 'item.started' ? 'tool_call' : 'tool_call_update',
          toolCallId: itemId, name: 'edit', kind: 'edit', title: paths || 'file change',
          status: ev.type === 'item.completed' ? 'completed' : 'in_progress',
          rawInput: { changes },
        });
      }
    };

    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('{')) continue;
        try { handleEvent(JSON.parse(line)); } catch (_) {}
      }
    });
    p.stderr.setEncoding('utf8');
    p.stderr.on('data', d => { stderr = (stderr + d).slice(-2000); });
    p.on('error', err => {
      s.proc = null;
      notify(s.id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `\nCodex error: ${err.message}\n` } });
      resolve({ stopReason: 'error' });
    });
    p.on('close', (code, sig) => {
      s.proc = null;
      if (sig === 'SIGTERM' || sig === 'SIGINT') cancelled = true;
      if (code && !cancelled && !sentText.size && stderr.trim()) {
        notify(s.id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: stderr.trim() } });
      }
      resolve({ stopReason: cancelled ? 'cancelled' : 'end_turn', usage });
    });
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
        agentInfo: { name: 'Codex CLI Bridge', version: '2.1.0' },
        agentCapabilities: { loadSession: false, promptCapabilities: { image: false, embeddedContext: true } },
      });
    }
    if (method === 'session/new') {
      const models = loadModels();
      const curModel = defaultModel(models);
      const sid = 'codex-' + crypto.randomBytes(6).toString('hex');
      const cwd = (params && params.cwd) || os.homedir();
      const s = { id: sid, cwd, threadId: null, model: curModel, mode: 'workspace-write', proc: null };
      sessions.set(sid, s);
      return reply(id, {
        sessionId: sid,
        modes: { currentModeId: s.mode, availableModes: MODES },
        models: { currentModelId: curModel, availableModels: models },
      });
    }
    if (method === 'session/set_model') {
      const s = sessions.get(params && params.sessionId);
      if (s && params.modelId) s.model = params.modelId;
      return reply(id, {});
    }
    if (method === 'session/set_mode') {
      const s = sessions.get(params && params.sessionId);
      if (s && params.modeId) {
        s.mode = params.modeId;
        notify(s.id, { sessionUpdate: 'current_mode_update', currentModeId: s.mode });
      }
      return reply(id, {});
    }
    if (method === 'session/cancel') {
      const s = sessions.get(params && params.sessionId);
      if (s && s.proc) { try { s.proc.kill('SIGTERM'); } catch (_) {} }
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

process.on('SIGTERM', () => { for (const s of sessions.values()) if (s.proc) try { s.proc.kill('SIGTERM'); } catch (_) {} process.exit(0); });
