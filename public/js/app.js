// agy web — main entry: boot, live events, routing, sidebar, home screen, commands.
import { h, icon, $, GET, POST, PATCH, DEL, q, toast, relTime, basename, shortPath, hashColor, debounce, conn, apiUrl, isNativeApp } from './util.js';
import { t, getLang } from './i18n.js';
import { state, on, emit, setPref, applyPrefs, activeSession, allProjects, agentInfo, usableAgents, defaultAgentId } from './store.js';
import { register, installShortcuts, run as runCmd } from './keys.js';
import { openPalette, openSettings, openAgentsHub, openProjectDialog, openModelPicker, openFileFinder, openShortcuts, confirmDialog, promptDialog, menu, picker, openConnectDialog, agentBadge } from './dialogs.js';
import { haptic, keepAwake, notify, onBackButton } from './native.js';
import { connectWith } from './dialogs.js';
import { sessionView, currentView } from './session.js';
import { mountPanel, renderPanel, openFile, newTerminal } from './panels.js';

const R = window.AgyReducer;
applyPrefs();

// ---------------- layout ----------------
const app = h('div#app' + (state.prefs.sidebar ? '' : '.no-sidebar'));
const sidebar = h('aside#sidebar');
const main = h('main#main');
const panel = h('section#panel.hidden');
const scrim = h('div#scrim', { on: { click: () => app.classList.remove('sidebar-open') } });
const mobileNav = h('nav#mobile-nav');
app.append(sidebar, main, panel, scrim);
document.body.append(app, mobileNav);
mountPanel(panel);
const mobile = () => innerWidth <= 900;

// Hide mobile bottom nav while typing so the Android soft keyboard never collides with it
document.addEventListener('focusin', e => {
  if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT')) document.body.classList.add('kbd-open');
});
document.addEventListener('focusout', () => {
  setTimeout(() => {
    const a = document.activeElement;
    if (!a || (a.tagName !== 'TEXTAREA' && a.tagName !== 'INPUT')) document.body.classList.remove('kbd-open');
  }, 80);
});

function renderMobileNav() {
  mobileNav.innerHTML = '';
  const curHome = !state.activeId && !state.panel.open && !app.classList.contains('sidebar-open');
  const btn = (ic, label, active, fn) => h('button.mobile-nav-btn' + (active ? '.active' : ''), { on: { click: fn } }, icon(ic, 20), h('span', label));
  mobileNav.append(
    btn('home', t('nav.home'), curHome, () => { state.panel.open = false; renderPanel(); app.classList.remove('sidebar-open'); location.hash = '#/'; renderMobileNav(); }),
    btn('layers', t('nav.sessions'), app.classList.contains('sidebar-open'), () => { app.classList.toggle('sidebar-open'); renderMobileNav(); }),
    btn('sparkles', t('nav.agents'), false, () => openAgentsHub(aid => newSession(undefined, undefined, aid))),
    btn('folder', t('nav.files'), state.panel.open && state.panel.tab === 'files', () => togglePanel('files')),
    btn('terminal', t('nav.terminal'), state.panel.open && state.panel.tab === 'terminal', () => togglePanel('terminal')),
  );
}

// ---------------- data ----------------
async function refreshList(force) {
  try {
    state.sessions = await GET('/api/sessions' + (force ? '?force=1' : ''));
    state.sessionsLoaded = true;
  } catch (e) { if (!/unauthorized/.test(e.message)) console.warn(e); }
  renderSidebar(); emit('list-updated');
  if (!state.activeId) renderMain();
}
const refreshListSoon = debounce(() => refreshList(), 600);
on('refresh-list', () => refreshList());

async function loadSession(id) {
  try {
    const meta = state.sessions.find(s => s.id === id);
    const s = await GET(`/api/sessions/${id}` + (meta ? '?' + q({ cwd: meta.cwd, agent: meta.agent }) : ''));
    state.data.set(id, s);
    if (meta && meta.title && meta.title !== s.title) s.customTitle = meta.title;
    emit('session-updated', id, { sessionUpdate: 'x_replay_end' });
  } catch (e) {
    toast(e.message, 'error');
    if (state.activeId === id) { const v = currentView(); if (v) { v.inner.innerHTML = ''; v.inner.appendChild(h('div.empty-state', icon('alert', 28), t('session.notFound'), h('div.faint', e.message), h('button.btn', { on: { click: () => loadSession(id) } }, t('common.retry')))); } }
  }
}

// ---------------- live events (SSE) ----------------
let es, lastEventAt = 0, sseWatchdog = 0, hiddenAt = 0;
function connect() {
  if (es) try { es.close(); } catch (_) {}
  lastEventAt = Date.now();
  es = new EventSource(apiUrl('/api/events'));
  const touch = () => { lastEventAt = Date.now(); };
  es.addEventListener('ping', touch);
  es.addEventListener('agents', e => { touch(); state.agents = JSON.parse(e.data); renderStatus(); emit('agents'); });
  es.addEventListener('hello', e => { touch(); const d = JSON.parse(e.data); state.connected = true; state.acp = d.acp; renderStatus(); if (state.wasDisconnected) { state.wasDisconnected = false; resync(); } });
  es.addEventListener('update', e => {
    touch();
    const { id, update } = JSON.parse(e.data);
    const s = state.data.get(id);
    if (s) { R.apply(s, update); emit('session-updated', id, update); }
    const k = update.sessionUpdate;
    if (k === 'x_turn_start' || k === 'x_turn_end' || k === 'session_info_update' || k === 'x_permission_add' || k === 'x_permission_remove') {
      const m = state.sessions.find(x => x.id === id);
      if (m) {
        if (k === 'x_turn_start') { m.running = true; m.updatedAt = new Date().toISOString(); }
        if (k === 'x_turn_end') m.running = false;
        if (k === 'session_info_update' && update.title && (!m.title || m.title === 'Untitled session' || m.title === m.agentTitle)) { m.title = update.title; m.agentTitle = update.title; }
        if (k === 'x_permission_add') m.permissions = (m.permissions || 0) + 1;
        if (k === 'x_permission_remove') m.permissions = Math.max(0, (m.permissions || 1) - 1);
        renderSidebarSoon();
      } else refreshListSoon();
      if (k === 'x_turn_start' || k === 'x_turn_end') syncWakeLock();
    }
  });
  es.addEventListener('list', () => { touch(); refreshListSoon(); });
  es.addEventListener('projects', e => { touch(); state.projects = JSON.parse(e.data); renderSidebar(); if (!state.activeId) renderMain(); });
  es.addEventListener('acp', e => { touch(); const d = JSON.parse(e.data); state.acp = d.status; renderStatus(); if (d.status === 'ready') { refreshListSoon(); if (state.activeId && !(state.data.get(state.activeId) || {}).loaded) loadSession(state.activeId); } });
  es.addEventListener('attention', e => { touch(); attention(JSON.parse(e.data)); });
  es.addEventListener('terminals', e => { touch(); state.terminals = JSON.parse(e.data); emit('terminals'); });
  es.onerror = () => { state.connected = false; state.wasDisconnected = true; renderStatus(); };
  if (!sseWatchdog) sseWatchdog = setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastEventAt > 40000) {
      state.wasDisconnected = true;
      connect();
    }
  }, 15000);
}
async function resync() {
  await refreshList(true);
  if (state.activeId) await loadSession(state.activeId);
}
const resumeSync = debounce(() => {
  if (!state.boot) return;
  if (!es || es.readyState === 2 || !state.connected || Date.now() - lastEventAt > 15000) {
    state.wasDisconnected = true;
    connect();
  } else resync();
}, 300);
window.__agyResume = resumeSync;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 2000) resumeSync();
});
window.addEventListener('online', resumeSync);

// ---------------- notifications ----------------
let audioCtx;
function beep(kind) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === 'error' ? [330, 220] : kind === 'permission' ? [660, 880, 660] : [523, 784];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(audioCtx.destination);
      const t0 = audioCtx.currentTime + i * 0.12;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.15, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
      o.start(t0); o.stop(t0 + 0.2);
    });
  } catch (_) {}
}
on('test-sound', () => beep('done'));

// Keep the phone screen on while any agent turn is running (native.js: Capacitor or Wake Lock API).
function syncWakeLock() {
  keepAwake(!!(state.prefs.wakeLock && document.visibilityState === 'visible' && state.sessions.some(s => s.running)));
}
document.addEventListener('visibilitychange', syncWakeLock);
on('prefs', k => { if (k === 'wakeLock') syncWakeLock(); });
on('list-updated', syncWakeLock);

function vibrate(kind) { if ((state.isTouch || isNativeApp) && state.prefs.vibrate) haptic(kind); }
function attention({ id, kind, text }) {
  const key = kind === 'permission' ? 'perm' : kind === 'error' ? 'error' : 'done';
  const p = state.prefs;
  const visibleHere = document.visibilityState === 'visible' && state.activeId === id;
  if (p.sound[key] && !(visibleHere && key === 'done')) beep(kind);
  if (!(visibleHere && key === 'done')) vibrate(kind);
  if (p.desktop && p.notify[key] && document.visibilityState !== 'visible') {
    const meta = state.sessions.find(s => s.id === id);
    const who = meta ? agentInfo(meta.agent).name : 'agy';
    notify(kind === 'permission' ? `${who}: ${t('perm.title')}` : kind === 'error' ? `${who} error` : who, (meta ? meta.title + ' — ' : '') + text, () => openSession(id), id + ':' + kind);
  }
  if (!visibleHere && kind !== 'done') toast(`${kind === 'permission' ? t('perm.title') : 'Error'}: ${text}`, kind === 'error' ? 'error' : 'info');
  const total = state.sessions.reduce((a, s) => a + (s.permissions || 0), 0);
  document.title = total ? `(${total}) agy` : 'agy';
}

// ---------------- routing ----------------
function parseHash() {
  const hs = location.hash.replace(/^#\/?/, '');
  if (hs.startsWith('s/')) return { session: decodeURIComponent(hs.slice(2)) };
  if (hs.startsWith('p/')) return { project: decodeURIComponent(hs.slice(2)) };
  return {};
}
function route() {
  const r = parseHash();
  if (r.session) {
    if (state.activeId !== r.session) {
      state.activeId = r.session;
      const meta = state.sessions.find(s => s.id === r.session);
      if (meta) state.activeProject = meta.cwd;
      renderMain();
      if (!state.data.get(r.session) || !state.data.get(r.session).loaded) loadSession(r.session);
    }
  } else {
    state.activeId = null;
    if (r.project) state.activeProject = r.project;
    renderMain();
  }
  app.classList.toggle('in-session', !!state.activeId);
  document.body.classList.toggle('in-session', !!state.activeId);
  renderSidebar();
  if (mobile()) app.classList.remove('sidebar-open');
  renderMobileNav();
}
addEventListener('hashchange', route);
export function openSession(id) { location.hash = '#/s/' + encodeURIComponent(id); }
on('open-session', id => openSession(id));

// ---------------- actions ----------------
async function newSession(cwd, prompt, agent) {
  cwd = cwd || state.activeProject || (activeSession() && activeSession().cwd);
  if (!cwd) { openProjectDialog(p => newSession(p.path, prompt, agent)); return; }
  agent = agent || defaultAgentId();
  toast(`${agentInfo(agent).name}: ${t('common.loading')}`);
  try {
    const body = { cwd, agent };
    const d = (state.prefs.agentDefaults || {})[agent] || {};
    if (d.model) body.model = d.model;
    if (d.mode) body.mode = d.mode;
    if (prompt) body.prompt = prompt;
    const s = await POST('/api/sessions', body);
    s.agent = s.agent || agent;
    state.data.set(s.id, s);
    state.sessions.unshift({ id: s.id, agent, cwd: s.cwd, title: t('session.untitled'), updatedAt: new Date().toISOString(), running: !!prompt });
    state.activeProject = s.cwd;
    setPref('lastProject', s.cwd);
    openSession(s.id);
  } catch (e) { toast(e.message, 'error'); }
}
// pick an agent, then create a session with it
function newSessionWith(cwd) {
  const list = usableAgents();
  if (!list.length) { toast(t('agents.none'), 'error'); openSettings('agents'); return; }
  picker({
    placeholder: t('agents.choose'),
    items: list.map(a => ({ label: a.name, hint: a.vendor + (a.status === 'ready' ? '' : ' · ' + a.status), id: a.id, a })),
    render: it => h('div.pal-item', agentBadge(it.a), h('span.lbl', it.label), h('span.hint', it.hint)),
    onPick: it => newSession(cwd, undefined, it.id),
  });
}
on('new-session-with', cwd => newSessionWith(cwd));

on('delete-session', async id => {
  if (!(await confirmDialog(t('session.deleteConfirm'), { danger: true, okText: t('session.delete') }))) return;
  try {
    await DEL('/api/sessions/' + id);
    state.sessions = state.sessions.filter(s => s.id !== id); state.data.delete(id);
    if (state.activeId === id) location.hash = state.activeProject ? '#/p/' + encodeURIComponent(state.activeProject) : '#/';
    renderSidebar();
  } catch (e) { toast(e.message, 'error'); }
});
on('toggle-sidebar', () => toggleSidebar());
function toggleSidebar() {
  if (mobile()) app.classList.toggle('sidebar-open');
  else { const v = !state.prefs.sidebar; setPref('sidebar', v); app.classList.toggle('no-sidebar', !v); }
}
on('panel', (tab, force) => togglePanel(tab, force));
function togglePanel(tab, force) {
  const p = state.panel;
  if (p.open && p.tab === tab && !force) p.open = false;
  else { p.open = true; p.tab = tab; }
  if (tab === 'terminal' && force && p.open && state.terminals.length) newTerminal();
  renderPanel(); emit('panel-changed');
}
on('panel-changed', () => { document.body.classList.toggle('panel-open', !!state.panel.open); const v = currentView(); if (v) v.renderHeader(); renderMobileNav(); });
on('open-file', p => openFile(p));

function sessionMenu(anchor, s) {
  menu(anchor, [
    { icon: 'edit', label: t('session.rename'), run: async () => { const v = await promptDialog(t('session.rename'), s.title); if (v !== null) { await PATCH('/api/sessions/' + s.id, { title: v.trim() || null }); refreshList(); } } },
    { icon: 'pin', label: s.pinned ? t('session.unpin') : t('session.pin'), run: async () => { await PATCH('/api/sessions/' + s.id, { pinned: !s.pinned }); refreshList(); } },
    { icon: 'archive', label: s.archived ? t('session.unarchive') : t('session.archive'), run: async () => { await PATCH('/api/sessions/' + s.id, { archived: !s.archived }); refreshList(); } },
    '-',
    { icon: 'trash', label: t('session.delete'), danger: true, run: () => emit('delete-session', s.id) },
  ]);
}
function projectMenu(anchor, p) {
  menu(anchor, [
    { icon: 'plus', label: t('session.new'), run: () => newSession(p.path) },
    { icon: 'sparkles', label: t('agents.newWith'), run: () => newSessionWith(p.path) },
    { icon: 'terminal', label: t('terminal.new'), run: () => { state.activeProject = p.path; newTerminal(); } },
    { icon: 'edit', label: t('session.rename'), run: async () => { const v = await promptDialog(t('session.rename'), p.name); if (v) { if (!p.saved) await POST('/api/projects', { path: p.path }); await PATCH('/api/projects', { path: p.path, patch: { name: v } }); } } },
    p.saved ? { icon: 'x', label: t('project.remove'), run: () => DEL('/api/projects?' + q({ path: p.path })) } : { icon: 'pin', label: t('project.add'), run: () => POST('/api/projects', { path: p.path }) },
  ]);
}

// ---------------- sidebar ----------------
const sbList = h('div.sb-list');
const statusEl = h('div.status-chip.grow');
const searchInput = h('input.input', { placeholder: t('session.search'), on: { input: debounce(() => { state.search = searchInput.value.trim().toLowerCase(); renderSidebar(); }, 120) } });
function buildSidebar() {
  sidebar.innerHTML = '';
  searchInput.placeholder = t('session.search');
  const navBtn = (ic, label, active, fn) => h('button.sb-nav-item' + (active ? '.active' : ''), { on: { click: () => { if (mobile()) app.classList.remove('sidebar-open'); fn(); } } }, icon(ic, 16), h('span.ellipsis', label));
  const brand = h('a.logo', { href: '#/', style: { color: 'inherit', textDecoration: 'none' } },
    h('div.logo-mark', h('img', { src: 'icons/icon-192.png', alt: 'AGY·WEB' })),
    h('span.brand-wordmark', 'AGY', h('span.brand-dot'), 'WEB'),
    h('span.ver-pill', 'v2.1'));
  sidebar.append(
    h('div.sb-head', brand, h('span.grow'),
      h('button.icon-btn', { title: t('project.open'), on: { click: () => openProjectDialog(p => { location.hash = '#/p/' + encodeURIComponent(p.path); }) } }, icon('folderOpen', 17)),
      h('button.icon-btn.show-mobile', { on: { click: () => { app.classList.remove('sidebar-open'); renderMobileNav(); } } }, icon('x', 17))),
    h('div.sb-nav',
      navBtn('home', t('nav.workspace'), !state.activeId, () => { location.hash = '#/'; }),
      navBtn('sparkles', t('settings.agents'), false, () => openAgentsHub(aid => newSession(undefined, undefined, aid))),
      navBtn('plug', t('settings.extensions'), false, () => openSettings('extensions')),
      navBtn('terminal', t('panel.terminal'), state.panel.open && state.panel.tab === 'terminal', () => togglePanel('terminal')),
      navBtn('folder', t('panel.files'), state.panel.open && state.panel.tab === 'files', () => togglePanel('files')),
      navBtn('settings', t('settings.title'), false, () => openSettings())),
    h('div.sb-sep'),
    h('button.btn.primary.sb-new', { on: { click: () => newSession() } }, icon('plus', 15), t('session.new'), h('kbd', { style: { marginInlineStart: 'auto', opacity: 0.85 } }, 'Alt+N')),
    h('div.sb-search', icon('search', 14), searchInput),
    agentFilterEl,
    sbList,
    h('div.sb-foot', statusEl,
      h('button.icon-btn', { title: t('palette.title'), on: { click: () => openPalette() } }, icon('search', 16)),
      h('button.icon-btn', { title: 'Toggle light / dark', on: { click: () => setPref('scheme', document.documentElement.dataset.scheme === 'dark' ? 'light' : 'dark') } }, icon(document.documentElement.dataset.scheme === 'dark' ? 'sun' : 'moon', 16)),
      h('button.icon-btn', { title: t('settings.title'), on: { click: () => openSettings() } }, icon('settings', 16))));
  renderStatus();
  renderMobileNav();
}

function renderStatus() {
  statusEl.innerHTML = '';
  const en = usableAgents();
  const ready = en.filter(a => a.status === 'ready');
  const label = en.length ? `${ready.length}/${en.length} ${t('agents.ready')}` : t('status.ready');
  const st = !state.connected ? ['err', t('status.disconnected')] : ready.length ? [ready.length === en.length ? 'ok' : 'warn', label] : state.acp === 'starting' || en.some(a => a.status === 'starting') ? ['warn', t('status.starting')] : ['err', en.length ? label : t('agents.none')];
  statusEl.append(h('span.dot.' + st[0]), h('span.ellipsis', st[1]));
  statusEl.title = en.map(a => `${a.name}: ${a.status}`).join('\n');
  statusEl.onclick = () => openSettings('agents');
  renderAgentFilter();
}

// Many live events can arrive per frame; rebuild the sidebar at most once per frame.
let sbRaf = 0;
function renderSidebarSoon() { if (!sbRaf) sbRaf = requestAnimationFrame(() => { sbRaf = 0; renderSidebar(); }); }

function renderSidebar() {
  const qq = state.search;
  sbList.innerHTML = '';
  const showArch = state.prefs.showArchived;
  const projects = allProjects();
  const byCwd = {};
  for (const s of state.sessions) {
    if (s.archived && !showArch) continue;
    if (state.prefs.agentFilter && (s.agent || 'agy') !== state.prefs.agentFilter) continue;
    if (qq && !(s.title || '').toLowerCase().includes(qq) && !(s.cwd || '').toLowerCase().includes(qq) && !agentInfo(s.agent).name.toLowerCase().includes(qq)) continue;
    (byCwd[s.cwd] = byCwd[s.cwd] || []).push(s);
  }
  if (!state.sessionsLoaded) sbList.appendChild(h('div.muted.pad', t('common.loading')));
  for (const p of projects) {
    const list = (byCwd[p.path] || []).sort((a, b) => (b.pinned - a.pinned) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
    if (qq && !list.length && !p.name.toLowerCase().includes(qq)) continue;
    const collapsed = state.prefs.collapsed[p.path] ?? (!p.saved && p.path !== state.activeProject && !list.some(s => s.id === state.activeId));
    const box = h('div.proj' + (collapsed && !qq ? '.collapsed' : ''));
    const head = h('div.proj-head', { title: p.path, on: { click: () => { const c = !box.classList.contains('collapsed'); box.classList.toggle('collapsed', c); setPref('collapsed', Object.assign({}, state.prefs.collapsed, { [p.path]: c })); } } },
      icon('chevronDown', 13, 'chev'), h('div.avatar', { style: { background: hashColor(p.path) } }, (p.name || '?')[0]), h('span.proj-name.ellipsis.grow', p.name),
      list.some(s => s.running) ? h('span.dot.run') : null,
      h('div.proj-actions',
        h('button.icon-btn.sm', { title: t('session.new'), on: { click: e => { e.stopPropagation(); newSession(p.path); } } }, icon('plus', 14)),
        h('button.icon-btn.sm', { on: { click: e => { e.stopPropagation(); projectMenu(e.currentTarget, p); } } }, icon('more', 14))));
    const sessBox = h('div.proj-sessions');
    const limit = state.prefs['expand:' + p.path] ? 1000 : 8;
    list.slice(0, limit).forEach(s => sessBox.appendChild(sessionRow(s)));
    if (list.length > limit) sessBox.appendChild(h('div.sb-more', { on: { click: () => { setPref('expand:' + p.path, true); renderSidebar(); } } }, `+${list.length - limit} more`));
    if (!list.length) sessBox.appendChild(h('div.sb-more', { on: { click: () => newSession(p.path) } }, '+ ' + t('session.new')));
    box.append(head, sessBox);
    sbList.appendChild(box);
  }
  if (state.sessionsLoaded && !projects.length) sbList.appendChild(h('div.empty-state', t('project.none'), h('button.btn', { on: { click: () => openProjectDialog(p => newSession(p.path)) } }, icon('folderOpen', 15), t('project.open'))));
  sbList.appendChild(h('div.sb-more', { style: { paddingInlineStart: '8px', marginTop: '8px' }, on: { click: () => { setPref('showArchived', !showArch); renderSidebar(); } } }, icon('archive', 12), ' ', showArch ? t('session.hideArchived') : t('session.showArchived')));
}

const multiAgent = () => usableAgents().length > 1 || state.sessions.some(s => s.agent && s.agent !== 'agy');
// filter chips: All / per agent (only when more than one agent is in use)
const agentFilterEl = h('div.agent-filter');
function renderAgentFilter() {
  agentFilterEl.innerHTML = '';
  const used = [...new Set(state.sessions.map(s => s.agent || 'agy'))];
  const list = state.agents.filter(a => used.includes(a.id) || (a.enabled && a.installed));
  if (list.length < 2) { agentFilterEl.classList.add('hidden'); return; }
  agentFilterEl.classList.remove('hidden');
  const cur = state.prefs.agentFilter;
  const chip = (id, label, a) => h('button.chip-btn' + (cur === id ? '.on' : ''), { on: { click: () => { setPref('agentFilter', cur === id ? '' : id); renderAgentFilter(); renderSidebar(); } } }, a ? agentBadge(a, true) : null, label);
  agentFilterEl.append(chip('', t('agents.all')), ...list.map(a => chip(a.id, a.name, a)));
}

function sessionRow(s) {
  const row = h('div.sess' + (s.id === state.activeId ? '.active' : ''), { title: s.title, on: { click: () => openSession(s.id), contextmenu: e => { e.preventDefault(); sessionMenu({ x: e.clientX, y: e.clientY }, s); } } },
    s.running ? h('span.dot.run') : s.permissions ? h('span.badge.warn', '!') : s.pinned ? icon('pin', 12, 'pinmark') : null,
    multiAgent() ? agentBadge(agentInfo(s.agent), true) : null,
    h('span.title.ellipsis', s.archived ? '🗄 ' + s.title : s.title),
    h('span.time', relTime(s.updatedAt, getLang())),
    h('div.acts', h('button.icon-btn.sm', { on: { click: e => { e.stopPropagation(); sessionMenu(e.currentTarget, s); } } }, icon('more', 14))));
  return row;
}

// ---------------- main / home ----------------
function renderMain() {
  if (state.activeId) {
    const v = currentView();
    if (!v || v.id !== state.activeId) { main.innerHTML = ''; const nv = sessionView(state.activeId); main.appendChild(nv.el); }
    return;
  }
  const v = currentView(); if (v) v.destroy();
  main.innerHTML = '';
  main.appendChild(renderHome());
}

function renderHome() {
  const projects = allProjects();
  const proj = state.activeProject && projects.find(p => p.path === state.activeProject) || (state.prefs.lastProject && projects.find(p => p.path === state.prefs.lastProject)) || projects[0];
  const anyRunning = state.sessions.some(s => s.running);
  const hdr = h('div.hdr',
    h('button.icon-btn', { title: 'Sidebar', on: { click: () => toggleSidebar() } }, icon(mobile() ? 'menu' : 'sidebar', 18)),
    h('div.hdr-title.hide-mobile', h('span', { style: { fontWeight: 600 } }, proj ? proj.name : 'AGY·WEB')),
    h('div.show-mobile.grow', { style: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px' } },
      h('img.hdr-brand-ico', { src: 'icons/icon-192.png', alt: '' }),
      h('span.brand-wordmark', 'AGY', h('span.brand-dot'), 'WEB')),
    h('span.grow.hide-mobile'),
    h('button.icon-btn.hide-mobile', { title: t('panel.files'), on: { click: () => togglePanel('files') } }, icon('folder', 17)),
    h('button.icon-btn.hide-mobile', { title: t('panel.terminal'), on: { click: () => togglePanel('terminal') } }, icon('terminal', 17)),
    h('button.icon-btn', { title: t('settings.title'), on: { click: () => openSettings() } }, icon('settings', 17)));

  // quick-start composer
  const ta = h('textarea', { rows: 2, placeholder: t('prompt.placeholder'), dir: 'auto' });
  let target = proj ? proj.path : null;
  const projPill = h('button.pill', { on: { click: e => menu(e.currentTarget, projects.slice(0, 15).map(p => ({ icon: 'folder', label: p.name, hint: shortPath(p.path, state.home), run: () => { target = p.path; state.activeProject = p.path; projPill.lastChild.textContent = p.name; } })).concat(['-', { icon: 'folderOpen', label: t('project.open') + '…', run: () => openProjectDialog(p => { target = p.path; state.activeProject = p.path; renderMain(); }) }])) } }, icon('folder', 13), h('span', proj ? proj.name : t('home.pickProject')));

  // agent pill & hero status badge: which coding agent runs the new session
  let agentId = defaultAgentId();
  const agentPill = h('button.pill', { title: t('agents.choose') });
  const heroBadge = h('button.agent-status-pill', { title: t('agents.choose') });
  const openAgentMenu = e => {
    const list = usableAgents();
    menu(e.currentTarget, list.map(a => ({ icon: a.id === agentId ? 'check' : 'sparkles', label: a.name, hint: a.status === 'ready' ? a.vendor : a.status, run: () => { agentId = a.id; setPref('defaultAgent', a.id); drawAgentPills(); } }))
      .concat(['-', { icon: 'settings', label: t('agents.manage'), run: () => openSettings('agents') }]));
  };
  const drawAgentPills = () => {
    const a = agentInfo(agentId);
    agentPill.replaceChildren(agentBadge(a, true), h('span', a.name));
    heroBadge.replaceChildren(h('span.dot.' + (anyRunning ? 'run' : a.status === 'ready' ? 'ok' : a.status === 'starting' ? 'warn' : 'err')), h('span', `${t('agents.agent')}: ${a.name}`));
  };
  agentPill.addEventListener('click', openAgentMenu);
  heroBadge.addEventListener('click', openAgentMenu);
  drawAgentPills();

  const go = () => { const v = ta.value.trim(); const pr = v ? [{ type: 'text', text: v }] : undefined; if (!target) return openProjectDialog(p => newSession(p.path, pr, agentId)); newSession(target, pr, agentId); };
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && ((state.prefs.enterSend && !e.shiftKey) || e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
  const composer = h('div.composer', ta, h('div.composer-bar', h('div.pills', agentPill, projPill), h('span.spacer'), h('button.send-btn', { title: t('home.start'), on: { click: go } }, icon('send', 16))));

  const quickActions = h('div.quick-actions',
    h('button.quick-action-btn', { on: { click: () => newSession(target, undefined, agentId) } }, icon('plus', 16), h('span.ellipsis', t('session.new'))),
    h('button.quick-action-btn', { on: { click: () => openProjectDialog(p => { location.hash = '#/p/' + encodeURIComponent(p.path); }) } }, icon('folderOpen', 16), h('span.ellipsis', t('project.open'))),
    h('button.quick-action-btn', { on: { click: () => togglePanel('terminal') } }, icon('terminal', 16), h('span.ellipsis', t('panel.terminal'))),
    h('button.quick-action-btn', { on: { click: () => openAgentsHub(aid => newSession(target, undefined, aid)) } }, icon('sparkles', 16), h('span.ellipsis', t('settings.agents'))));

  const recentSessions = state.sessions.filter(s => !s.archived && (!proj || s.cwd === proj.path)).slice(0, 8);
  const home = h('div.home', h('div.home-inner',
    h('div.hero',
      h('div.agy-orb-stage', h('div.agy-orb-dots'), h('div.agy-orb.lg' + (anyRunning ? '.working' : ''))),
      heroBadge,
      h('h1', t('home.greeting')),
      h('p', t('app.tagline'))),
    composer,
    quickActions,
    projects.length ? h('div', h('div.section-title', t('project.recent'), h('span.grow'), h('button.btn.sm.ghost', { on: { click: () => openProjectDialog(p => { location.hash = '#/p/' + encodeURIComponent(p.path); }) } }, icon('plus', 13), t('project.add'))),
      h('div.cards', projects.slice(0, 9).map(p => h('div.card', { style: p.path === (proj && proj.path) ? { borderColor: 'var(--accent)' } : null, on: { click: () => { location.hash = '#/p/' + encodeURIComponent(p.path); } } },
        h('div.avatar', { style: { background: hashColor(p.path) } }, (p.name || '?')[0]), h('div.grow', { style: { minWidth: 0 } }, h('div.ellipsis', { style: { fontWeight: 600 } }, p.name), h('div.faint.ellipsis.mono', { style: { fontSize: '11px' } }, shortPath(p.path, state.home)))))))
      : h('div.empty-state', h('button.btn.primary', { on: { click: () => openProjectDialog(p => newSession(p.path)) } }, icon('folderOpen', 15), t('project.open'))),
    recentSessions.length ? h('div', h('div.section-title', t('session.recent') + (proj ? ' · ' + proj.name : '')), h('div.list-rows', recentSessions.map(s => h('div.list-row', { on: { click: () => openSession(s.id) } },
      s.running ? h('span.dot.run') : agentBadge(agentInfo(s.agent), true), h('span.grow.ellipsis', s.title), h('span.faint', { style: { fontSize: '12px' } }, relTime(s.updatedAt, getLang())))))) : null,
  ));
  return h('div.grow', { style: { display: 'flex', flexDirection: 'column', minHeight: 0 } }, hdr, home);
}

on('agents', () => { if (!state.activeId) renderMain(); renderSidebarSoon(); });
on('rerender', () => { buildSidebar(); renderSidebar(); if (!state.activeId) renderMain(); renderPanel(); });

// ---------------- commands ----------------
const G = { s: 'Session', v: 'View', m: 'Model and agent', n: 'Navigation', p: 'Project', a: 'App' };
const hasSession = () => !!state.activeId;
register({ id: 'palette', title: () => t('palette.title'), group: G.a, keys: 'mod+k', icon: 'search', run: openPalette });
register({ id: 'palette2', title: () => t('palette.title') + ' ', group: G.a, keys: 'mod+shift+p', icon: 'search', run: openPalette, hidden: true });
register({ id: 'session.new', title: () => t('session.new'), group: G.s, keys: 'alt+n', icon: 'plus', run: () => newSession() });
register({ id: 'session.newWith', title: () => t('agents.newWith'), group: G.s, keys: 'alt+shift+n', icon: 'sparkles', run: () => newSessionWith() });
register({ id: 'agents.manage', title: () => t('agents.manage'), group: G.a, keys: '', icon: 'sparkles', run: () => openSettings('agents') });
register({ id: 'project.open', title: () => t('project.open'), group: G.p, keys: 'mod+o', icon: 'folderOpen', run: () => openProjectDialog(p => { location.hash = '#/p/' + encodeURIComponent(p.path); }) });
register({ id: 'file.open', title: () => t('files.open'), group: G.p, keys: 'mod+p', icon: 'file', run: () => openFileFinder((activeSession() && activeSession().cwd) || state.activeProject || state.home, f => openFile(f)) });
register({ id: 'settings.open', title: () => t('settings.title'), group: G.a, keys: 'mod+,', icon: 'settings', run: () => openSettings() });
register({ id: 'help.shortcuts', title: () => t('shortcuts.title'), group: G.a, keys: 'mod+/', icon: 'keyboard', run: openShortcuts });
register({ id: 'view.sidebar', title: 'Toggle sidebar', group: G.v, keys: 'mod+b', icon: 'sidebar', run: toggleSidebar });
register({ id: 'view.review', title: 'Toggle review', group: G.v, keys: 'alt+r', icon: 'diff', run: () => togglePanel('review') });
register({ id: 'view.files', title: 'Toggle file tree', group: G.v, keys: 'alt+f', icon: 'folder', run: () => togglePanel('files') });
register({ id: 'view.terminal', title: 'Toggle terminal', group: G.v, keys: 'mod+`', icon: 'terminal', run: () => togglePanel('terminal') });
register({ id: 'terminal.new', title: () => t('terminal.new'), group: G.v, keys: 'mod+shift+`', icon: 'terminal', run: () => newTerminal() });
register({ id: 'theme.toggle', title: 'Toggle light / dark', group: G.v, keys: 'alt+shift+l', icon: 'moon', run: () => setPref('scheme', document.documentElement.dataset.scheme === 'dark' ? 'light' : 'dark') });
register({ id: 'model.choose', title: () => t('model.choose'), group: G.m, keys: 'alt+m', icon: 'cpu', when: hasSession, run: () => { const v = currentView(); if (v && v.s) openModelPicker(v.s, id => v.setModel(id)); } });
register({ id: 'mode.cycle', title: () => t('mode.cycle'), group: G.m, keys: 'mod+.', icon: 'zap', when: hasSession, run: () => currentView()?.cycleMode() });
register({ id: 'effort.cycle', title: () => t('effort.cycle'), group: G.m, keys: 'alt+e', icon: 'brain', when: hasSession, run: () => currentView()?.cycleEffort() });
register({ id: 'auto.toggle', title: () => t('prompt.autoAccept'), group: G.m, keys: 'mod+shift+a', icon: 'shield', when: hasSession, run: () => currentView()?.toggleAuto() });
register({ id: 'session.stop', title: () => t('prompt.stop'), group: G.s, keys: '', icon: 'stop', when: () => !!(activeSession() && activeSession().running), run: () => currentView()?.cancel() });
register({ id: 'session.compact', title: () => t('session.compact'), group: G.s, keys: '', icon: 'layers', when: hasSession, run: () => currentView()?.send('/compact') });
register({ id: 'session.rename', title: () => t('session.rename'), group: G.s, keys: 'mod+shift+r', icon: 'edit', when: hasSession, run: () => currentView()?.rename() });
register({ id: 'session.export', title: () => t('session.exportMd'), group: G.s, keys: 'mod+shift+e', icon: 'download', when: hasSession, run: () => { const v = currentView(); v && v.moreMenu(document.querySelector('.hdr .icon-btn:last-child')); } });
register({ id: 'session.delete', title: () => t('session.delete'), group: G.s, keys: '', icon: 'trash', when: hasSession, run: () => emit('delete-session', state.activeId) });
register({ id: 'session.copyId', title: () => t('session.copyId'), group: G.s, keys: '', icon: 'hash', when: hasSession, run: () => navigator.clipboard?.writeText(state.activeId).then(() => toast(t('common.copied'), 'success')) });
register({ id: 'msg.prev', title: () => t('msg.prev'), group: G.n, keys: 'alt+arrowup', icon: 'arrowUp', when: hasSession, run: () => currentView()?.jumpMessage(-1) });
register({ id: 'msg.next', title: () => t('msg.next'), group: G.n, keys: 'alt+arrowdown', icon: 'arrowDown', when: hasSession, run: () => currentView()?.jumpMessage(1) });
register({ id: 'session.prev', title: 'Previous session', group: G.n, keys: 'alt+arrowleft', icon: 'chevronLeft', run: () => cycleSession(-1) });
register({ id: 'session.next', title: 'Next session', group: G.n, keys: 'alt+arrowright', icon: 'chevronRight', run: () => cycleSession(1) });
register({ id: 'focus.input', title: 'Focus input', group: G.n, keys: 'mod+l', icon: 'edit', when: hasSession, run: () => currentView()?.ta.focus() });
register({ id: 'home', title: 'Go home', group: G.n, keys: 'alt+h', icon: 'home', run: () => { location.hash = '#/'; } });
register({ id: 'acp.restart', title: 'Restart all agents', group: G.a, keys: '', icon: 'refresh', run: async () => { await POST('/api/acp/restart'); toast('Restarting agy…'); } });
register({ id: 'list.refresh', title: 'Refresh sessions', group: G.a, keys: '', icon: 'refresh', run: () => refreshList(true) });
register({ id: 'session.switch', title: 'Switch session…', group: G.n, keys: 'mod+j', icon: 'message', run: () => picker({ placeholder: t('session.search'), items: state.sessions.map(s => ({ label: s.title, hint: basename(s.cwd), icon: s.running ? 'refresh' : 'message', id: s.id })), onPick: it => openSession(it.id) }) });
function cycleSession(d) {
  const list = state.sessions.filter(s => !s.archived);
  const i = list.findIndex(s => s.id === state.activeId);
  const n = list[(i + d + list.length) % list.length]; if (n) openSession(n.id);
}
installShortcuts();

// ---------------- boot ----------------
(async function boot() {
  buildSidebar();
  // mobile app: the UI is bundled locally, so it must first know which server to talk to
  window.addEventListener('agyweb:unauthorized', () => { if (!document.querySelector('.connect-dialog')) openConnectDialog(() => location.reload()); });
  // Android back: close the top-most layer, else navigate back; false → the app may exit
  onBackButton(() => {
    const ov = [...document.querySelectorAll('.overlay, .lightbox, .menu')].pop();
    if (ov) { if (ov.classList.contains('overlay') && ov.querySelector('.connect-dialog') && !conn.base) return false; ov.remove(); return true; }
    if (app.classList.contains('sidebar-open')) { app.classList.remove('sidebar-open'); return true; }
    if (state.panel.open) { state.panel.open = false; renderPanel(); emit('panel-changed'); return true; }
    if (location.hash && location.hash !== '#/' && location.hash !== '#') { history.back(); return true; }
    return false;
  });
  // text shared into the app (Android share sheet) → composer
  window.__agyShare = (text) => {
    const v = currentView();
    const ta = v ? v.ta : document.querySelector('.home textarea');
    if (!ta) return;
    ta.value = (ta.value ? ta.value + '\n\n' : '') + text;
    ta.dispatchEvent(new Event('input')); ta.focus();
  };
  if (isNativeApp && !conn.base) { openConnectDialog(() => location.reload()); return; }
  try {
    state.boot = await GET('/api/bootstrap');
    state.home = state.boot.home; state.projects = state.boot.projects; state.acp = state.boot.acp; state.terminals = state.boot.terminals || [];
    state.agents = state.boot.agents || [];
  } catch (e) { if (!/unauthorized/.test(e.message)) toast(e.message, 'error'); if (conn.base && !state.boot) { openConnectDialog(() => location.reload()); return; } }
  connect();
  route();
  renderSidebar(); renderStatus();
  await refreshList();
  route();
  if ('serviceWorker' in navigator && !conn.base && !isNativeApp) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
