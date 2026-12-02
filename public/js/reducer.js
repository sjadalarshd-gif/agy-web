/*
 * Shared session reducer — used by both the Node server and the browser.
 * It turns ACP `session/update` notifications (plus a few agy-web specific
 * `x_*` events) into a session model: messages → parts (text, thinking,
 * tool, image, shell), todos, usage, modes, models, commands …
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AgyReducer = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function createSession(id, cwd) {
    return {
      id, cwd: cwd || '', title: '', createdAt: Date.now(), updatedAt: Date.now(),
      loaded: false, replaying: false, running: false, error: null,
      modes: null, models: null, configOptions: [], commands: [],
      usage: { used: 0, size: 0 }, tokens: { input: 0, output: 0, cached: 0, thought: 0, total: 0 },
      messages: [], todos: [], permissions: [], queue: [], seq: 0, turnStartedAt: null, tier: null,
    };
  }

  function nextId(s, p) { s.seq = (s.seq || 0) + 1; return p + s.seq; }
  function lastMsg(s) { return s.messages[s.messages.length - 1]; }

  function assistantMsg(s) {
    let m = lastMsg(s);
    if (!m || m.role !== 'assistant') {
      m = { id: nextId(s, 'm'), role: 'assistant', time: Date.now(), parts: [] };
      s.messages.push(m);
    }
    return m;
  }

  function contentToParts(content) {
    const parts = [];
    const list = Array.isArray(content) ? content : [content];
    for (const c of list) {
      if (!c) continue;
      if (c.type === 'text') parts.push({ type: 'text', text: c.text || '' });
      else if (c.type === 'image') parts.push({ type: 'image', mimeType: c.mimeType, data: c.data, uri: c.uri });
      else if (c.type === 'resource_link') parts.push({ type: 'file', uri: c.uri, name: c.name || c.uri });
      else if (c.type === 'resource') parts.push({ type: 'file', uri: c.resource && c.resource.uri, name: (c.resource && c.resource.uri || '').split('/').pop(), embedded: true });
    }
    return parts;
  }

  function appendText(m, type, text) {
    if (!text) return;
    // Coalesce interleaved text/thinking chunks within the same open turn segment
    // (e.g. OpenCode streaming reasoning + message deltas concurrently) without
    // crossing closed parts or tool calls.
    let segStart = m.parts.length;
    for (let i = m.parts.length - 1; i >= 0; i--) {
      const p = m.parts[i];
      if (p.closed || (p.type !== 'text' && p.type !== 'thinking')) break;
      segStart = i;
      if (p.type === type) {
        p.text += text;
        return;
      }
    }
    const part = { type, text, time: Date.now() };
    if (type === 'thinking' && segStart < m.parts.length) {
      m.parts.splice(segStart, 0, part);
    } else {
      m.parts.push(part);
    }
  }

  function findTool(s, id) {
    for (let i = s.messages.length - 1; i >= 0; i--) {
      const m = s.messages[i];
      if (m.role !== 'assistant') continue;
      for (const p of m.parts) if (p.type === 'tool' && p.id === id) return p;
    }
    return null;
  }

  function closeTextParts(s) {
    const m = lastMsg(s);
    if (m && m.role === 'assistant') for (const p of m.parts) if (p.type === 'text' || p.type === 'thinking') p.closed = true;
  }

  function mergeTool(p, u) {
    for (const k of ['name', 'kind', 'title', 'status', 'rawInput', 'rawOutput', 'content', 'locations', 'args']) {
      if (u[k] !== undefined) p[k] = u[k];
    }
    if (!p.rawInput && p.args) p.rawInput = p.args;
    if (p.status === 'completed' || p.status === 'failed') p.endedAt = p.endedAt || Date.now();
  }

  function stepsToTodos(steps) {
    return (steps || []).map(x => ({ title: x.title || x.content || '', status: x.status || 'pending' }));
  }

  function apply(s, u) {
    if (!u || !s) return s;
    s.updatedAt = Date.now();
    switch (u.sessionUpdate) {
      case 'user_message_chunk': {
        const m = lastMsg(s);
        const parts = contentToParts(u.content);
        if (m && m.role === 'user' && s.replaying) {
          for (const p of parts) {
            const l = m.parts[m.parts.length - 1];
            if (p.type === 'text' && l && l.type === 'text') l.text += p.text; else m.parts.push(p);
          }
        } else s.messages.push({ id: nextId(s, 'm'), role: 'user', time: Date.now(), parts });
        break;
      }
      case 'agent_message_chunk': {
        const m = assistantMsg(s);
        const c = u.content || {};
        if (c.type === 'text') appendText(m, 'text', c.text || '');
        else m.parts.push(...contentToParts(c));
        break;
      }
      case 'agent_thought_chunk': {
        const m = assistantMsg(s);
        appendText(m, 'thinking', (u.content && u.content.text) || '');
        break;
      }
      case 'tool_call':
      case 'tool_call_update': {
        let p = findTool(s, u.toolCallId);
        if (!p) {
          closeTextParts(s);
          const m = assistantMsg(s);
          p = { type: 'tool', id: u.toolCallId, status: 'pending', startedAt: Date.now() };
          m.parts.push(p);
        }
        mergeTool(p, u);
        if (p.name === 'update_steps' && p.rawInput && p.rawInput.steps) s.todos = stepsToTodos(p.rawInput.steps);
        break;
      }
      case 'plan':
        s.todos = (u.entries || []).map(e => ({ title: e.content, status: e.status, priority: e.priority }));
        break;
      case 'available_commands_update':
        s.commands = u.availableCommands || [];
        break;
      case 'current_mode_update':
        if (!s.modes) s.modes = { currentModeId: u.currentModeId, availableModes: [] };
        s.modes.currentModeId = u.currentModeId;
        break;
      case 'config_option_update':
        s.configOptions = u.configOptions || [];
        break;
      case 'usage_update':
        s.usage = { used: u.used || 0, size: u.size || s.usage.size || 0 };
        break;
      case 'session_info_update':
        if (u.title) s.title = u.title;
        break;
      // ---- agy-web events ----
      case 'x_meta':
        for (const k of Object.keys(u.meta || {})) s[k] = u.meta[k];
        break;
      case 'x_user_prompt':
        closeTextParts(s);
        s.messages.push({ id: u.messageId || nextId(s, 'm'), role: 'user', time: u.time || Date.now(), parts: u.parts || [] });
        break;
      case 'x_turn_start':
        s.running = true; s.error = null; s.turnStartedAt = u.time || Date.now();
        break;
      case 'x_turn_end': {
        s.running = false; s.turnStartedAt = null;
        closeTextParts(s);
        const m = lastMsg(s);
        if (m && m.role === 'assistant') { m.stopReason = u.stopReason; m.usage = u.usage; m.endedAt = u.time || Date.now(); m.duration = u.duration; }
        if (u.usage) {
          const t = s.tokens;
          t.input += u.usage.inputTokens || 0; t.output += u.usage.outputTokens || 0;
          t.cached += u.usage.cachedReadTokens || 0; t.thought += u.usage.thoughtTokens || 0; t.total += u.usage.totalTokens || 0;
        }
        if (u.error) s.error = u.error;
        // mark dangling tools as failed/cancelled
        if (m && m.role === 'assistant') for (const p of m.parts) if (p.type === 'tool' && (p.status === 'pending' || p.status === 'in_progress')) p.status = u.stopReason === 'cancelled' ? 'cancelled' : p.status;
        break;
      }
      case 'x_error':
        s.error = u.error;
        if (u.message !== false) s.messages.push({ id: nextId(s, 'm'), role: 'error', time: Date.now(), parts: [{ type: 'text', text: u.error }] });
        break;
      case 'x_permission_add':
        s.permissions = s.permissions.filter(p => p.id !== u.permission.id).concat([u.permission]);
        break;
      case 'x_permission_remove':
        s.permissions = s.permissions.filter(p => p.id !== u.id);
        break;
      case 'x_queue':
        s.queue = u.queue || [];
        break;
      case 'x_shell': {
        let m = null;
        for (let i = s.messages.length - 1; i >= 0; i--) if (s.messages[i].id === u.id) { m = s.messages[i]; break; }
        if (!m) { m = { id: u.id, role: 'shell', time: Date.now(), command: u.command, output: '', running: true }; s.messages.push(m); }
        if (u.append) m.output += u.append;
        if (u.done) { m.running = false; m.exitCode = u.exitCode; }
        break;
      }
      case 'x_replay_start':
        s.replaying = true; s.messages = []; s.todos = []; s.seq = 0;
        break;
      case 'x_replay_end':
        s.replaying = false; s.loaded = true; closeTextParts(s);
        break;
      default:
        break;
    }
    return s;
  }

  return { createSession, apply, contentToParts };
});
