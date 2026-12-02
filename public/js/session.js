// Session view: header, timeline (messages/parts/tools) and composer.
import { h, icon, $, GET, POST, PATCH, DEL, q, toast, renderMarkdown, renderDiff, diffStats, fmtNum, fmtDur, relTime, basename, shortPath, copyText, download, escapeHtml, fileToBase64, fileToText, debounce, highlight, cfgOptions, displayName } from './util.js';
import { t, getLang } from './i18n.js';
import { state, emit, on, setPref, agentInfo } from './store.js';
import { menu, openModelPicker, openConfigPicker, confirmDialog, promptDialog, lightbox, modal, agentBadge } from './dialogs.js';
import { run as runCmd } from './keys.js';

let view = null; // current session view instance

export function sessionView(id) {
  if (view) view.destroy();
  view = new SessionView(id);
  return view;
}
export function currentView() { return view; }

const TOOL_NAMES = {
  run_command: ['Shell', 'terminal'], read_file: ['Read', 'file'], view_file: ['Read', 'file'], write_file: ['Write', 'edit'], edit_file: ['Edit', 'edit'],
  replace_file_content: ['Edit', 'edit'], multi_replace_file_content: ['Edit', 'edit'], list_dir: ['List', 'folder'], grep_search: ['Search', 'search'],
  find_by_name: ['Find', 'search'], search_web: ['Web search', 'globe'], read_url_content: ['Fetch', 'globe'], invoke_subagent: ['Agent', 'sparkles'],
  update_steps: ['Tasks', 'list'], schedule: ['Schedule', 'bolt'], ask_question: ['Question', 'message'], send_message: ['Message', 'message'],
  manage_task: ['Task', 'cpu'], define_subagent: ['Define agent', 'sparkles'], manage_subagents: ['Agents', 'sparkles'], run_workflow: ['Workflow', 'layers'],
  generate_image: ['Image', 'image'], browser_subagent: ['Browser', 'globe'],
  // opencode / gemini / qwen / claude-code style names
  bash: ['Shell', 'terminal'], shell: ['Shell', 'terminal'], read: ['Read', 'file'], write: ['Write', 'edit'], edit: ['Edit', 'edit'], multiedit: ['Edit', 'edit'],
  patch: ['Patch', 'edit'], glob: ['Find', 'search'], grep: ['Search', 'search'], list: ['List', 'folder'], ls: ['List', 'folder'], webfetch: ['Fetch', 'globe'],
  websearch: ['Web search', 'globe'], task: ['Agent', 'sparkles'], todowrite: ['Tasks', 'list'], todoread: ['Tasks', 'list'],
};

const cfgBy = (s, cat) => (s.configOptions || []).find(o => (o.category === cat || o.id === cat) && (!o.type || o.type === 'select'));
const cfgName = o => { const c = cfgOptions(o).find(x => x.value === o.currentValue); return displayName(c ? c.name : String(o.currentValue || '')); };
const KIND_ICON = { execute: 'terminal', edit: 'edit', read: 'file', search: 'search', fetch: 'globe', think: 'brain', delete: 'trash', move: 'file', other: 'tool' };
const META_RE = /x_meta|x_turn|x_permission|x_queue|config_option|current_mode|usage|available_commands|session_info|tool_call|x_user_prompt/;

// Per-part render caches (WeakMap → freed with the part, never exported in JSON).
const mdCache = new WeakMap();
function mdHtml(p) {
  const c = mdCache.get(p);
  if (c && c.text === p.text) return c.html;
  const html = renderMarkdown(p.text);
  mdCache.set(p, { text: p.text, html });
  return html;
}
const statCache = new WeakMap();
function editStats(p, items) {
  const sig = (p.status || '') + ':' + items.reduce((n, it) => n + it.before.length + it.after.length + 1, 0);
  const c = statCache.get(p);
  if (c && c.sig === sig) return c;
  let add = 0, del = 0;
  for (const it of items) { const st = diffStats(it.before, it.after); add += st.add; del += st.del; }
  const v = { sig, add, del };
  statCache.set(p, v);
  return v;
}

function openPreview(code) {
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https:; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; media-src data: blob: https:">`;
  const frame = h('iframe.preview-frame', { sandbox: 'allow-scripts', referrerpolicy: 'no-referrer' });
  frame.srcdoc = csp + code;
  modal({ title: 'Preview', wide: true, body: h('div.preview-body', frame) });
}

function toolLabel(p) {
  const inp = p.rawInput || p.args || {};
  const key = p.name || (p.title && /^[\w-]+$/.test(p.title) ? p.title.toLowerCase() : '');
  const [name, ic] = TOOL_NAMES[key] || [p.name ? p.name.replace(/_/g, ' ') : (p.title && p.title.length < 40 ? p.title : (p.kind || 'tool')), KIND_ICON[p.kind] || 'tool'];
  let arg = inp.CommandLine || inp.command || inp.Path || inp.AbsolutePath || inp.TargetFile || inp.filePath || inp.file_path || inp.path || inp.DirectoryPath || inp.SearchPath || inp.Query || inp.query || inp.Url || inp.url || inp.Pattern || inp.pattern || inp.Role || inp.Prompt || inp.prompt || inp.description || inp.Message || (p.title !== name ? p.title : '') || '';
  if (Array.isArray(arg)) arg = arg.join(' ');
  if (typeof arg !== 'string') arg = JSON.stringify(arg);
  if (state.home && arg.startsWith(state.home)) arg = '~' + arg.slice(state.home.length);
  return { name, ic, arg: arg.split('\n')[0].slice(0, 300) };
}

function outputText(p) {
  const ro = p.rawOutput;
  let txt = '';
  if (ro && typeof ro === 'object') {
    if (typeof ro.output === 'string') txt = ro.output;
    else if (typeof ro.error === 'string') txt = ro.error;
    else if (Object.keys(ro).length) txt = JSON.stringify(ro, null, 2);
  } else if (typeof ro === 'string') txt = ro;
  if (!txt && Array.isArray(p.content)) txt = p.content.filter(c => c.type === 'content' && c.content && c.content.type === 'text').map(c => c.content.text).join('\n');
  // strip agy run_command header
  txt = txt.replace(/^Created At:.*\n(Completed At:.*\n)?/m, '').replace(/^Command (exited with code \d+|is running)[^\n]*\n\n?Command output:\n?/m, '').replace(/\r/g, '');
  txt = txt.replace(/\n*The following is a <SYSTEM_MESSAGE>[\s\S]*$/m, '');
  return txt;
}

function diffItems(p) {
  const items = (p.content || []).filter(c => c.type === 'diff').map(c => ({ path: c.path, before: c.oldText || '', after: c.newText || '' }));
  if (!items.length) {
    const inp = p.rawInput || {};
    if (typeof inp.Target === 'string' && typeof inp.Replacement === 'string') items.push({ path: inp.Path || inp.TargetFile, before: inp.Target, after: inp.Replacement });
    else if (typeof inp.TargetContent === 'string' && typeof inp.ReplacementContent === 'string') items.push({ path: inp.TargetFile || inp.Path, before: inp.TargetContent, after: inp.ReplacementContent });
    else if (typeof inp.Content === 'string' && (p.name === 'write_file' || inp.Overwrite !== undefined)) items.push({ path: inp.Path || inp.TargetFile, before: '', after: inp.Content });
    else if (Array.isArray(inp.ReplacementChunks)) for (const c of inp.ReplacementChunks) items.push({ path: inp.TargetFile, before: c.TargetContent || '', after: c.ReplacementContent || '' });
    else if (typeof inp.oldString === 'string' && typeof inp.newString === 'string') items.push({ path: inp.filePath || inp.file_path, before: inp.oldString, after: inp.newString });
    else if (typeof inp.old_string === 'string' && typeof inp.new_string === 'string') items.push({ path: inp.file_path || inp.filePath, before: inp.old_string, after: inp.new_string });
    else if (typeof inp.content === 'string' && (inp.filePath || inp.file_path)) items.push({ path: inp.filePath || inp.file_path, before: '', after: inp.content });
  }
  return items;
}

function statusIcon(st) {
  const box = h('span.tool-status.' + (st || 'pending'));
  if (st === 'completed') box.appendChild(icon('check', 14));
  else if (st === 'failed') box.appendChild(icon('x', 14));
  else if (st === 'cancelled') box.appendChild(icon('stop', 12));
  else box.appendChild(icon('refresh', 13, 'spin'));
  return box;
}

export function sessionToMarkdown(s) {
  const out = [`# ${s.customTitle || s.title || 'Session'}`, '', `- Session: \`${s.id}\``, `- Directory: \`${s.cwd}\``, `- Exported: ${new Date().toISOString()}`, ''];
  for (const m of s.messages) {
    if (m.role === 'user') { out.push('## User', ''); for (const p of m.parts) out.push(p.type === 'text' ? p.text : p.type === 'image' ? '![image]' : `[file: ${p.name}]`); out.push(''); }
    else if (m.role === 'assistant') {
      out.push('## Assistant', '');
      for (const p of m.parts) {
        if (p.type === 'text') out.push(p.text, '');
        else if (p.type === 'thinking') out.push('<details><summary>Thinking</summary>', '', p.text, '', '</details>', '');
        else if (p.type === 'tool') { const l = toolLabel(p); out.push(`**${l.name}** \`${l.arg}\` — ${p.status}`, ''); const o = outputText(p); if (o) out.push('```', o.slice(0, 4000), '```', ''); }
      }
    } else if (m.role === 'shell') out.push('## Shell', '', '```', '$ ' + m.command, m.output, '```', '');
    else if (m.role === 'error') out.push('> **Error:** ' + m.parts.map(p => p.text).join(''), '');
  }
  return out.join('\n');
}

class SessionView {
  constructor(id) {
    this.id = id;
    this.el = h('div.grow', { style: { display: 'flex', flexDirection: 'column', minHeight: 0 } });
    this.msgEls = new Map();
    this.overrides = new Map(); // part key -> bool expanded
    this.stick = true;
    this.attachments = [];
    this.mentions = new Set();
    this.popup = null;
    this.lastEsc = 0;
    this.unsubs = [];
    this.build();
    this.unsubs.push(on('session-updated', (sid, u) => { if (sid === this.id) this.onUpdate(u); }));
    this.unsubs.push(on('rerender', () => this.renderAll(true)));
    this.unsubs.push(on('list-updated', () => this.renderHeader()));
  }
  get s() { return state.data.get(this.id); }
  destroy() { this.dead = true; this.unsubs.forEach(f => f()); clearInterval(this.timer); clearTimeout(this.raf); this.el.remove(); }

  build() {
    this.header = h('div.hdr');
    this.timeline = h('div.timeline');
    this.inner = h('div.timeline-inner');
    this.timeline.appendChild(this.inner);
    this.jumpBtn = h('button.btn.sm.jump.hidden', { on: { click: () => { this.stick = true; this.scrollBottom(true); } } }, icon('arrowDown', 14), t('session.jumpLatest'));
    this.timeline.addEventListener('scroll', () => {
      const atBottom = this.timeline.scrollHeight - this.timeline.scrollTop - this.timeline.clientHeight < 80;
      this.stick = atBottom;
      this.jumpBtn.classList.toggle('hidden', atBottom);
    }, { passive: true });
    this.timeline.addEventListener('click', e => this.onTimelineClick(e));
    this.composerWrap = h('div.composer-wrap');
    this.el.append(this.header, h('div.timeline-wrap', this.timeline, this.jumpBtn), this.composerWrap);
    this.buildComposer();
    this.renderAll(true);
    this.timer = setInterval(() => { if (this.s && this.s.running) this.renderWorking(); }, 1000);
  }

  // ---------------- header ----------------
  renderHeader() {
    const s = this.s; const hd = this.header; hd.innerHTML = '';
    const meta = state.sessions.find(x => x.id === this.id) || {};
    const title = (meta.title && meta.title !== 'Untitled session' ? meta.title : '') || (s && (s.customTitle || s.title)) || t('session.untitled');
    hd.appendChild(h('button.icon-btn', { title: 'Sidebar', on: { click: () => emit('toggle-sidebar') } }, icon(state.isTouch || innerWidth <= 900 ? 'menu' : 'sidebar', 18)));
    const tEl = h('span.t.ellipsis', { title: t('session.rename'), on: { click: () => this.rename() } }, title);
    const model = s && s.models && s.models.availableModels.find(m => m.modelId === s.models.currentModelId);
    const modelCfg = s && cfgBy(s, 'model');
    const modelName = modelCfg ? cfgName(modelCfg) : model ? model.name : '';
    const ag = agentInfo((s && s.agent) || meta.agent);
    hd.appendChild(h('div.hdr-title', tEl, h('div.sub', h('span.agent-tag', agentBadge(ag, true), ag.name), h('span.ellipsis.mono', shortPath(s ? s.cwd : meta.cwd || '', state.home)))));
    if (s && s.running) hd.appendChild(h('span.dot.run', { title: t('session.working') }));
    if (modelName && s) {
      hd.appendChild(h('button.hdr-model-pill.hide-mobile', {
        title: t('model.choose'),
        on: { click: () => modelCfg ? openConfigPicker(modelCfg, v => this.setConfig(modelCfg.id, v), { title: t('model.choose') }) : openModelPicker(s, id => this.setModel(id)) },
      }, icon('sparkles', 13), h('span.ellipsis', modelName), icon('chevronDown', 12)));
    }
    const p = state.panel;
    const pbtn = (tab, ic, label) => h('button.icon-btn' + (p.open && p.tab === tab ? '.active' : ''), { title: label, on: { click: () => emit('panel', tab) } }, icon(ic, 17));
    hd.append(pbtn('review', 'diff', t('panel.review')), pbtn('files', 'folder', t('panel.files')), pbtn('terminal', 'terminal', t('panel.terminal')), h('span.sep.hide-mobile'));
    hd.appendChild(h('button.icon-btn', { title: 'More', on: { click: e => this.moreMenu(e.currentTarget) } }, icon('more', 18)));
  }

  moreMenu(anchor) {
    const s = this.s; const meta = state.sessions.find(x => x.id === this.id) || {};
    menu(anchor, [
      { icon: 'edit', label: t('session.rename'), run: () => this.rename() },
      { icon: 'pin', label: meta.pinned ? t('session.unpin') : t('session.pin'), run: () => PATCH('/api/sessions/' + this.id, { pinned: !meta.pinned }) },
      { icon: 'shield', label: t('prompt.autoAccept') + (s && s.autoApprove ? ' ✓' : ''), run: () => this.toggleAuto() },
      { icon: 'layers', label: t('session.compact'), run: () => this.send('/compact') },
      '-',
      { icon: 'download', label: t('session.exportMd'), run: () => download(`${(s.customTitle || s.title || 'session').replace(/[^\w\u0600-\u06FF-]+/g, '_')}.md`, sessionToMarkdown(s), 'text/markdown') },
      { icon: 'download', label: t('session.exportJson'), run: () => download(`session-${this.id}.json`, JSON.stringify(s, null, 2), 'application/json') },
      { icon: 'copy', label: t('session.copyTranscript'), run: () => copyText(sessionToMarkdown(s)).then(() => toast(t('common.copied'), 'success')) },
      { icon: 'hash', label: t('session.copyId'), run: () => copyText(this.id).then(() => toast(t('common.copied'), 'success')) },
      agentInfo(s.agent).resume ? { icon: 'terminal', label: t('session.copyResume'), hint: agentInfo(s.agent).resume.split(' ')[0], run: () => copyText(`cd ${s.cwd} && ${agentInfo(s.agent).resume.replace('{id}', this.id)}`).then(() => toast(t('common.copied'), 'success')) } : null,
      '-',
      { icon: 'archive', label: meta.archived ? t('session.unarchive') : t('session.archive'), run: () => PATCH('/api/sessions/' + this.id, { archived: !meta.archived }) },
      { icon: 'trash', label: t('session.delete'), danger: true, run: () => emit('delete-session', this.id) },
    ]);
  }

  async rename() {
    const s = this.s; const meta = state.sessions.find(x => x.id === this.id) || {};
    const v = await promptDialog(t('session.rename'), meta.title || (s && s.title) || '');
    if (v !== null) { await PATCH('/api/sessions/' + this.id, { title: v.trim() || null }); emit('refresh-list'); }
  }

  async toggleAuto() {
    const s = this.s; if (!s) return;
    const v = !s.autoApprove;
    await POST(`/api/sessions/${this.id}/auto-approve`, { enabled: v });
    toast(v ? t('prompt.autoAcceptOn') : t('prompt.autoAcceptOff'), v ? 'success' : 'info');
  }

  // ---------------- timeline ----------------
  renderAll(full) {
    this.renderHeader();
    const s = this.s;
    if (!s) {
      this.inner.innerHTML = '';
      this.inner.appendChild(h('div.empty-state', h('div.working', h('div.bars', h('span'), h('span'), h('span')), t('session.loading'))));
      return;
    }
    if (full) { this.inner.innerHTML = ''; this.msgEls.clear(); }
    this.renderMessages(full);
    this.renderComposerState();
    if (this.stick) this.scrollBottom(full);
  }

  onUpdate(u) {
    // Coalesce bursts of updates into one render (max ~20/s while streaming) and
    // remember what kind of work is needed so no update is lost between frames.
    const k = u && u.sessionUpdate;
    if (k === 'x_replay_end' || k === 'x_replay_start') this.needFull = true;
    else if (!k || META_RE.test(k)) this.needMeta = true;
    if (this.raf) return;
    const wait = Math.max(0, 50 - (performance.now() - (this.lastRender || 0)));
    this.raf = setTimeout(() => requestAnimationFrame(() => {
      this.raf = null;
      if (this.dead) return;
      this.lastRender = performance.now();
      const full = this.needFull, meta = this.needMeta;
      this.needFull = this.needMeta = false;
      if (full) return this.renderAll(true);
      this.renderMessages(false);
      if (meta) { this.renderComposerState(); this.renderHeader(); }
      if (this.stick) this.scrollBottom(false);
    }), wait);
  }

  scrollBottom(instant) { requestAnimationFrame(() => { this.timeline.scrollTop = this.timeline.scrollHeight; }); }

  sig(m) {
    let x = m.role + (m.parts ? m.parts.length : 0) + (m.output ? m.output.length : 0) + (m.running ? 'r' : '') + (m.stopReason || '');
    if (m.parts) for (const p of m.parts) x += '|' + p.type + (p.text ? p.text.length : 0) + (p.status || '') + (p.rawOutput ? 'o' + JSON.stringify(p.rawOutput).length : '') + (p.content ? 'c' + p.content.length : '') + (p.title || '') + (p.closed ? 'x' : '');
    return x;
  }

  structSig(m, permIds) {
    let x = m.role + ':' + (m.parts ? m.parts.length : 0) + ':' + (m.running ? 'r' : '') + ':' + (m.stopReason || '') + ':' + (permIds.size ? [...permIds].join() : '');
    if (m.parts) {
      for (let i = 0; i < m.parts.length; i++) {
        const p = m.parts[i];
        const isOpenStream = !p.closed && (p.type === 'text' || p.type === 'thinking') && i >= m.parts.length - 2;
        x += '|' + p.type + (isOpenStream ? '' : (p.text ? p.text.length : 0)) + (p.status || '') + (p.rawOutput ? 'o' + JSON.stringify(p.rawOutput).length : '') + (p.content ? 'c' + p.content.length : '') + (p.title || '') + (p.closed ? 'x' : '');
      }
    }
    return x;
  }

  renderMessages(full) {
    const s = this.s; if (!s) return;
    const msgs = s.messages;
    if (s.replaying && !msgs.length) { this.inner.innerHTML = ''; this.inner.appendChild(h('div.empty-state', h('div.working', h('div.agy-orb.sm.working'), t('session.loading')))); return; }
    const empty = this.inner.querySelector('.empty-state'); if (empty) empty.remove();
    const ids = new Set(msgs.map(m => m.id));
    for (const [id, rec] of this.msgEls) if (!ids.has(id)) { rec.el.remove(); this.msgEls.delete(id); }
    const start = full ? 0 : Math.max(0, msgs.length - 4);
    const permIds = new Set(s.permissions.map(p => p.toolCall && p.toolCall.toolCallId));
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i];
      const isLast = i === msgs.length - 1;
      let rec = this.msgEls.get(m.id);
      if (rec && i < start) continue;
      const sg = this.sig(m) + (permIds.size ? [...permIds].join() : '') + (isLast && s.running ? 'L' : '');
      if (rec && rec.sig === sg) continue;

      // Fast in-place streaming patch: NEVER destroy/recreate DOM while text/thinking chunks stream in!
      const sSig = this.structSig(m, permIds);
      if (rec && m.role === 'assistant' && rec.structSig === sSig && (rec.streamTextEl || rec.streamThinkEl) && m.parts && m.parts.length) {
        let patched = false;
        for (let k = Math.max(0, m.parts.length - 2); k < m.parts.length; k++) {
          const lp = m.parts[k];
          if (!lp || lp.closed) continue;
          if (lp.type === 'text' && rec.streamTextEl && lp.text.trim()) {
            rec.streamTextEl.innerHTML = mdHtml(lp);
            rec.streamTextEl.classList.toggle('cursor-blink', !!(isLast && s.running && !lp.closed && k === m.parts.length - 1));
            patched = true;
          } else if (lp.type === 'thinking' && rec.streamThinkEl && lp.text.trim()) {
            rec.streamThinkEl.innerHTML = mdHtml(lp);
            if (rec.streamThinkLenEl) rec.streamThinkLenEl.textContent = '· ' + lp.text.length + ' chars';
            patched = true;
          }
        }
        if (patched) {
          if (rec.orbEl) rec.orbEl.classList.toggle('working', !!(isLast && s.running));
          rec.sig = sg;
          continue;
        }
      }

      const built = this.renderMessage(m, isLast, permIds);
      const el = built.el || built;
      if (rec) {
        rec.el.replaceWith(el);
      } else {
        el.classList.add('msg-enter');
        const next = msgs.slice(i + 1).map(x => this.msgEls.get(x.id)).find(Boolean);
        if (next) this.inner.insertBefore(el, next.el); else this.inner.insertBefore(el, this.workingEl && this.workingEl.parentNode === this.inner ? this.workingEl : null);
      }
      this.msgEls.set(m.id, {
        el, sig: sg, structSig: sSig,
        streamTextEl: built.streamTextEl || null,
        streamThinkEl: built.streamThinkEl || null,
        streamThinkLenEl: built.streamThinkLenEl || null,
        orbEl: built.orbEl || null,
      });
    }
    if (!msgs.length && !s.running) this.inner.appendChild(h('div.empty-state', h('div.agy-orb-stage', h('div.agy-orb-dots'), h('div.agy-orb.md')), h('div', { style: { fontWeight: 600, color: 'var(--text)' } }, t('session.empty')), h('div.faint.mono', { style: { fontSize: '12px' } }, shortPath(s.cwd, state.home))));
    this.renderWorking();
  }

  renderWorking() {
    const s = this.s;
    if (!this.workingEl) this.workingEl = h('div.working');
    if (s && s.running) {
      const el = this.workingEl; el.innerHTML = '';
      const secs = s.turnStartedAt ? Math.round((Date.now() - s.turnStartedAt) / 1000) : 0;
      el.append(h('div.agy-orb.sm.working'), h('span', s.permissions.length ? t('perm.title') : t('session.working')), h('span.faint.mono', secs + 's'));
      if (el.parentNode !== this.inner) this.inner.appendChild(el);
      else if (el !== this.inner.lastChild) this.inner.appendChild(el);
    } else if (this.workingEl.parentNode) this.workingEl.remove();
  }

  renderMessage(m, isLast, permIds) {
    const s = this.s;
    if (m.role === 'user') {
      const text = m.parts.filter(p => p.type === 'text').map(p => p.text).join('\n');
      const bubble = h('div.bubble');
      bubble.innerHTML = escapeHtml(text).replace(/(^|\s)@([^\s]+)/g, '$1<span class="mention">@$2</span>');
      const atts = m.parts.filter(p => p.type !== 'text');
      return h('div.msg.msg-user', { 'data-mid': m.id },
        atts.length ? h('div.att-row', atts.map(p => p.type === 'image' ? h('img.att-img', { src: p.data ? `data:${p.mimeType};base64,${p.data}` : p.uri, on: { click: e => lightbox(e.target.src) } }) : h('span.att-file', icon('file', 13), basename(p.name || p.uri)))) : null,
        text ? bubble : null,
        h('div.msg-actions', h('span', relTime(m.time, getLang())),
          h('button.icon-btn.sm', { title: t('msg.copy'), on: { click: () => copyText(text).then(() => toast(t('common.copied'), 'success')) } }, icon('copy', 13)),
          h('button.icon-btn.sm', { title: t('msg.edit'), on: { click: () => { this.ta.value = text; this.autosize(); this.ta.focus(); this.onInput(); } } }, icon('edit', 13)),
          text ? h('button.icon-btn.sm', { title: t('msg.resend'), on: { click: () => this.send(text) } }, icon('refresh', 13)) : null));
    }
    if (m.role === 'shell') {
      const el = h('div.msg.msg-shell', { 'data-mid': m.id });
      const tool = h('div.tool.term-card' + (m.exitCode ? '.failed' : ''),
        h('div.tool-head', statusIcon(m.running ? 'in_progress' : m.exitCode ? 'failed' : 'completed'), h('span.tname', '!'), h('span.targ', m.command),
          m.running ? h('button.btn.sm', { on: { click: e => { e.stopPropagation(); POST(`/api/shell/${m.id}/kill`); } } }, t('prompt.stop')) : h('span.stat', m.exitCode ? 'exit ' + m.exitCode : ''),
          h('button.icon-btn.sm', { title: 'Send output to agent', on: { click: e => { e.stopPropagation(); this.ta.value = `Output of \`${m.command}\`:\n\n\`\`\`\n${m.output.slice(-8000)}\n\`\`\`\n`; this.autosize(); this.ta.focus(); } } }, icon('send', 13))),
        h('div.tool-body', h('pre.out', m.output || (m.running ? '…' : ''))));
      el.appendChild(tool);
      return el;
    }
    if (m.role === 'error') return h('div.msg', { 'data-mid': m.id }, h('div.msg-error', icon('alert', 14), ' ', m.parts.map(p => p.text).join('')));

    // assistant
    const el = h('div.msg.msg-assistant', { 'data-mid': m.id });
    const ag = agentInfo(s && s.agent);
    const modelCfg = s && cfgBy(s, 'model');
    const modelObj = s && s.models && s.models.availableModels.find(x => x.modelId === s.models.currentModelId);
    const modelLabel = modelCfg ? cfgName(modelCfg) : modelObj ? modelObj.name : '';
    const orbEl = h('div.agy-orb.sm' + (isLast && s && s.running ? '.working' : ''));
    el.appendChild(h('div.msg-asst-head',
      orbEl,
      h('b', ag.name),
      modelLabel ? h('span.pill.xs', modelLabel) : null,
      m.time ? h('span.faint', { style: { fontSize: '11px' } }, relTime(m.time, getLang())) : null));
    const mode = state.prefs.timeline;
    let group = null;
    let streamTextEl = null, streamThinkEl = null, streamThinkLenEl = null;
    const flushGroup = () => { if (group) { el.appendChild(group.el); group = null; } };
    m.parts.forEach((p, idx) => {
      const key = m.id + ':' + idx;
      const isLastPart = idx === m.parts.length - 1;
      const isTail = idx >= m.parts.length - 2;
      if (p.type === 'text') {
        flushGroup();
        if (!p.text.trim()) return;
        const md = h('div.md' + (isLast && s.running && !p.closed && isLastPart ? '.cursor-blink' : ''));
        md.innerHTML = mdHtml(p);
        if (isTail && !p.closed) streamTextEl = md;
        el.appendChild(md);
      } else if (p.type === 'thinking') {
        if (mode === 'messages' || mode === 'quiet' || !p.text.trim()) return;
        const exp = this.overrides.has(key) ? this.overrides.get(key) : (mode === 'everything' || (isLast && s.running && !p.closed && isLastPart));
        const md = h('div.md'); md.innerHTML = mdHtml(p);
        const lenEl = h('span.faint', '· ' + p.text.length + ' chars');
        if (isTail && !p.closed) { streamThinkEl = md; streamThinkLenEl = lenEl; }
        const th = h('div.thinking' + (exp ? '' : '.collapsed'),
          h('div.thinking-head', { on: { click: () => { this.overrides.set(key, th.classList.contains('collapsed')); th.classList.toggle('collapsed'); } } }, icon('brain', 14), t('prompt.thinking'), lenEl, icon('chevronDown', 13)), md);
        if (group) group.body.appendChild(th); else el.appendChild(th);
      } else if (p.type === 'tool') {
        if (mode === 'messages') return;
        const isEdit = p.kind === 'edit' || /write|edit|replace/.test(p.name || '');
        if (mode === 'quiet' && !isEdit && !permIds.has(p.id)) return;
        const card = this.renderTool(p, key, permIds.has(p.id));
        if ((mode === 'compact' || mode === 'quiet') && !permIds.has(p.id)) {
          if (!group) {
            const body = h('div.group-body');
            const gkey = key + ':g';
            const exp = this.overrides.get(gkey) || false;
            const head = h('div.tool-head');
            const gel = h('div.tool-group' + (exp ? '' : '.collapsed'), head, body);
            head.addEventListener('click', () => { this.overrides.set(gkey, gel.classList.contains('collapsed')); gel.classList.toggle('collapsed'); });
            group = { el: gel, body, head, count: 0, running: false };
          }
          group.count++; if (p.status === 'in_progress' || p.status === 'pending') group.running = true;
          group.body.appendChild(card);
          group.head.innerHTML = '';
          group.head.append(statusIcon(group.running ? 'in_progress' : 'completed'), h('span.tname', `${group.count} ${group.count === 1 ? 'step' : 'steps'}`), h('span.targ', toolLabel(p).name + ' ' + toolLabel(p).arg), icon('chevronDown', 13, 'chev'));
        } else { flushGroup(); el.appendChild(card); }
      } else if (p.type === 'image') {
        flushGroup();
        el.appendChild(h('img.att-img', { src: p.data ? `data:${p.mimeType};base64,${p.data}` : p.uri, on: { click: e => lightbox(e.target.src) } }));
      }
    });
    flushGroup();
    if (m.stopReason || m.usage) {
      const text = m.parts.filter(p => p.type === 'text').map(p => p.text).join('\n\n');
      el.appendChild(h('div.msg-meta.msg-actions',
        m.duration ? h('span', fmtDur(m.duration)) : null,
        m.usage ? h('span', { title: JSON.stringify(m.usage) }, `${fmtNum(m.usage.inputTokens)} in · ${fmtNum(m.usage.outputTokens)} out`) : null,
        m.stopReason && m.stopReason !== 'end_turn' ? h('span', m.stopReason) : null,
        text ? h('button.icon-btn.sm', { title: t('msg.copy'), on: { click: () => copyText(text).then(() => toast(t('common.copied'), 'success')) } }, icon('copy', 13)) : null));
    }
    return { el, streamTextEl, streamThinkEl, streamThinkLenEl, orbEl };
  }

  renderTool(p, key, awaiting) {
    const mode = state.prefs.timeline;
    const l = toolLabel(p);
    const isEdit = p.kind === 'edit' || /write|edit|replace/.test(p.name || '');
    const isExec = p.kind === 'execute' || p.name === 'run_command' || l.ic === 'terminal';
    let defExp = mode === 'everything' || ((mode === 'detailed') && (isEdit || isExec)) || awaiting;
    if (p.name === 'update_steps') defExp = true;
    const exp = this.overrides.has(p.id) ? this.overrides.get(p.id) : defExp;
    const head = h('div.tool-head', statusIcon(p.status), icon(l.ic, 14), h('span.tname', l.name), h('span.targ', { title: l.arg }, l.arg));
    const body = h('div.tool-body');
    const card = h('div.tool' + (isExec ? '.term-card' : '') + (exp ? '' : '.collapsed') + (p.status === 'failed' ? '.failed' : '') + (awaiting ? '.awaiting' : ''), { 'data-tool': p.id }, head, body);
    let built = false;
    const build = () => {
      if (built) return; built = true;
      const inp = p.rawInput || {};
      if (p.name === 'update_steps' && Array.isArray(inp.steps)) {
        body.style.background = 'transparent';
        body.appendChild(stepsList(inp.steps));
        return;
      }
      if (isEdit) {
        const items = diffItems(p);
        for (const it of items) body.appendChild(renderDiff(it.before, it.after, it.path));
        if (!items.length) body.appendChild(h('pre.out', JSON.stringify(inp, null, 2)));
        const out = outputText(p); if (out && p.status === 'failed') body.appendChild(h('pre.out', out));
        return;
      }
      if (isExec) {
        const out = outputText(p);
        body.appendChild(h('pre.out', h('span', { style: { color: 'var(--accent)' } }, '$ ' + (inp.CommandLine || inp.command || l.arg || '')), '\n', out || (p.status === 'completed' ? '' : '…')));
        return;
      }
      if (p.name === 'invoke_subagent' || p.name === 'send_message') {
        body.appendChild(h('div.tool-section-label', 'Prompt'));
        body.appendChild(h('pre.out', inp.Prompt || inp.Message || JSON.stringify(inp, null, 2)));
        const out = outputText(p); if (out) { body.appendChild(h('div.tool-section-label', 'Result')); body.appendChild(h('pre.out', out.slice(0, 20000))); }
        return;
      }
      const out = outputText(p);
      const inStr = Object.keys(inp).length ? JSON.stringify(inp, null, 2) : '';
      if (inStr) { body.appendChild(h('div.tool-section-label', 'Input')); const pre = h('pre.out'); pre.innerHTML = highlight(inStr, 'json'); body.appendChild(pre); }
      if (out) { body.appendChild(h('div.tool-section-label', 'Output')); body.appendChild(h('pre.out', out.length > 30000 ? out.slice(0, 30000) + '\n… (truncated)' : out)); }
    };
    if (isEdit) {
      const items = diffItems(p);
      const { add, del } = editStats(p, items);
      if (items.length) head.appendChild(h('span.stat', h('span.a', '+' + add), ' ', h('span.d', '-' + del)));
      const path = items[0] && items[0].path || (p.locations && p.locations[0] && p.locations[0].path);
      if (p.status === 'completed' && path) card.appendChild(h('div.tool-foot' + (exp ? '' : '.hidden'),
        h('button.btn.sm', { on: { click: () => emit('open-file', path) } }, icon('file', 13), t('common.open')),
        h('button.btn.sm', { on: { click: async () => { if (await confirmDialog(t('review.revertConfirm'))) { try { await POST(`/api/sessions/${this.id}/revert`, { toolCallId: p.id }); toast('Reverted', 'success'); emit('changes-dirty'); } catch (e) { toast(e.message, 'error'); } } } } }, icon('undo', 13), t('review.revert'))));
    } else if (p.endedAt && p.startedAt && p.endedAt - p.startedAt > 1500) head.appendChild(h('span.stat.faint', fmtDur(p.endedAt - p.startedAt)));
    head.appendChild(icon('chevronDown', 13, 'chev'));
    head.addEventListener('click', () => {
      const nowExp = card.classList.contains('collapsed');
      this.overrides.set(p.id, nowExp); card.classList.toggle('collapsed');
      const f = card.querySelector('.tool-foot'); if (f) f.classList.toggle('hidden', !nowExp);
      if (nowExp) build();
    });
    if (exp) build();
    return card;
  }

  onTimelineClick(e) {
    const pv = e.target.closest('.code-preview');
    if (pv) { openPreview(pv.closest('.code-block').querySelector('code').innerText); return; }
    const cp = e.target.closest('.code-copy');
    if (cp) { const code = cp.closest('.code-block').querySelector('code').innerText; copyText(code).then(() => { cp.textContent = t('common.copied'); setTimeout(() => cp.textContent = 'Copy', 1200); }); return; }
    const fl = e.target.closest('.file-link');
    if (fl) { e.preventDefault(); emit('open-file', fl.dataset.path.replace(/^file:\/\//, '').replace(/#.*$/, '')); }
  }

  jumpMessage(dir) {
    const users = [...this.inner.querySelectorAll('.msg-user')];
    if (!users.length) return;
    const top = this.timeline.getBoundingClientRect().top;
    let idx = users.findIndex(u => u.getBoundingClientRect().top - top > 5);
    if (idx < 0) idx = users.length;
    const target = dir < 0 ? users[Math.max(0, idx - 2)] : users[Math.min(users.length - 1, idx)];
    if (target) { this.stick = false; target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }

  // ---------------- composer ----------------
  buildComposer() {
    this.docks = h('div.col', { style: { gap: '8px' } });
    this.ta = h('textarea', { rows: 1, placeholder: t('prompt.placeholder'), spellcheck: true, dir: 'auto' });
    this.atts = h('div.composer-atts');
    this.bar = h('div.composer-bar');
    this.composer = h('div.composer', this.atts, this.ta, this.bar);
    this.fileInput = h('input', { type: 'file', multiple: true, style: { display: 'none' }, on: { change: () => { this.addFiles([...this.fileInput.files]); this.fileInput.value = ''; } } });
    this.composerInner = h('div.composer-inner', this.docks, this.composer, this.fileInput);
    this.composerWrap.appendChild(this.composerInner);
    this.ta.value = state.drafts[this.id] || '';
    this.ta.addEventListener('input', () => { this.autosize(); this.onInput(); state.drafts[this.id] = this.ta.value; });
    this.ta.addEventListener('keydown', e => this.onKey(e));
    this.ta.addEventListener('click', () => this.onInput());
    this.ta.addEventListener('paste', e => {
      const files = [...(e.clipboardData && e.clipboardData.files || [])];
      if (files.length) { e.preventDefault(); this.addFiles(files); }
    });
    this.composer.addEventListener('dragover', e => { e.preventDefault(); this.composer.classList.add('drag'); });
    this.composer.addEventListener('dragleave', () => this.composer.classList.remove('drag'));
    this.composer.addEventListener('drop', e => { e.preventDefault(); this.composer.classList.remove('drag'); this.addFiles([...e.dataTransfer.files]); });
    this.autosize();
    if (!state.isTouch) setTimeout(() => this.ta.focus(), 50);
  }

  autosize() { this.ta.style.height = 'auto'; this.ta.style.height = Math.min(this.ta.scrollHeight, innerHeight * 0.4) + 'px'; this.composer.classList.toggle('shell', this.ta.value.startsWith('!')); this.ta.placeholder = this.ta.value.startsWith('!') ? t('prompt.shellPlaceholder') : t('prompt.placeholder'); this.renderSendBtn(); }

  async addFiles(files) {
    for (const f of files) {
      try {
        if (f.type.startsWith('image/')) this.attachments.push({ kind: 'image', name: f.name || 'image.png', mimeType: f.type, data: await fileToBase64(f) });
        else if (f.size < 1024 * 1024) this.attachments.push({ kind: 'text', name: f.name, text: await fileToText(f) });
        else toast(`${f.name}: too large (max 1MB for text files)`, 'error');
      } catch (e) { toast(e.message, 'error'); }
    }
    this.renderAtts();
  }

  renderAtts() {
    this.atts.innerHTML = '';
    this.attachments.forEach((a, i) => this.atts.appendChild(h('span.chip', a.kind === 'image' ? h('img', { src: `data:${a.mimeType};base64,${a.data}` }) : icon('file', 13), h('span.ellipsis', a.name),
      h('button.icon-btn.sm', { on: { click: () => { this.attachments.splice(i, 1); this.renderAtts(); } } }, icon('x', 12)))));
    this.renderSendBtn();
  }

  renderComposerState() {
    const s = this.s; if (!s) return;
    // docks: permissions, queue, todos
    this.docks.innerHTML = '';
    for (const perm of s.permissions) this.docks.appendChild(this.renderPermission(perm));
    if (s.queue && s.queue.length) {
      this.docks.appendChild(h('div.dock', h('div.dock-head', icon('list', 14), h('b', t('session.queued', { count: s.queue.length }))),
        h('div.dock-body', s.queue.map(qi => h('div.queue-item', h('span.grow.ellipsis', qi.preview), h('button.icon-btn.sm', { title: 'Remove', on: { click: () => DEL(`/api/sessions/${this.id}/queue/${qi.id}`) } }, icon('x', 13)))))));
    }
    if (s.todos && s.todos.length && s.todos.some(x => x.status !== 'done' && x.status !== 'completed') ) {
      const done = s.todos.filter(x => x.status === 'done' || x.status === 'completed').length;
      const cur = s.todos.find(x => x.status === 'in_progress');
      const collapsed = this.todoCollapsed ?? state.isTouch;
      const dock = h('div.dock' + (collapsed ? '.collapsed' : ''), h('div.dock-head', { on: { click: () => { this.todoCollapsed = !dock.classList.contains('collapsed'); dock.classList.toggle('collapsed'); } } },
        icon('list', 14), h('b', t('todo.title')), h('span', `${done}/${s.todos.length}`), cur ? h('span.ellipsis.grow', '· ' + cur.title) : h('span.grow'), icon('chevronDown', 13)),
        h('div.dock-body', stepsList(s.todos)));
      this.docks.appendChild(dock);
    }
    this.renderBar();
  }

  renderPermission(perm) {
    const tc = perm.toolCall || {};
    const p = Object.assign({ rawInput: tc.rawInput || tc.args }, tc);
    const l = toolLabel(p);
    const detail = h('div.perm-detail');
    const items = diffItems(p);
    if (items.length) items.forEach(it => detail.appendChild(renderDiff(it.before, it.after, it.path)));
    else if ((p.rawInput || {}).CommandLine || (p.rawInput || {}).command) detail.appendChild(h('pre.out', '$ ' + (p.rawInput.CommandLine || p.rawInput.command)));
    else detail.appendChild(h('pre.out', JSON.stringify(p.rawInput || {}, null, 2)));
    const respond = async (optionId, always) => { try { await POST(`/api/sessions/${this.id}/permission`, { permissionId: perm.id, optionId, always }); } catch (e) { toast(e.message, 'error'); } };
    const allow = perm.options.find(o => o.kind === 'allow_once') || perm.options.find(o => /^allow/.test(o.kind));
    const allowAlways = perm.options.find(o => o.kind === 'allow_always');
    const deny = perm.options.find(o => /^reject/.test(o.kind));
    const btns = [];
    if (allow) btns.push(h('button.btn.primary', { on: { click: () => respond(allow.optionId) } }, icon('check', 14), t('perm.allow')));
    if (allowAlways) btns.push(h('button.btn', { on: { click: () => respond(allowAlways.optionId) } }, allowAlways.name));
    else if (allow) btns.push(h('button.btn', { title: `Auto-allow "${tc.name || tc.kind}" for this session`, on: { click: () => respond(allow.optionId, true) } }, t('perm.always')));
    if (deny) btns.push(h('button.btn.danger', { on: { click: () => respond(deny.optionId) } }, icon('x', 14), t('perm.deny')));
    for (const o of perm.options) if (![allow, allowAlways, deny].includes(o)) btns.push(h('button.btn', { on: { click: () => respond(o.optionId) } }, o.name));
    return h('div.dock.perm', h('div.dock-head', icon('shield', 15), h('b', t('perm.title')), h('span.ellipsis.grow.mono', `${l.name} ${l.arg}`)),
      h('div.perm-body', detail, h('div.perm-actions', btns)));
  }

  renderBar() {
    const s = this.s; this.bar.innerHTML = '';
    if (!s) return;
    const pills = h('div.pills'); this.bar.appendChild(pills);
    const bar = { appendChild: el => pills.appendChild(el) };
    // mode: ACP `modes` API, or a config option of category "mode" (opencode, goose, …)
    const modes = (s.modes && s.modes.availableModes) || [];
    const modeCfg = !modes.length && cfgBy(s, 'mode');
    if (modes.length) {
      const mode = modes.find(m => m.id === (s.modes && s.modes.currentModeId));
      bar.appendChild(h('button.pill' + (mode && mode.id !== modes[0].id ? '.on' : ''), { title: (mode && mode.description) || t('prompt.mode'), on: { click: e => menu(e.currentTarget, modes.map(m => ({ icon: m.id === mode?.id ? 'check' : 'zap', label: m.name, hint: '', run: () => this.setMode(m.id) }))) } }, icon(mode && mode.id === 'plan' ? 'list' : 'zap', 13), mode ? mode.name : 'Mode'));
    } else if (modeCfg) {
      const opts = cfgOptions(modeCfg);
      bar.appendChild(h('button.pill' + (opts[0] && modeCfg.currentValue !== opts[0].value ? '.on' : ''), { title: modeCfg.name || t('prompt.mode'), on: { click: e => menu(e.currentTarget, opts.map(o => ({ icon: o.value === modeCfg.currentValue ? 'check' : 'zap', label: o.name, hint: (o.description || '').slice(0, 60), run: () => this.setConfig(modeCfg.id, o.value) }))) } }, icon(/plan/i.test(modeCfg.currentValue) ? 'list' : 'zap', 13), cfgName(modeCfg)));
    }
    // provider (goose and others expose it as a config option)
    for (const o of (s.configOptions || []).filter(o => (o.category === 'provider' || o.id === 'provider') && (!o.type || o.type === 'select'))) {
      bar.appendChild(h('button.pill', { title: o.name || 'Provider', on: { click: () => openConfigPicker(o, v => this.setConfig(o.id, v), { title: o.name }) } }, icon('plug', 13), h('span.ellipsis', { style: { maxWidth: '120px' } }, cfgName(o))));
    }
    // model: config option (opencode "provider/model", agy family, goose…) or the ACP models list
    const modelCfg = cfgBy(s, 'model');
    const model = s.models && s.models.availableModels.find(m => m.modelId === s.models.currentModelId);
    if (modelCfg) bar.appendChild(h('button.pill', { title: t('model.choose'), on: { click: () => openConfigPicker(modelCfg, v => this.setConfig(modelCfg.id, v), { title: t('model.choose') }) } }, icon('cpu', 13), h('span.ellipsis', { style: { maxWidth: '170px' } }, cfgName(modelCfg) || 'Model')));
    else if (s.models && s.models.availableModels.length) bar.appendChild(h('button.pill', { title: t('model.choose'), on: { click: () => openModelPicker(s, id => this.setModel(id)) } }, icon('cpu', 13), h('span.ellipsis', { style: { maxWidth: '170px' } }, model ? model.name : 'Model')));
    // thinking / effort level
    const lvl = cfgBy(s, 'thought_level');
    if (lvl) {
      const name = cfgName(lvl);
      bar.appendChild(h('button.pill', { title: lvl.name || t('prompt.thinking'), on: { click: e => menu(e.currentTarget, cfgOptions(lvl).map(o => ({ icon: o.value === lvl.currentValue ? 'check' : 'brain', label: o.name, run: () => this.setConfig(lvl.id, o.value) }))) } }, icon('brain', 13), h('span.hide-mobile', name), h('span.show-mobile', name.slice(0, 1).toUpperCase())));
    }
    // any other select option the agent exposes
    const shown = new Set(['mode', 'model', 'thought_level', 'provider']);
    for (const o of (s.configOptions || []).filter(o => (!o.type || o.type === 'select') && !shown.has(o.category) && !shown.has(o.id) && o !== modeCfg)) {
      bar.appendChild(h('button.pill', { title: o.description || o.name, on: { click: e => menu(e.currentTarget, cfgOptions(o).map(x => ({ icon: x.value === o.currentValue ? 'check' : 'settings', label: x.name, run: () => this.setConfig(o.id, x.value) }))) } }, icon('settings', 13), h('span.ellipsis', { style: { maxWidth: '110px' } }, `${o.name}: ${cfgName(o)}`)));
    }
    // auto-accept
    bar.appendChild(h('button.pill' + (s.autoApprove ? '.warn' : ''), { title: t('prompt.autoAccept'), on: { click: () => this.toggleAuto() } }, icon('shield', 13), s.autoApprove ? h('span.hide-mobile', 'Auto') : null));
    const right = h('div.row', { style: { gap: '6px', flex: 'none' } }); this.bar.appendChild(right);
    bar.appendChild = el => right.appendChild(el); bar.append = (...els) => right.append(...els);
    // context ring
    if (s.usage && s.usage.size) {
      const pct = Math.min(1, s.usage.used / s.usage.size);
      const R = 9, C = 2 * Math.PI * R;
      const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      ring.setAttribute('viewBox', '0 0 22 22'); ring.setAttribute('class', 'ctx-ring');
      ring.innerHTML = `<circle cx="11" cy="11" r="${R}" fill="none" stroke="var(--border-strong)" stroke-width="2.5"/><circle cx="11" cy="11" r="${R}" fill="none" stroke="${pct > .8 ? 'var(--danger)' : pct > .5 ? 'var(--warning)' : 'var(--accent)'}" stroke-width="2.5" stroke-dasharray="${C * pct} ${C}" transform="rotate(-90 11 11)" stroke-linecap="round"/>`;
      const tk = s.tokens || {};
      bar.appendChild(h('span.row', { style: { gap: '4px' }, title: `${t('prompt.context')}: ${fmtNum(s.usage.used)} / ${fmtNum(s.usage.size)} (${Math.round(pct * 100)}%)\nIn ${fmtNum(tk.input)} · Out ${fmtNum(tk.output)} · Cached ${fmtNum(tk.cached)} · Thought ${fmtNum(tk.thought)}` }, ring, h('span.faint.hide-mobile', { style: { fontSize: '11.5px' } }, Math.round(pct * 100) + '%')));
    }
    bar.appendChild(h('button.icon-btn', { title: t('prompt.attach'), on: { click: () => this.fileInput.click() } }, icon('paperclip', 16)));
    this.stopBtn = h('button.send-btn.stop', { title: t('prompt.stop') + ' (Esc Esc)', on: { click: () => this.cancel() } }, icon('stop', 14));
    this.sendBtn = h('button.send-btn', { title: t('prompt.send'), on: { click: () => this.submit() } }, icon('send', 16));
    bar.append(this.stopBtn, this.sendBtn);
    this.renderSendBtn();
  }

  renderSendBtn() {
    if (!this.sendBtn) return;
    const s = this.s; const running = s && s.running;
    const has = this.ta.value.trim() || this.attachments.length;
    this.stopBtn.classList.toggle('hidden', !running);
    this.sendBtn.classList.toggle('hidden', running && !has);
    this.sendBtn.disabled = !has;
    this.sendBtn.title = running ? (state.prefs.followup === 'steer' ? t('prompt.steer') : t('prompt.queue')) : t('prompt.send');
  }

  async setMode(id) { try { await POST(`/api/sessions/${this.id}/mode`, { modeId: id }); } catch (e) { toast(e.message, 'error'); } }
  async setModel(id) { try { await POST(`/api/sessions/${this.id}/model`, { modelId: id }); } catch (e) { toast(e.message, 'error'); } }
  async setConfig(cid, v) { try { await POST(`/api/sessions/${this.id}/config`, { configId: cid, value: v }); } catch (e) { toast(e.message, 'error'); } }
  cycleMode(dir = 1) {
    const s = this.s; if (!s) return;
    const modes = (s.modes && s.modes.availableModes) || [];
    if (modes.length) {
      const i = modes.findIndex(m => m.id === s.modes.currentModeId);
      const next = modes[(i + dir + modes.length) % modes.length];
      this.setMode(next.id); toast(`${t('prompt.mode')}: ${next.name}`); return;
    }
    const mc = cfgBy(s, 'mode'); if (!mc) return;
    const opts = cfgOptions(mc); const i = opts.findIndex(o => o.value === mc.currentValue);
    const next = opts[(i + dir + opts.length) % opts.length];
    if (next) { this.setConfig(mc.id, next.value); toast(`${t('prompt.mode')}: ${next.name}`); }
  }
  cycleEffort() {
    const s = this.s; const lvl = s && cfgBy(s, 'thought_level'); if (!lvl) return;
    const opts = cfgOptions(lvl); const i = opts.findIndex(o => o.value === lvl.currentValue);
    const next = opts[(i + 1) % opts.length];
    this.setConfig(lvl.id, next.value); toast(`${t('prompt.thinking')}: ${next.name}`);
  }
  async cancel() { try { await POST(`/api/sessions/${this.id}/cancel`); } catch (e) { toast(e.message, 'error'); } }

  // ---- popups ----
  onInput() {
    const v = this.ta.value, pos = this.ta.selectionStart;
    const before = v.slice(0, pos);
    const slash = /^\/(\S*)$/.exec(before);
    const at = /(^|\s)@([^\s]*)$/.exec(before);
    if (slash) this.showCommands(slash[1]);
    else if (at) this.showFiles(at[2], pos - at[2].length - 1);
    else this.closePopup();
  }

  closePopup() { if (this.popup) { this.popup.el.remove(); this.popup = null; } }

  openPopup(items, onPick, headText) {
    this.closePopup();
    if (!items.length) return;
    const el = h('div.popup');
    if (headText) el.appendChild(h('div.popup-head', headText));
    const rows = items.map((it, i) => {
      const r = h('div.popup-item' + (i === 0 ? '.sel' : ''), it.icon ? icon(it.icon, 14) : null, h('span.name', it.label), it.desc ? h('span.desc', it.desc) : null);
      r.addEventListener('mousedown', e => { e.preventDefault(); onPick(it); this.closePopup(); });
      el.appendChild(r); return r;
    });
    this.composerInner.appendChild(el);
    this.popup = { el, rows, items, sel: 0, onPick };
  }

  showCommands(qq) {
    const s = this.s;
    const local = [
      { label: '/new', desc: t('session.new'), run: () => runCmd('session.new') },
      { label: '/model', desc: t('model.choose'), run: () => openModelPicker(s, id => this.setModel(id)) },
      { label: '/mode', desc: t('mode.cycle'), run: () => this.cycleMode() },
      { label: '/export', desc: t('session.exportMd'), run: () => download(`session-${this.id}.md`, sessionToMarkdown(s), 'text/markdown') },
      { label: '/terminal', desc: t('terminal.new'), run: () => emit('panel', 'terminal', true) },
      { label: '/review', desc: t('panel.review'), run: () => emit('panel', 'review', true) },
      { label: '/settings', desc: t('settings.title'), run: () => runCmd('settings.open') },
      { label: '/shortcuts', desc: t('shortcuts.title'), run: () => runCmd('help.shortcuts') },
    ].map(x => Object.assign(x, { icon: 'zap', local: true }));
    const agy = ((s && s.commands) || []).map(c => ({ label: '/' + c.name, desc: c.description, icon: 'sparkles', name: c.name }));
    const all = agy.concat(local).filter(c => c.label.slice(1).toLowerCase().includes(qq.toLowerCase())).slice(0, 40);
    this.openPopup(all, it => {
      if (it.local) { this.ta.value = ''; this.autosize(); it.run(); }
      else { this.ta.value = it.label + ' '; this.autosize(); this.ta.focus(); }
    }, 'Commands');
  }

  showFiles = debounce(async (qq, atPos) => {
    const s = this.s; if (!s) return;
    let files = [];
    try { files = await GET('/api/fs/search?' + q({ cwd: s.cwd, q: qq })); } catch (_) {}
    const cur = this.ta.value.slice(0, this.ta.selectionStart);
    if (!/(^|\s)@([^\s]*)$/.test(cur)) return;
    this.openPopup(files.slice(0, 30).map(f => ({ label: f, icon: f.endsWith('/') ? 'folder' : 'file' })), it => {
      const v = this.ta.value; const pos = this.ta.selectionStart;
      const start = v.slice(0, pos).lastIndexOf('@');
      this.ta.value = v.slice(0, start) + '@' + it.label + ' ' + v.slice(pos);
      this.mentions.add(it.label);
      const np = start + it.label.length + 2; this.ta.setSelectionRange(np, np); this.ta.focus(); this.autosize();
    }, 'Files');
  }, 90);

  onKey(e) {
    if (this.popup) {
      const p = this.popup;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); p.rows[p.sel].classList.remove('sel');
        p.sel = (p.sel + (e.key === 'ArrowDown' ? 1 : -1) + p.rows.length) % p.rows.length;
        p.rows[p.sel].classList.add('sel'); p.rows[p.sel].scrollIntoView({ block: 'nearest' }); return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const it = p.items[p.sel]; this.closePopup(); p.onPick(it); return; }
      if (e.key === 'Escape') { e.preventDefault(); this.closePopup(); return; }
    }
    if (e.key === 'Tab' && e.shiftKey) { e.preventDefault(); this.cycleMode(); return; }
    if (e.key === 'Escape') {
      if (this.s && this.s.running) {
        if (Date.now() - this.lastEsc < 1500) { this.cancel(); this.lastEsc = 0; toast(t('prompt.stop')); }
        else { this.lastEsc = Date.now(); toast('Press Esc again to interrupt', 'info', 1500); }
      }
      return;
    }
    if (e.key === 'Enter' && !e.isComposing) {
      const mod = e.ctrlKey || e.metaKey;
      if ((state.prefs.enterSend && !e.shiftKey && !mod) || (mod)) {
        e.preventDefault();
        this.submit(mod && e.shiftKey ? 'steer' : undefined);
      }
    }
    if (e.key === 'ArrowUp' && !this.ta.value && this.s) {
      const last = [...this.s.messages].reverse().find(m => m.role === 'user');
      if (last) { e.preventDefault(); this.ta.value = last.parts.filter(p => p.type === 'text').map(p => p.text).join('\n'); this.autosize(); }
    }
  }

  async submit(how) {
    const text = this.ta.value;
    if (!text.trim() && !this.attachments.length) return;
    const s = this.s; if (!s) return;
    this.closePopup();
    if (text.startsWith('!')) {
      const cmd = text.slice(1).trim();
      this.ta.value = ''; this.autosize(); state.drafts[this.id] = '';
      try { await POST(`/api/sessions/${this.id}/shell`, { command: cmd }); } catch (e) { toast(e.message, 'error'); }
      return;
    }
    await this.send(text, how);
  }

  async send(text, how) {
    const s = this.s; if (!s || this.sending) return;
    this.sending = true;
    const blocks = [];
    if (text.trim()) blocks.push({ type: 'text', text });
    const seen = new Set();
    for (const m of text.matchAll(/(?:^|\s)@([^\s]+)/g)) {
      const rel = m[1].replace(/[.,;:!?)]+$/, '');
      if (seen.has(rel) || !(this.mentions.has(rel) || /[./]/.test(rel))) continue;
      seen.add(rel);
      const abs = rel.startsWith('/') ? rel : (s.cwd.replace(/\/$/, '') + '/' + rel.replace(/\/$/, ''));
      blocks.push({ type: 'resource_link', uri: 'file://' + abs, name: rel });
    }
    for (const a of this.attachments) {
      if (a.kind === 'image') blocks.push({ type: 'image', mimeType: a.mimeType, data: a.data });
      else blocks.push({ type: 'resource', resource: { uri: 'file:///attachments/' + a.name, mimeType: 'text/plain', text: a.text } });
    }
    const steer = how === 'steer' || (s.running && state.prefs.followup === 'steer');
    this.ta.value = ''; this.attachments = []; this.mentions.clear(); state.drafts[this.id] = '';
    this.renderAtts(); this.autosize(); this.stick = true;
    try {
      const r = await POST(`/api/sessions/${this.id}/prompt`, { prompt: blocks, steer });
      if (r.queued) toast(t('session.queued', { count: (this.s.queue || []).length || 1 }));
    } catch (e) { toast(e.message, 'error'); if (!this.ta.value) { this.ta.value = text; this.autosize(); } }
    finally { this.sending = false; }
  }

  insertMention(rel) {
    const v = this.ta.value;
    this.ta.value = (v && !/\s$/.test(v) ? v + ' ' : v) + '@' + rel + ' ';
    this.mentions.add(rel); this.autosize(); this.ta.focus();
  }
}

function stepsList(steps) {
  const total = steps.length || 1;
  const done = steps.filter(st => st.status === 'done' || st.status === 'completed').length;
  const pct = Math.round((done / total) * 100);
  return h('div',
    h('div.plan-bar', h('div.plan-bar-fill', { style: { width: pct + '%' } })),
    h('div.steps-inline', steps.map(st => {
      const status = st.status === 'completed' ? 'done' : st.status;
      return h('div.step.' + status, h('span.box', status === 'done' ? icon('check', 10) : status === 'failed' ? icon('x', 10) : null), h('span', st.title || st.content));
    })));
}
