// Right-hand panel: Review (session + git changes), Files (tree + viewer), Terminal (xterm over WebSocket).
import { h, icon, GET, POST, PUT, DEL, q, toast, renderDiff, diffStats, basename, shortPath, langOf, highlight, fmtSize, copyText, escapeHtml, apiUrl, wsUrl } from './util.js';
import { t } from './i18n.js';
import { state, emit, on, activeSession, setPref, agentInfo, defaultAgentId } from './store.js';
import { confirmDialog, openFileFinder } from './dialogs.js';
import { currentView } from './session.js';

let root, agentCardEl, tabsEl, bodyEl;
const files = { cwd: null, expanded: new Set(), selected: null, hidden: false, editing: false, hl: null };
const review = { mode: 'session', collapsed: new Set() };
const term = { active: null, xterms: new Map() }; // id -> {term, fit, ws, el}

export function mountPanel(el) {
  root = el;
  root.innerHTML = '';
  const resizer = h('div.resizer');
  agentCardEl = h('div.panel-agent-card.hide-mobile');
  tabsEl = h('div.ptabs');
  bodyEl = h('div.pbody');
  root.append(resizer, agentCardEl, tabsEl, bodyEl);
  on('session-updated', () => { if (state.panel.open) renderAgentCard(); });
  on('agents', () => { if (state.panel.open) renderAgentCard(); });
  resizer.addEventListener('pointerdown', e => {
    e.preventDefault(); resizer.classList.add('drag');
    const total = document.getElementById('app').clientWidth;
    const rtl = document.documentElement.dir === 'rtl';
    const move = ev => {
      const w = rtl ? ev.clientX : total - ev.clientX;
      const pct = Math.max(25, Math.min(75, (w / total) * 100));
      document.documentElement.style.setProperty('--panel-w', pct + '%');
      fitTerm();
    };
    const up = () => { resizer.classList.remove('drag'); removeEventListener('pointermove', move); removeEventListener('pointerup', up); setPref('panelWidth', getComputedStyle(document.documentElement).getPropertyValue('--panel-w').trim()); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  on('changes-dirty', () => { if (state.panel.open && state.panel.tab === 'review') renderBody(); });
  on('session-updated', (sid, u) => {
    if (sid !== state.activeId || !state.panel.open || state.panel.tab !== 'review') return;
    if (u && (u.sessionUpdate === 'x_turn_end' || (u.sessionUpdate === 'tool_call_update' && u.status === 'completed' && u.kind === 'edit'))) debRender();
  });
  on('terminals', () => { if (state.panel.open && state.panel.tab === 'terminal') renderTabsTerm(); });
  on('prefs', k => { if (k === 'theme' || k === 'scheme') updateXtermThemes(); });
  addEventListener('resize', () => fitTerm());
}
function updateXtermThemes() {
  const css = getComputedStyle(document.documentElement);
  const v = n => css.getPropertyValue('--' + n).trim();
  const th = { background: v('bg-deep'), foreground: v('text'), cursor: v('accent'), selectionBackground: 'rgba(124,140,255,.3)' };
  for (const x of term.xterms.values()) { try { x.term.options.theme = th; } catch (_) {} }
}
let debT; function debRender() { clearTimeout(debT); debT = setTimeout(renderBody, 400); }

function renderAgentCard() {
  if (!agentCardEl) return;
  const s = activeSession();
  const ag = agentInfo((s && s.agent) || defaultAgentId());
  const running = !!(s && s.running);
  const perms = s && s.permissions && s.permissions.length;
  const todos = (s && s.todos) || [];
  const done = todos.filter(x => x.status === 'done' || x.status === 'completed').length;
  const pct = todos.length ? Math.round((done / todos.length) * 100) : 0;
  const statusText = perms ? t('perm.title') : running ? t('session.working') + '…' : ag.status === 'ready' ? t('status.ready') : (ag.status || t('status.connected'));
  agentCardEl.innerHTML = '';
  agentCardEl.append(
    h('div.panel-orb-mini', h('div.agy-orb-dots'), h('div.agy-orb.md' + (running ? '.working' : ''))),
    h('div.grow', { style: { minWidth: 0 } },
      h('div.row', { style: { gap: '6px' } },
        h('span.dot.' + (perms ? 'warn' : running ? 'run' : ag.status === 'ready' ? 'ok' : 'err')),
        h('b.ellipsis', ag.name),
        todos.length ? h('span.faint.mono', { style: { marginInlineStart: 'auto', fontSize: '11px' } }, `${pct}%`) : null),
      h('div.muted.ellipsis', { style: { fontSize: '12px', marginTop: '2px' } }, statusText),
      todos.length ? h('div.plan-bar', { style: { margin: '6px 0 0' } }, h('div.plan-bar-fill', { style: { width: pct + '%' } })) : null));
}

export function renderPanel() {
  if (!root) return;
  const p = state.panel;
  root.classList.toggle('hidden', !p.open);
  if (!p.open) return;
  renderAgentCard();
  tabsEl.innerHTML = '';
  const tab = (id, ic, label) => h('button.ptab' + (p.tab === id ? '.active' : ''), { on: { click: () => { p.tab = id; renderPanel(); emit('panel-changed'); } } }, icon(ic, 15), label);
  tabsEl.append(tab('review', 'diff', t('panel.review')), tab('files', 'folder', t('panel.files')), tab('terminal', 'terminal', t('panel.terminal')), h('span.grow'),
    h('button.icon-btn', { title: t('panel.close'), on: { click: () => { p.open = false; renderPanel(); emit('panel-changed'); } } }, icon('x', 17)));
  renderBody();
}

function cwd() { const s = activeSession(); return (s && s.cwd) || state.activeProject || state.home; }

function renderBody() {
  if (!bodyEl) return;
  const tab = state.panel.tab;
  // keep terminal DOM alive when switching tabs
  for (const x of term.xterms.values()) if (x.el.parentNode) x.el.remove();
  bodyEl.innerHTML = '';
  if (tab === 'review') renderReview();
  else if (tab === 'files') renderFiles();
  else renderTerminal();
}

// ---------------- review ----------------
async function renderReview() {
  const sid = state.activeId;
  const bar = h('div.subbar',
    h('div.seg', h('button' + (review.mode === 'session' ? '.on' : ''), { on: { click: () => { review.mode = 'session'; renderBody(); } } }, t('review.session')),
      h('button' + (review.mode === 'git' ? '.on' : ''), { on: { click: () => { review.mode = 'git'; renderBody(); } } }, t('review.git'))),
    h('span.grow'), h('button.icon-btn.sm', { title: t('common.refresh'), on: { click: () => renderBody() } }, icon('refresh', 14)));
  const list = h('div.scroll', h('div.muted.pad', t('common.loading')));
  bodyEl.append(bar, list);
  try {
    if (review.mode === 'session') {
      if (!sid) { list.innerHTML = ''; list.appendChild(h('div.muted.pad', t('review.none'))); return; }
      const ch = await GET(`/api/sessions/${sid}/changes`);
      list.innerHTML = '';
      if (!ch.length) {
        // fallback: diffs reported by the agent's edit tool calls (e.g. sessions edited outside agy-web)
        const tools = [];
        const s = activeSession();
        for (const m of (s ? s.messages : [])) for (const p of (m.parts || [])) if (p.type === 'tool') for (const c of (p.content || [])) if (c.type === 'diff') tools.push(c);
        if (!tools.length) { list.appendChild(h('div.empty-state', icon('diff', 28), t('review.none'))); return; }
        list.appendChild(h('div.faint.pad', { style: { fontSize: '12px' } }, 'Edits reported by the agent (no snapshots for this session, revert unavailable)'));
        for (const c of tools) { const st = diffStats(c.oldText || '', c.newText || ''); list.appendChild(changeItem(c.path + '#' + tools.indexOf(c), c.oldText ? 'modified' : 'added', st.add, st.del, () => renderDiff(c.oldText || '', c.newText || '', c.path), [h('button.icon-btn.sm', { title: t('common.open'), on: { click: e => { e.stopPropagation(); openFile(c.path); } } }, icon('file', 13))])); }
        return;
      }
      let ta = 0, td = 0;
      for (const c of ch) { const st = diffStats(c.before || '', c.after || ''); c.add = st.add; c.del = st.del; ta += st.add; td += st.del; }
      bar.insertBefore(h('span.mono.faint', { style: { fontSize: '12px' } }, `${ch.length} files `, h('span', { style: { color: 'var(--success)' } }, '+' + ta), ' ', h('span', { style: { color: 'var(--danger)' } }, '-' + td)), bar.children[1]);
      bar.appendChild(h('button.btn.sm', { on: { click: async () => { if (await confirmDialog(t('review.revertConfirm'), { danger: true, okText: t('review.revertAll') })) { await POST(`/api/sessions/${sid}/revert`, {}); toast('Reverted', 'success'); renderBody(); } } } }, icon('undo', 13), t('review.revertAll')));
      for (const c of ch) list.appendChild(changeItem(c.path, c.status, c.add, c.del, () => renderDiff(c.before || '', c.after || '', c.path), [
        h('button.icon-btn.sm', { title: t('common.open'), on: { click: e => { e.stopPropagation(); openFile(c.path); } } }, icon('file', 13)),
        h('button.icon-btn.sm', { title: t('review.revert'), on: { click: async e => { e.stopPropagation(); if (await confirmDialog(t('review.revertConfirm'))) { await POST(`/api/sessions/${sid}/revert`, { path: c.path }); toast('Reverted', 'success'); renderBody(); } } } }, icon('undo', 13))]));
    } else {
      const dir = cwd();
      const st = await GET('/api/git/status?' + q({ cwd: dir }));
      list.innerHTML = '';
      if (!st.repo) { list.appendChild(h('div.empty-state', icon('git', 28), t('review.notRepo'))); return; }
      bar.insertBefore(h('span.pill', icon('git', 12), st.branch), bar.children[1]);
      if (!st.files.length) { list.appendChild(h('div.empty-state', icon('check', 28), t('review.none'))); return; }
      for (const f of st.files) {
        const code = f.status.trim()[0] || 'M';
        list.appendChild(changeItem(f.path, code === '?' ? 'U' : code, f.add, f.del, async () => {
          const d = await GET('/api/git/diff?' + q({ cwd: dir, path: f.path }));
          return renderDiff(d.before || '', d.after || '', f.path);
        }, [h('button.icon-btn.sm', { title: t('common.open'), on: { click: e => { e.stopPropagation(); openFile(dir + '/' + f.path); } } }, icon('file', 13))], dir));
      }
    }
  } catch (e) { list.innerHTML = ''; list.appendChild(h('div.msg-error', e.message)); }
}

function changeItem(path, status, add, del, makeDiff, actions, base) {
  const key = path;
  path = path.replace(/#\d+$/, '');
  const rel = base && path.startsWith(base) ? path.slice(base.length + 1) : shortPath(path, state.home);
  const collapsed = review.collapsed.has(key);
  const box = h('div.change' + (collapsed ? '.collapsed' : ''));
  const head = h('div.change-head', h('span.fstatus.' + status, { title: status }, String(status)[0].toUpperCase()), h('span.p', { title: path }, rel),
    add || del ? h('span.mono', { style: { fontSize: '11px' } }, h('span', { style: { color: 'var(--success)' } }, '+' + (add || 0)), ' ', h('span', { style: { color: 'var(--danger)' } }, '-' + (del || 0))) : null, actions);
  box.appendChild(head);
  let loaded = false;
  const load = async () => { if (loaded) return; loaded = true; try { const d = await makeDiff(); box.appendChild(d); } catch (e) { box.appendChild(h('div.msg-error', e.message)); } };
  head.addEventListener('click', () => { box.classList.toggle('collapsed'); if (box.classList.contains('collapsed')) review.collapsed.add(key); else { review.collapsed.delete(key); load(); } });
  if (!collapsed) load();
  return box;
}

// ---------------- files ----------------
export function openFile(path, line) {
  state.panel.open = true; state.panel.tab = 'files';
  files.selected = path.startsWith('/') ? path : cwd() + '/' + path;
  files.hl = line || null; files.editing = false;
  // expand parents
  const base = cwd();
  if (files.selected.startsWith(base)) { let p = files.selected; while ((p = p.slice(0, p.lastIndexOf('/'))) && p.length > base.length) files.expanded.add(p); }
  renderPanel(); emit('panel-changed');
}

function renderFiles() {
  const dir = cwd();
  if (files.cwd !== dir) { files.cwd = dir; files.expanded = new Set(); if (files.selected && !files.selected.startsWith(dir)) files.selected = null; }
  const split = h('div.files-split' + (files.selected ? '.viewing' : ''));
  const tree = h('div.tree');
  const viewer = h('div.viewer');
  bodyEl.append(h('div.subbar', icon('folder', 14), h('span.mono.ellipsis.grow', { title: dir }, shortPath(dir, state.home)),
    h('button.icon-btn.sm', { title: t('files.open') + ' (Ctrl+P)', on: { click: () => openFileFinder(dir, f => openFile(f)) } }, icon('search', 14)),
    h('button.icon-btn.sm' + (files.hidden ? '.active' : ''), { title: t('files.hidden'), on: { click: () => { files.hidden = !files.hidden; renderBody(); } } }, icon('eye', 14)),
    h('button.icon-btn.sm', { title: t('common.refresh'), on: { click: () => renderBody() } }, icon('refresh', 14))), split);
  split.append(tree, viewer);
  drawTree(tree, dir, 0);
  drawViewer(viewer, split);
}

async function drawTree(container, dir, depth) {
  let r;
  try { r = await GET('/api/fs/list?' + q({ path: dir, hidden: files.hidden ? 1 : 0 })); } catch (e) { container.appendChild(h('div.muted.pad', e.message)); return; }
  for (const e of r.entries) {
    const node = h('div.tree-node' + (files.selected === e.path ? '.sel' : '') + (e.ignored ? '.ignored' : ''), { style: { paddingInlineStart: (6 + depth * 14) + 'px' }, title: e.path },
      e.dir ? icon(files.expanded.has(e.path) ? 'chevronDown' : 'chevronRight', 12) : h('span', { style: { width: '12px', display: 'inline-block' } }),
      icon(e.dir ? (files.expanded.has(e.path) ? 'folderOpen' : 'folder') : 'file', 14), h('span.ellipsis', e.name));
    const kids = h('div');
    node.addEventListener('click', () => {
      if (e.dir) {
        if (files.expanded.has(e.path)) { files.expanded.delete(e.path); kids.innerHTML = ''; }
        else { files.expanded.add(e.path); drawTree(kids, e.path, depth + 1); }
        node.replaceChildren(icon(files.expanded.has(e.path) ? 'chevronDown' : 'chevronRight', 12), icon(files.expanded.has(e.path) ? 'folderOpen' : 'folder', 14), h('span.ellipsis', e.name));
      } else { files.selected = e.path; files.hl = null; files.editing = false; renderBody(); }
    });
    container.append(node, kids);
    if (e.dir && files.expanded.has(e.path)) drawTree(kids, e.path, depth + 1);
  }
}

async function drawViewer(viewer, split) {
  if (!files.selected) { viewer.appendChild(h('div.empty-state', icon('file', 28), t('files.select'))); return; }
  const path = files.selected;
  const base = cwd();
  const rel = path.startsWith(base + '/') ? path.slice(base.length + 1) : path;
  const head = h('div.viewer-head',
    h('button.icon-btn.sm.show-mobile', { on: { click: () => { files.selected = null; renderBody(); } } }, icon('chevronLeft', 14)),
    h('span.p', { title: path }, '\u200e' + shortPath(path, state.home)));
  const content = h('div.code-view', h('div.muted.pad', t('common.loading')));
  viewer.append(head, content);
  let r;
  try { r = await GET('/api/fs/read?' + q({ path })); } catch (e) { content.innerHTML = ''; content.appendChild(h('div.msg-error', e.message)); return; }
  head.append(h('span.faint', fmtSize(r.size)),
    h('button.icon-btn.sm', { title: t('files.addContext'), on: { click: () => { const v = currentView(); if (v) { v.insertMention(rel); if (innerWidth <= 900) { state.panel.open = false; renderPanel(); emit('panel-changed'); } } } } }, icon('at', 14)),
    h('button.icon-btn.sm', { title: t('common.copy') + ' path', on: { click: () => copyText(path).then(() => toast(t('common.copied'), 'success')) } }, icon('copy', 14)),
    h('a.icon-btn.sm', { title: 'Raw', href: apiUrl('/api/fs/raw?' + q({ path })), target: '_blank' }, icon('external', 14)));
  content.innerHTML = '';
  if (r.kind === 'image') { content.replaceWith(h('div.img-view', h('img', { src: apiUrl('/api/fs/raw?' + q({ path })) }))); return; }
  if (r.kind !== 'text') { content.appendChild(h('div.empty-state', icon('file', 28), r.kind === 'large' ? `File too large to preview (${fmtSize(r.size)})` : 'Binary file', h('a.btn.sm', { href: apiUrl('/api/fs/raw?' + q({ path })), target: '_blank' }, 'Open raw'))); return; }
  const editBtn = h('button.icon-btn.sm', { title: t('common.edit'), on: { click: () => { files.editing = !files.editing; renderBody(); } } }, icon(files.editing ? 'eye' : 'edit', 14));
  head.appendChild(editBtn);
  if (files.editing) {
    const ta = h('textarea', { spellcheck: false });
    ta.value = r.content;
    const save = async () => { try { await PUT('/api/fs/write', { path, content: ta.value }); toast('Saved', 'success'); files.editing = false; renderBody(); } catch (e) { toast(e.message, 'error'); } };
    ta.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); } if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); } });
    head.appendChild(h('button.btn.sm.primary', { on: { click: save } }, t('common.save')));
    content.appendChild(ta); setTimeout(() => ta.focus(), 30);
    return;
  }
  const lang = langOf(path);
  const lines = r.content.split('\n');
  if (lines.length > 6000) { content.appendChild(h('pre.out', r.content)); return; }
  const html = highlight(r.content, lang);
  // split highlighted html per line while keeping spans balanced
  const out = []; let open = [];
  for (const line of html.split('\n')) {
    const prefix = open.join('');
    const tags = line.match(/<span[^>]*>|<\/span>/g) || [];
    for (const tg of tags) { if (tg === '</span>') open.pop(); else open.push(tg); }
    out.push(prefix + line + '</span>'.repeat(open.length));
  }
  // build the whole table in one string → one parse + one layout instead of thousands
  const tip = escapeHtml(t('files.addContext'));
  const rows = new Array(out.length);
  for (let i = 0; i < out.length; i++) rows[i] = `<tr${files.hl === i + 1 ? ' class="hl"' : ''}><td class="ln" data-ln="${i + 1}" title="${tip}">${i + 1}</td><td class="c">${out[i] || ' '}</td></tr>`;
  const table = h('table', { html: '<tbody>' + rows.join('') + '</tbody>' });
  table.addEventListener('click', e => { const td = e.target.closest('td.ln'); if (!td) return; const v = currentView(); if (v) v.insertMention(`${rel}#L${td.dataset.ln}`); });
  content.appendChild(table);
  if (files.hl) setTimeout(() => table.querySelector('tr.hl')?.scrollIntoView({ block: 'center' }), 30);
}

// ---------------- terminal ----------------
function renderTerminal() {
  const tabs = h('div.term-tabs');
  const host = h('div.term-host');
  const keys = h('div.term-keys', [['Esc', '\x1b'], ['Tab', '\t'], ['Ctrl+C', '\x03'], ['Ctrl+D', '\x04'], ['Ctrl+Z', '\x1a'], ['Ctrl+L', '\x0c'], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C'], ['|', '|'], ['~', '~'], ['/', '/'], ['-', '-']].map(([l, s]) =>
    h('button', { on: { click: () => { const x = term.xterms.get(term.active); if (x && x.ws.readyState === 1) { x.ws.send(s); x.term.focus(); } } } }, l)));
  bodyEl.append(tabs, host, keys);
  term.tabsEl = tabs; term.host = host;
  renderTabsTerm();
  if (!state.terminals.length) newTerminal();
}

function renderTabsTerm() {
  if (!term.tabsEl || !term.tabsEl.isConnected) return;
  const tabs = term.tabsEl; tabs.innerHTML = '';
  if (!state.terminals.find(x => x.id === term.active)) term.active = state.terminals.length ? state.terminals[state.terminals.length - 1].id : null;
  for (const tm of state.terminals) {
    tabs.appendChild(h('div.term-tab' + (tm.id === term.active ? '.active' : ''), { on: { click: () => { term.active = tm.id; renderTabsTerm(); } }, title: tm.cwd },
      icon('terminal', 13), h('span', tm.title),
      h('button.icon-btn.sm', { on: { click: async e => { e.stopPropagation(); await DEL('/api/terminals/' + tm.id); } } }, icon('x', 12))));
  }
  tabs.appendChild(h('button.icon-btn.sm', { title: t('terminal.new'), on: { click: () => newTerminal() } }, icon('plus', 14)));
  // attach active xterm
  for (const [id, x] of term.xterms) if (!state.terminals.find(tm => tm.id === id)) { try { x.ws.close(); x.term.dispose(); } catch (_) {} term.xterms.delete(id); }
  term.host.innerHTML = '';
  if (!term.active) { term.host.appendChild(h('div.empty-state', icon('terminal', 28), t('terminal.none'), h('button.btn', { on: { click: () => newTerminal() } }, icon('plus', 14), t('terminal.new')))); return; }
  const x = ensureXterm(term.active);
  term.host.appendChild(x.el);
  setTimeout(() => { fitTerm(); x.term.focus(); }, 30);
}

export async function newTerminal() {
  try {
    const x = await POST('/api/terminals', { cwd: cwd(), rows: 24, cols: 80 });
    if (!state.terminals.find(tm => tm.id === x.id)) state.terminals.push(x);
    term.active = x.id;
    state.panel.open = true; state.panel.tab = 'terminal';
    renderPanel(); emit('panel-changed');
  } catch (e) { toast(e.message, 'error'); }
}

function ensureXterm(id) {
  let x = term.xterms.get(id);
  if (x) return x;
  const el = h('div', { style: { height: '100%' } });
  const css = getComputedStyle(document.documentElement);
  const v = n => css.getPropertyValue('--' + n).trim();
  const tm = new window.Terminal({
    fontFamily: v('code-font') || 'monospace', fontSize: state.isTouch ? 12 : 13, cursorBlink: true, allowProposedApi: true, scrollback: 5000,
    theme: { background: v('bg-deep'), foreground: v('text'), cursor: v('accent'), selectionBackground: 'rgba(124,140,255,.3)' },
  });
  const fit = new window.FitAddon.FitAddon();
  tm.loadAddon(fit);
  try { tm.loadAddon(new window.WebLinksAddon.WebLinksAddon()); } catch (_) {}
  tm.open(el);
  const ws = new WebSocket(wsUrl(`/api/terminals/${encodeURIComponent(id)}`));
  ws.onmessage = ev => tm.write(typeof ev.data === 'string' ? ev.data : new Uint8Array(ev.data));
  ws.onclose = () => tm.write('\r\n\x1b[90m[disconnected]\x1b[0m\r\n');
  tm.onData(d => { if (ws.readyState === 1) ws.send(d); });
  tm.onResize(({ rows, cols }) => { if (ws.readyState === 1) ws.send('\x00' + JSON.stringify({ type: 'resize', rows, cols })); });
  ws.onopen = () => { try { fit.fit(); } catch (_) {} ws.send('\x00' + JSON.stringify({ type: 'resize', rows: tm.rows, cols: tm.cols })); };
  x = { term: tm, fit, ws, el };
  term.xterms.set(id, x);
  return x;
}

function fitTerm() {
  const x = term.xterms.get(term.active);
  if (x && x.el.isConnected) { try { x.fit.fit(); } catch (_) {} }
}
