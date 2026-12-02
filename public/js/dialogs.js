// Dialogs: modal, confirm, prompt, context menu, lightbox, command palette,
// model picker, project opener, file finder, settings, shortcuts.
import { h, icon, $, GET, POST, PATCH, DEL, q, toast, basename, shortPath, hashColor, debounce, copyText, cfgOptions, conn, setConnection, isNativeApp, apiUrl, displayName } from './util.js';
import { t, LANGS, getLang } from './i18n.js';
import { state, setPref, emit, allProjects, agentInfo, usableAgents, defaultAgentId } from './store.js';
import { requestNotifyPermission, hasKotlin, termuxStart } from './native.js';
import { THEMES } from './themes.js';
import { commands, keysFor, prettyKeys, setKeys, resetKeys, eventToKeys, run } from './keys.js';

// ---------- base modal ----------
export function modal({ title, body, foot, wide, onClose, cls }) {
  const close = () => { ov.remove(); document.removeEventListener('keydown', esc, true); onClose && onClose(); };
  const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const clsDot = cls ? '.' + String(cls).trim().split(/\s+/).join('.') : '';
  const dlg = h('div.dialog' + (wide ? '.wide' : '') + clsDot,
    title ? h('div.dialog-head', h('span.grow', title), h('button.icon-btn', { on: { click: () => close() }, title: t('common.close') }, icon('x'))) : null,
    body, foot ? h('div.dialog-foot', foot) : null);
  const ov = h('div.overlay', { on: { mousedown: e => { if (e.target === ov) close(); } } }, dlg);
  document.body.appendChild(ov);
  document.addEventListener('keydown', esc, true);
  return { close, el: dlg, overlay: ov };
}

export function confirmDialog(message, { danger, okText } = {}) {
  return new Promise(res => {
    let done = false;
    const m = modal({
      title: t('common.confirm'),
      body: h('div.dialog-body', h('div', { style: { whiteSpace: 'pre-wrap', lineHeight: 1.5 } }, message)),
      foot: [h('button.btn', { on: { click: () => { done = true; m.close(); res(false); } } }, t('common.cancel')),
        h('button.btn' + (danger ? '.danger.solid' : '.primary'), { on: { click: () => { done = true; m.close(); res(true); } } }, okText || t('common.ok'))],
      onClose: () => { if (!done) res(false); },
    });
    setTimeout(() => m.el.querySelector('.btn.primary, .btn.solid').focus(), 20);
  });
}

export function promptDialog(title, value = '', { placeholder, okText } = {}) {
  return new Promise(res => {
    let done = false;
    const inp = h('input.input', { value, placeholder: placeholder || '' });
    const ok = () => { done = true; m.close(); res(inp.value); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    const m = modal({
      title, body: h('div.dialog-body', inp),
      foot: [h('button.btn', { on: { click: () => { done = true; m.close(); res(null); } } }, t('common.cancel')), h('button.btn.primary', { on: { click: ok } }, okText || t('common.save'))],
      onClose: () => { if (!done) res(null); },
    });
    setTimeout(() => { inp.focus(); inp.select(); }, 20);
  });
}

// ---------- context menu ----------
export function menu(anchor, items) {
  document.querySelectorAll('.menu').forEach(m => m.remove());
  const m = h('div.menu');
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { m.appendChild(h('div.menu-sep')); continue; }
    m.appendChild(h('div.menu-item' + (it.danger ? '.danger' : ''), { on: { click: e => { e.stopPropagation(); m.remove(); it.run(); } } },
      it.icon ? icon(it.icon, 15) : null, h('span', it.label), it.hint ? h('span.hint', it.hint) : null));
  }
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const mw = m.offsetWidth, mh = m.offsetHeight;
  let x = getLang() === 'ar' ? r.left : r.right - mw; if (x < 8) x = 8; if (x + mw > innerWidth - 8) x = innerWidth - mw - 8;
  let y = r.bottom + 4; if (y + mh > innerHeight - 8) y = Math.max(8, r.top - mh - 4);
  m.style.left = x + 'px'; m.style.top = y + 'px';
  const off = e => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off, true); } };
  setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  return m;
}

export function lightbox(src) {
  const lb = h('div.lightbox', { on: { click: () => lb.remove() } }, h('img', { src }));
  document.body.appendChild(lb);
}

// ---------- list picker (palette-style) ----------
export function picker({ placeholder, items, onPick, render, groups, wide, emptyText, onQuery }) {
  let sel = 0, filtered = [];
  const input = h('input.palette-input', { placeholder: placeholder || t('palette.placeholder') });
  const list = h('div.palette-list');
  const m = modal({ body: h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 } }, h('div.sheet-handle'), input, list), wide, cls: 'picker hub-sheet' });
  m.overlay.classList.add('sheet-overlay');
  m.el.style.height = wide ? '' : 'min(560px, 78vh)';
  const score = (qq, s) => { s = s.toLowerCase(); qq = qq.toLowerCase(); if (!qq) return 1; const i = s.indexOf(qq); if (i >= 0) return 100 - i; let k = 0; for (const c of s) if (c === qq[k]) k++; return k === qq.length ? 10 : -1; };
  const draw = async () => {
    const query = input.value.trim();
    let src = typeof items === 'function' ? await items(query) : items;
    filtered = onQuery ? src : src.map(it => [score(query, (it.label || '') + ' ' + (it.hint || '') + ' ' + (it.keywords || '')), it]).filter(x => x[0] >= 0).sort((a, b) => b[0] - a[0]).map(x => x[1]);
    if (!query && groups) filtered = src;
    sel = Math.min(sel, Math.max(0, filtered.length - 1));
    list.innerHTML = '';
    let lastGroup = null;
    filtered.forEach((it, i) => {
      if (it.group && it.group !== lastGroup && (!query || groups)) { list.appendChild(h('div.pal-group', it.group)); lastGroup = it.group; }
      const row = render ? render(it, i === sel) : h('div.pal-item', it.icon ? icon(it.icon, 16) : null, h('span.lbl', it.label), it.hint ? h('span.hint', it.hint) : null, it.keys ? h('kbd', prettyKeys(it.keys)) : null);
      row.classList.add('pal-item'); if (i === sel) row.classList.add('sel');
      row.addEventListener('click', () => { m.close(); onPick(it); });
      row.addEventListener('mousemove', () => { if (sel !== i) { sel = i; list.querySelectorAll('.pal-item').forEach((r, j) => r.classList.toggle('sel', j === i)); } });
      list.appendChild(row);
    });
    if (!filtered.length) list.appendChild(h('div.muted.pad', emptyText || 'No results'));
  };
  const dd = debounce(draw, onQuery ? 120 : 0);
  input.addEventListener('input', () => { sel = 0; dd(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(filtered.length - 1, sel + 1); draw().then(() => list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw().then(() => list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })); }
    else if (e.key === 'Enter') { e.preventDefault(); const it = filtered[sel]; if (it) { m.close(); onPick(it, input.value); } }
  });
  draw();
  setTimeout(() => input.focus(), 20);
  return m;
}

// ---------- command palette ----------
export function openPalette() {
  const items = [];
  for (const c of commands.values()) {
    if (c.hidden || (c.when && !c.when())) continue;
    items.push({ label: typeof c.title === 'function' ? c.title() : c.title, group: c.group || 'General', icon: c.icon || 'zap', keys: keysFor(c.id), id: c.id });
  }
  for (const s of state.sessions.slice(0, 40)) items.push({ label: s.title, hint: basename(s.cwd), group: t('session.recent'), icon: 'message', session: s });
  picker({ placeholder: t('palette.placeholder'), items, groups: true, onPick: it => { if (it.session) emit('open-session', it.session.id); else run(it.id); } });
}

// ---------- model picker ----------
export function openModelPicker(session, onPick) {
  const models = (session && session.models && session.models.availableModels) || [];
  const cur = session && session.models && session.models.currentModelId;
  const fam = m => m.name.replace(/\s*\((Low|Medium|High|XHigh)\)\s*$/i, '');
  const items = models.map(m => ({ label: m.name, keywords: m.modelId, group: vendorOf(m.modelId), id: m.modelId, family: fam(m) }));
  picker({
    placeholder: t('model.search'), items, groups: true,
    render: (it) => h('div.pal-item', icon(it.id === cur ? 'check' : 'cpu', 16), h('span.lbl', { title: it.id }, it.label)),
    onPick: it => onPick(it.id),
  });
}

function vendorOf(id) {
  id = String(id || '');
  if (id.includes('/')) return id.split('/')[0];
  if (/\((\w[\w-]*)\)$/.test(id)) return id.match(/\((\w[\w-]*)\)$/)[1];
  return /claude|anthropic/i.test(id) ? 'Anthropic' : /gpt|o\d|openai|codex/i.test(id) ? 'OpenAI' : /gemini|google/i.test(id) ? 'Google' : /qwen/i.test(id) ? 'Qwen' : /deepseek/i.test(id) ? 'DeepSeek' : /glm|zhipu/i.test(id) ? 'Zhipu' : /kimi|moonshot/i.test(id) ? 'Moonshot' : /llama|meta/i.test(id) ? 'Meta' : /mistral|codestral/i.test(id) ? 'Mistral' : 'Other';
}

// ---------- generic config-option picker (models from any provider, providers, …) ----------
export function openConfigPicker(opt, onPick, { title } = {}) {
  const cur = opt.currentValue;
  const items = cfgOptions(opt).map(o => ({ label: displayName(o.name || String(o.value)), id: o.value, group: o.group || vendorOf(o.value), keywords: (o.name || '') + ' ' + (o.description || '') + ' ' + o.value }));
  const big = items.length > 12;
  picker({
    placeholder: (title || opt.name || t('model.choose')) + ` (${items.length})`, items, groups: big,
    render: it => h('div.pal-item', icon(it.id === cur ? 'check' : 'cpu', 16), h('span.lbl', { title: String(it.id) }, it.label)),
    onPick: it => onPick(it.id),
  });
}

// small colored badge for an agent
export function agentBadge(a, small) {
  a = a || {};
  return h('span.agent-badge' + (small ? '.sm' : ''), { title: a.name || a.id, style: { background: a.color || '#94a3b8' } }, (a.name || a.id || '?')[0].toUpperCase());
}

// ---------- connect to a server (mobile app / remote server) ----------
// exchange the password for a bearer token and remember the server
export async function connectWith(base, password) {
  base = String(base || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) throw new Error(t('connect.badUrl'));
  let r;
  try { r = await fetch(base + '/api/auth/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) }); }
  catch (_) { throw new Error(t('connect.unreachable')); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || r.statusText);
  setConnection(base, d.token);
  return d;
}
// deep link from `agy-web app` (agyweb://connect?url=…&key=…) → Kotlin calls this
window.__agyConnect = async (url, key) => {
  try { await connectWith(url, key); location.reload(); }
  catch (e) { toast(`${t('connect.failed')}: ${e.message}`, 'error'); openConnectDialog(() => location.reload(), url); }
};

export function openConnectDialog(onConnected, presetUrl) {
  document.querySelectorAll('.connect-dialog').forEach(d => d.closest('.overlay')?.remove());
  const urlIn = h('input.input.mono', { value: presetUrl || conn.base || (isNativeApp ? 'http://127.0.0.1:4097' : 'http://192.168.1.10:4097'), placeholder: 'https://my-server:4097', inputmode: 'url', autocapitalize: 'off', spellcheck: false });
  const pwIn = h('input.input', { type: 'password', placeholder: t('connect.password'), autocomplete: 'current-password' });
  const err = h('div.msg-error.hidden');
  const go = async () => {
    err.classList.add('hidden');
    try { await connectWith(urlIn.value, pwIn.value); m.close(); onConnected && onConnected(); }
    catch (e) { err.textContent = `${t('connect.failed')}: ${e.message}`; err.classList.remove('hidden'); }
  };
  pwIn.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  const m = modal({
    title: t('connect.title'), cls: 'connect-dialog',
    body: h('div.dialog-body.col', h('div.muted', t('connect.desc')), h('label.col', { style: { gap: '4px' } }, h('span.faint', t('connect.url')), urlIn), h('label.col', { style: { gap: '4px' } }, h('span.faint', t('connect.password')), pwIn), err,
      hasKotlin() ? h('div.connect-termux', h('div.faint', t('connect.termuxDesc')), h('div.row', { style: { flexWrap: 'wrap', gap: '6px' } },
        h('button.btn.sm', { on: { click: async e => {
          const b = e.currentTarget; const r = termuxStart();
          if (r !== 'ok') { err.textContent = t('connect.termuxFail') + ' (' + r + ')'; err.classList.remove('hidden'); return; }
          b.disabled = true; b.textContent = t('connect.termuxStarting');
          for (let i = 0; i < 30; i++) { await new Promise(r => setTimeout(r, 1000)); try { const x = await fetch('http://127.0.0.1:4097/api/health'); if (x.ok) { urlIn.value = 'http://127.0.0.1:4097'; b.textContent = t('connect.termuxReady'); pwIn.focus(); return; } } catch (_) {} }
          b.disabled = false; b.textContent = t('connect.termuxStart'); err.textContent = t('connect.termuxFail'); err.classList.remove('hidden');
        } } }, icon('play', 13), t('connect.termuxStart')),
        h('span.faint', { style: { fontSize: '12px' } }, t('connect.pairHint'), ' ', h('code', 'agy-web app')))) : null),
    foot: [conn.base ? h('button.btn', { on: { click: () => { setConnection('', ''); location.reload(); } } }, t('connect.disconnect')) : null, h('button.btn.primary', { on: { click: go } }, t('connect.go'))],
  });
  setTimeout(() => (conn.base ? pwIn : urlIn).focus(), 30);
}

// ---------- project / directory chooser ----------
export function openProjectDialog(onPicked) {
  let cur = state.home + '/projects';
  let hidden = false;
  const pathInput = h('input.input.mono', { value: cur });
  const list = h('div.dir-list');
  const load = async (p) => {
    try {
      const r = await GET('/api/fs/list?' + q({ path: p, hidden: hidden ? 1 : 0 }));
      cur = r.path; pathInput.value = cur;
      list.innerHTML = '';
      list.appendChild(h('div.dir-item', { on: { click: () => load(r.parent) } }, icon('chevronLeft', 15), '..'));
      for (const e of r.entries.filter(e => e.dir)) list.appendChild(h('div.dir-item', { on: { click: () => load(e.path), dblclick: () => pick(e.path) } }, icon('folder', 15), h('span.grow.ellipsis', e.name)));
    } catch (e) {
      if (/no such file|ENOENT|not found/i.test(e.message) && p !== state.home) return load(state.home);
      toast(e.message, 'error');
    }
  };
  const pick = async (p) => {
    try { const pr = await POST('/api/projects', { path: p }); m.close(); onPicked && onPicked(pr); }
    catch (e) { toast(e.message, 'error'); }
  };
  pathInput.addEventListener('keydown', e => { if (e.key === 'Enter') load(pathInput.value); });
  const recent = allProjects().slice(0, 8);
  const m = modal({
    title: t('project.open'), cls: 'hub-sheet',
    body: h('div.dialog-body.col',
      recent.length ? h('div', h('div.section-title', t('project.recent')), h('div.cards', recent.map(p => h('div.card', { on: { click: () => pick(p.path) } }, h('div.avatar', { style: { background: hashColor(p.path) } }, (p.name || '?')[0]), h('div.grow', h('div.ellipsis', { style: { fontWeight: 600 } }, p.name), h('div.faint.ellipsis.mono', { style: { fontSize: '11px' } }, shortPath(p.path, state.home))))))) : null,
      h('div.section-title', { style: { marginTop: '8px' } }, t('project.choose')),
      h('div.row', pathInput, h('button.icon-btn', { title: t('files.hidden'), on: { click: e => { hidden = !hidden; e.currentTarget.classList.toggle('active', hidden); load(cur); } } }, icon('eye')),
        h('button.icon-btn', { title: t('project.createFolder'), on: { click: async () => { const n = await promptDialog(t('project.createFolder'), '', { placeholder: 'my-app' }); if (n) { try { await POST('/api/fs/mkdir', { path: cur + '/' + n }); load(cur + '/' + n); } catch (e) { toast(e.message, 'error'); } } } } }, icon('plus'))),
      list),
    foot: [h('button.btn', { on: { click: () => m.close() } }, t('common.cancel')), h('button.btn.primary', { on: { click: () => pick(cur) } }, icon('folderOpen', 15), t('project.select'))],
    wide: false,
  });
  m.overlay.classList.add('sheet-overlay');
  load(cur);
}

// ---------- file finder ----------
export function openFileFinder(cwd, onPick) {
  picker({
    placeholder: t('files.open') + '…', onQuery: true,
    items: async (qq) => { try { return (await GET('/api/fs/search?' + q({ cwd, q: qq }))).map(f => ({ label: f, file: f })); } catch (_) { return []; } },
    render: it => h('div.pal-item', icon(it.file.endsWith('/') ? 'folder' : 'file', 15), h('span.lbl.mono', { style: { fontSize: '12.5px' } }, it.file)),
    onPick: it => onPick(it.file),
  });
}

// ---------- shortcuts help ----------
export function openShortcuts() {
  const rows = [...commands.values()].filter(c => keysFor(c.id)).map(c => h('div.kb-row', h('span', typeof c.title === 'function' ? c.title() : c.title), h('kbd', prettyKeys(keysFor(c.id)))));
  modal({ title: t('shortcuts.title'), body: h('div.dialog-body', rows, h('div.kb-row', h('span', 'Interrupt (press twice)'), h('kbd', 'Esc Esc')), h('div.kb-row', h('span', 'Send / newline'), h('kbd', 'Enter / Shift+Enter'))) });
}

// ---------- settings ----------
function settingRow(name, desc, ctl) { return h('div.setting', h('div.info', h('div.n', name), desc ? h('div.d', desc) : null), h('div.ctl', ctl)); }
function sw(val, onChange) { const s = h('button.switch' + (val ? '.on' : ''), { on: { click: () => { val = !val; s.classList.toggle('on', val); onChange(val); } } }); return s; }
function sel(options, val, onChange) { const s = h('select.input', { on: { change: () => onChange(s.value) } }, options.map(o => h('option', { value: o.value, selected: o.value === val }, o.label))); return s; }

export function openSettings(page = 'general') {
  const nav = h('div.settings-nav');
  const body = h('div.settings-page');
  const pages = [
    ['general', 'settings', t('settings.general')], ['appearance', 'sun', t('settings.appearance')], ['notifications', 'bell', t('settings.notifications')],
    ['shortcuts', 'keyboard', t('settings.shortcuts')], ['agents', 'sparkles', t('settings.agents')], ['agent', 'cpu', t('settings.agent')], ['extensions', 'plug', t('settings.extensions')],
    ['server', 'cpu', t('settings.server')], ['about', 'info', t('settings.about')],
  ];
  const show = (id) => {
    nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.id === id));
    nav.querySelector('button.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    body.innerHTML = '';
    (PAGES[id] || PAGES.general)(body);
  };
  for (const [id, ic, label] of pages) nav.appendChild(h('button', { 'data-id': id, on: { click: () => show(id) } }, icon(ic, 15), label));
  modal({ title: t('settings.title'), wide: true, body: h('div.settings', nav, body) });
  show(page);
}

// ---------- dedicated Agents hub sheet (mobile bottom-sheet / desktop card) ----------
export function openAgentsHub(onStartWithAgent) {
  const body = h('div.dialog-body');
  const statusPill = h('span.pill.xs');
  const m = modal({
    cls: 'hub-sheet',
    body: h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 } },
      h('div.sheet-handle'),
      h('div.hub-head',
        h('div.agy-orb.sm'),
        h('span.hub-head-title', t('settings.agents')),
        statusPill,
        h('span.grow'),
        h('button.icon-btn.sm', { title: t('settings.title'), on: { click: () => { m.close(); openSettings('agents'); } } }, icon('settings', 16)),
        h('button.icon-btn.sm', { title: t('common.close'), on: { click: () => m.close() } }, icon('x', 17))),
      body),
  });
  m.overlay.classList.add('sheet-overlay');

  const draw = async () => {
    let list = state.agents;
    try { list = state.agents = await GET('/api/agents'); } catch (_) {}
    const en = list.filter(a => a.enabled && a.installed);
    const ready = en.filter(a => a.status === 'ready');
    statusPill.textContent = `${ready.length}/${en.length} ${t('agents.ready')}`;
    statusPill.className = 'pill xs' + (ready.length ? ' on' : '');

    body.innerHTML = '';
    const def = defaultAgentId();
    const installed = list.filter(a => a.installed);
    const notInstalled = list.filter(a => !a.installed);

    const renderCard = (a) => {
      const isDef = a.id === def && a.enabled;
      const st = !a.installed ? ['err', t('agents.notInstalled')] : !a.enabled ? ['', t('agents.disabled')] : a.status === 'ready' ? ['ok', 'ready'] : a.status === 'starting' ? ['warn', 'starting'] : ['err', a.status];
      const patch = async (b) => { try { await PATCH('/api/agents/' + a.id, b); } catch (e) { toast(e.message, 'error'); } draw(); emit('agents'); };
      return h('div.hub-agent-card' + (isDef ? '.active-def' : '') + (a.enabled && a.installed ? '' : '.off'),
        h('div.row',
          agentBadge(a),
          h('div.grow', { style: { minWidth: 0 } },
            h('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
              h('b', a.name),
              isDef ? h('span.pill.xs.on', t('agents.default')) : null,
              h('span.hub-agent-meta', { dir: 'ltr' }, a.vendor)),
            h('div.faint.mono.ellipsis', { style: { fontSize: '11.5px', direction: 'ltr', textAlign: 'start' } },
              [a.command].concat(a.args || []).join(' ') + (a.agentInfo ? ` · ${a.agentInfo.name} ${a.agentInfo.version || ''}` : ''))),
          h('span.row', { style: { gap: '5px', fontSize: '12px', flex: 'none' } }, st[0] ? h('span.dot.' + st[0]) : null, st[1]),
          a.installed ? sw(a.enabled, v => patch({ enabled: v })) : null),
        a.installed && a.enabled ? h('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
          onStartWithAgent ? h('button.btn.sm.primary', { on: { click: () => { m.close(); onStartWithAgent(a.id); } } }, icon('plus', 13), t('session.new')) : null,
          !isDef ? h('button.btn.sm', { on: { click: () => { setPref('defaultAgent', a.id); patch({ default: true }); } } }, icon('check', 13), t('agents.makeDefault')) : null,
          h('button.btn.sm', { on: { click: async () => { await POST(`/api/agents/${a.id}/restart`); toast(`${a.name}: ${t('common.restart')}…`); setTimeout(draw, 1500); } } }, icon('refresh', 13), a.status === 'stopped' ? t('agents.start') : t('common.restart')),
          a.auth ? h('button.btn.sm', { title: t('agents.loginHint'), on: { click: () => copyText(a.auth).then(() => toast(`${t('common.copied')}: ${a.auth} — ${t('agents.runInTerminal')}`, 'success', 5000)) } }, icon('terminal', 13), t('agents.login')) : null,
          h('button.icon-btn.sm', { title: t('common.edit'), on: { click: () => editAgent(a, draw) } }, icon('edit', 14))) : null,
        !a.installed ? h('div.agent-hint', icon('download', 13), ' ', t('agents.install'), ' ', h('code', a.install || '?'),
          h('button.icon-btn.sm', { title: t('common.copy'), on: { click: () => copyText(a.install).then(() => toast(t('common.copied'), 'success')) } }, icon('copy', 12))) : null,
        a.error ? h('pre.block', { style: { marginTop: '4px', maxHeight: '100px' } }, a.error) : null);
    };

    if (installed.length) {
      body.append(h('div.hub-section', t('agents.ready')), h('div.hub-agent-grid', installed.map(renderCard)));
    }
    if (notInstalled.length) {
      body.append(h('div.hub-section', t('agents.notInstalled')), h('div.hub-agent-grid', notInstalled.map(renderCard)));
    }
    body.append(h('div', { style: { marginTop: '14px' } },
      h('button.btn', { style: { width: '100%' }, on: { click: () => editAgent(null, draw) } }, icon('plus', 14), t('agents.addCustom'))));
  };
  draw();
  return m;
}

const PAGES = {
  general(el) {
    const p = state.prefs;
    el.append(h('h2', t('settings.general')),
      settingRow(t('settings.language'), t('settings.languageDesc'), sel(LANGS.map(l => ({ value: l.id, label: l.name })), p.lang, v => { setPref('lang', v); emit('rerender'); document.querySelectorAll('.overlay').forEach(o => o.remove()); openSettings('general'); })),
      settingRow(t('settings.enterSend'), t('settings.enterSendDesc'), sw(p.enterSend, v => setPref('enterSend', v))),
      settingRow(t('settings.followup'), t('settings.followupDesc'), sel([{ value: 'queue', label: t('prompt.queue') }, { value: 'steer', label: t('prompt.steer') }], p.followup, v => setPref('followup', v))),
      settingRow(t('settings.timeline'), t('settings.timelineDesc'), sel([
        { value: 'everything', label: 'Everything' }, { value: 'detailed', label: 'Detailed' }, { value: 'compact', label: 'Compact' }, { value: 'quiet', label: 'Quiet' }, { value: 'messages', label: 'Messages only' }], p.timeline, v => { setPref('timeline', v); emit('rerender'); })),
      settingRow(t('settings.terminalPlacement'), '', sel([{ value: 'side', label: 'Side panel' }, { value: 'tab', label: 'Panel tab' }], p.terminalPlacement, v => setPref('terminalPlacement', v))),
    );
  },
  appearance(el) {
    const p = state.prefs;
    const grid = h('div.theme-grid');
    const drawGrid = () => {
      grid.innerHTML = '';
      for (const [id, th] of Object.entries(THEMES)) {
        const dark = document.documentElement.dataset.scheme === 'dark';
        const pal = dark ? th.dark : th.light;
        grid.appendChild(h('div.theme-card' + (state.prefs.theme === id ? '.on' : ''), { on: { click: () => { setPref('theme', id); drawGrid(); } } },
          h('div.theme-swatch', [pal['bg-deep'], pal.raised, pal.accent, pal['accent-2'], pal.text].map(c => h('span', { style: { background: c } }))), th.name));
      }
    };
    drawGrid();
    el.append(h('h2', t('settings.appearance')),
      settingRow(t('settings.colorScheme'), t('settings.colorSchemeDesc'), sel([{ value: 'system', label: t('common.system') }, { value: 'light', label: t('common.light') }, { value: 'dark', label: t('common.dark') }], p.scheme, v => { setPref('scheme', v); drawGrid(); })),
      h('div.setting', { style: { display: 'block' } }, h('div.info', h('div.n', t('settings.theme')), h('div.d', t('settings.themeDesc'))), grid),
      settingRow(t('settings.fontSize'), '', sel([12, 13, 14, 15, 16, 17, 18].map(n => ({ value: String(n), label: n + 'px' })), String(p.fontSize), v => setPref('fontSize', +v))),
      settingRow(t('settings.uiFont'), 'e.g. Inter, Roboto, Cairo', (() => { const i = h('input.input', { value: p.uiFont, placeholder: 'System' }); i.addEventListener('change', () => setPref('uiFont', i.value.trim())); return i; })()),
      settingRow(t('settings.codeFont'), 'e.g. JetBrains Mono, Fira Code', (() => { const i = h('input.input', { value: p.codeFont, placeholder: 'Monospace' }); i.addEventListener('change', () => setPref('codeFont', i.value.trim())); return i; })()),
    );
  },
  notifications(el) {
    const p = state.prefs;
    const setN = (k, v) => setPref('notify', Object.assign({}, state.prefs.notify, { [k]: v }));
    const setS = (k, v) => setPref('sound', Object.assign({}, state.prefs.sound, { [k]: v }));
    el.append(h('h2', t('settings.notifications')),
      settingRow(t('settings.desktop'), 'Browser notifications when this tab is in the background', sw(p.desktop, async v => {
        if (v && !(await requestNotifyPermission())) { toast('Notification permission denied', 'error'); v = false; }
        setPref('desktop', v);
      })),
      h('div.section-title', { style: { marginTop: '18px' } }, t('settings.desktop')),
      settingRow(t('settings.notifyDone'), '', sw(p.notify.done, v => setN('done', v))),
      settingRow(t('settings.notifyPerm'), '', sw(p.notify.perm, v => setN('perm', v))),
      settingRow(t('settings.notifyError'), '', sw(p.notify.error, v => setN('error', v))),
      h('div.section-title', { style: { marginTop: '18px' } }, t('settings.sound')),
      settingRow(t('settings.notifyDone'), '', sw(p.sound.done, v => setS('done', v))),
      settingRow(t('settings.notifyPerm'), '', sw(p.sound.perm, v => setS('perm', v))),
      settingRow(t('settings.notifyError'), '', sw(p.sound.error, v => setS('error', v))),
      h('div', { style: { marginTop: '12px' } }, h('button.btn', { on: { click: () => emit('test-sound') } }, icon('bell', 15), 'Test sound')),
      h('div.section-title', { style: { marginTop: '18px' } }, t('settings.mobile')),
      settingRow(t('settings.wakeLock'), t('settings.wakeLockDesc'), sw(p.wakeLock, v => setPref('wakeLock', v))),
      settingRow(t('settings.vibrate'), t('settings.vibrateDesc'), sw(p.vibrate, v => setPref('vibrate', v))),
    );
  },
  shortcuts(el) {
    const draw = () => {
      el.innerHTML = '';
      el.append(h('div.row', h('h2.grow', t('settings.shortcuts')), h('button.btn.sm', { on: { click: () => { resetKeys(); toast('Shortcuts reset', 'success'); draw(); } } }, t('settings.resetShortcuts'))));
      const groups = {};
      for (const c of commands.values()) { if (c.hidden) continue; (groups[c.group || 'General'] = groups[c.group || 'General'] || []).push(c); }
      for (const [g, cs] of Object.entries(groups)) {
        el.appendChild(h('div.section-title', { style: { marginTop: '14px' } }, g));
        for (const c of cs) {
          const b = h('button.btn.sm.kb', prettyKeys(keysFor(c.id)) || '—');
          b.addEventListener('click', () => {
            b.textContent = t('settings.pressKeys'); b.classList.add('capture-keys');
            const onKey = e => {
              e.preventDefault(); e.stopPropagation();
              if (e.key === 'Escape') { cleanup(); draw(); return; }
              if (e.key === 'Backspace') { setKeys(c.id, ''); cleanup(); draw(); return; }
              const k = eventToKeys(e); if (!k) return;
              const clash = [...commands.values()].find(o => o.id !== c.id && keysFor(o.id) === k);
              if (clash) toast(`${prettyKeys(k)} already assigned to ${typeof clash.title === 'function' ? clash.title() : clash.title}`, 'error');
              else setKeys(c.id, k);
              cleanup(); draw();
            };
            const cleanup = () => { document.removeEventListener('keydown', onKey, true); b.classList.remove('capture-keys'); };
            document.addEventListener('keydown', onKey, true);
          });
          el.appendChild(h('div.kb-row', h('span', typeof c.title === 'function' ? c.title() : c.title), b));
        }
      }
    };
    draw();
  },
  agents(el) {
    const draw = async () => {
      let list = state.agents;
      try { list = state.agents = await GET('/api/agents'); } catch (_) {}
      el.innerHTML = '';
      el.append(h('h2', t('settings.agents')), h('p.muted', { style: { marginTop: 0 } }, t('agents.desc')));
      const def = defaultAgentId();
      for (const a of list) {
        const st = !a.installed ? ['err', t('agents.notInstalled')] : !a.enabled ? ['', t('agents.disabled')] : a.status === 'ready' ? ['ok', 'ready'] : a.status === 'starting' ? ['warn', 'starting'] : ['err', a.status];
        const patch = async (body) => { try { await PATCH('/api/agents/' + a.id, body); } catch (e) { toast(e.message, 'error'); } draw(); emit('agents'); };
        const card = h('div.agent-card' + (a.enabled && a.installed ? '' : '.off'),
          h('div.row', agentBadge(a), h('div.grow', h('div.row', { style: { gap: '6px' } }, h('b', a.name), a.id === def && a.enabled ? h('span.pill.on', { style: { height: '20px', fontSize: '11px' } }, t('agents.default')) : null, h('span.faint', { style: { fontSize: '12px' } }, a.vendor)),
            h('div.faint.mono', { style: { fontSize: '11.5px' } }, [a.command].concat(a.args || []).join(' ') + (a.agentInfo ? ` · ${a.agentInfo.name} ${a.agentInfo.version || ''}` : ''))),
            h('span.row', { style: { gap: '6px', fontSize: '12px' } }, st[0] ? h('span.dot.' + st[0]) : null, st[1]),
            a.installed ? sw(a.enabled, v => patch({ enabled: v })) : null),
          !a.installed ? h('div.agent-hint', icon('download', 13), ' ', t('agents.install'), ' ', h('code', a.install || '?'), h('button.icon-btn.sm', { title: t('common.copy'), on: { click: () => copyText(a.install).then(() => toast(t('common.copied'), 'success')) } }, icon('copy', 12))) : null,
          a.installed && a.enabled ? h('div.row', { style: { gap: '6px', flexWrap: 'wrap', marginTop: '8px' } },
            a.id !== def ? h('button.btn.sm', { on: { click: () => { setPref('defaultAgent', a.id); patch({ default: true }); } } }, icon('check', 13), t('agents.makeDefault')) : null,
            h('button.btn.sm', { on: { click: async () => { await POST(`/api/agents/${a.id}/restart`); toast(`${a.name}: ${t('common.restart')}…`); setTimeout(draw, 1500); } } }, icon('refresh', 13), a.status === 'stopped' ? t('agents.start') : t('common.restart')),
            a.auth ? h('button.btn.sm', { title: t('agents.loginHint'), on: { click: () => copyText(a.auth).then(() => toast(`${t('common.copied')}: ${a.auth} — ${t('agents.runInTerminal')}`, 'success', 5000)) } }, icon('terminal', 13), t('agents.login')) : null,
            h('button.btn.sm', { on: { click: () => editAgent(a, draw) } }, icon('edit', 13), t('common.edit')),
            a.custom ? h('button.btn.sm.danger', { on: { click: async () => { if (await confirmDialog(t('agents.removeConfirm'), { danger: true })) { await DEL('/api/agents/' + a.id); draw(); } } } }, icon('trash', 13)) : null) : null,
          a.error ? h('pre.block', { style: { marginTop: '8px', maxHeight: '120px' } }, a.error) : null,
          a.status === 'error' && a.authMethods && a.authMethods.length ? h('div.agent-hint', icon('info', 13), ' ', a.authMethods.map(m => m.description || m.name).join(' · ')) : null);
        el.appendChild(card);
      }
      el.appendChild(h('div', { style: { marginTop: '14px' } }, h('button.btn', { on: { click: () => editAgent(null, draw) } }, icon('plus', 14), t('agents.addCustom'))));
    };
    draw();
  },
  agent(el) {
    const p = state.prefs;
    const agentsList = usableAgents();
    let aid = defaultAgentId();
    const body = h('div');
    const drawFor = () => {
      body.innerHTML = '';
      const s = [...state.data.values()].find(x => (x.agent || 'agy') === aid && (x.models || (x.configOptions || []).length));
      const d = (state.prefs.agentDefaults || {})[aid] || {};
      const setD = (k, v) => setPref('agentDefaults', Object.assign({}, state.prefs.agentDefaults, { [aid]: Object.assign({}, d, { [k]: v }) }));
      const modelCfg = s && (s.configOptions || []).find(o => o.category === 'model' || o.id === 'model');
      const models = modelCfg ? cfgOptions(modelCfg).map(o => ({ value: o.value, label: o.name })) : ((s && s.models && s.models.availableModels) || []).map(m => ({ value: m.modelId, label: m.name }));
      const modeCfg = s && (s.configOptions || []).find(o => o.category === 'mode' || o.id === 'mode');
      const modes = s && s.modes && s.modes.availableModes ? s.modes.availableModes.map(m => ({ value: m.id, label: m.name })) : modeCfg ? cfgOptions(modeCfg).map(o => ({ value: o.value, label: o.name })) : [];
      body.append(
        settingRow(t('settings.defaultModel'), models.length ? '' : t('agents.openOnce'), sel([{ value: '', label: t('common.default') }].concat(models), d.model || '', v => setD('model', v))),
        settingRow(t('settings.defaultMode'), modes.length ? '' : t('agents.openOnce'), sel([{ value: '', label: t('common.default') }].concat(modes), d.mode || '', v => setD('mode', v))));
      if (s && s.tier) body.append(settingRow('Plan', '', h('span.pill.on', s.tier.name || s.tier.id)));
    };
    el.append(h('h2', t('settings.agent')),
      settingRow(t('agents.defaultAgent'), t('agents.defaultAgentDesc'), sel(agentsList.map(a => ({ value: a.id, label: a.name })), p.defaultAgent || defaultAgentId(), v => { setPref('defaultAgent', v); PATCH('/api/agents/' + v, { default: true }).catch(() => {}); })),
      h('div.section-title', { style: { marginTop: '18px' } }, t('agents.perAgent')),
      settingRow(t('agents.agent'), '', sel(agentsList.map(a => ({ value: a.id, label: a.name })), aid, v => { aid = v; drawFor(); })),
      body,
      h('div.section-title', { style: { marginTop: '18px' } }, t('perm.title')),
      settingRow(t('settings.autoApprove'), t('agents.autoApproveDesc'), sw(!!(state.boot && state.boot.settings && state.boot.settings.autoApprove), async v => { await PATCH('/api/settings', { autoApprove: v }); state.boot.settings.autoApprove = v; })));
    drawFor();
  },
  async extensions(el) {
    el.append(h('h2', t('settings.extensions')), h('div.muted', t('common.loading')));
    const draw = async () => {
      const list = await GET('/api/extensions').catch(() => []);
      el.innerHTML = '';
      el.append(h('h2', t('settings.extensions')), h('p.muted', { style: { marginTop: 0 } }, t('ext.desc')));
      const grid = h('div.ext-grid');
      for (const x of list) {
        const needs = (x.secrets || []).filter(s => !s.optional && !s.set);
        const toggle = sw(x.enabled, async v => {
          if (v && needs.length) { const ok = await askSecrets(x); if (!ok) { draw(); return; } }
          try { await PATCH('/api/extensions/' + x.id, { enabled: v }); toast(v ? t('ext.enabledToast') : t('ext.disabledToast'), 'success'); } catch (e) { toast(e.message, 'error'); }
          draw();
        });
        grid.appendChild(h('div.ext-card' + (x.enabled ? '.on' : ''),
          h('div.row', icon(x.transport === 'stdio' ? 'terminal' : 'globe', 15), h('b.grow', x.name), toggle),
          h('div.muted', { style: { fontSize: '12.5px' } }, x.desc),
          h('div.row', { style: { gap: '4px', flexWrap: 'wrap' } }, h('span.pill.xs', x.transport), (x.tags || []).map(tg => h('span.pill.xs', tg)), x.requires ? h('span.pill.xs.warn', 'needs ' + x.requires) : null,
            (x.secrets || []).length ? h('button.btn.sm.ghost', { on: { click: () => askSecrets(x).then(draw) } }, icon('shield', 12), (x.secrets || []).every(s => s.set || s.optional) ? t('ext.keys') : t('ext.addKey')) : null,
            x.custom ? h('button.icon-btn.sm', { title: t('common.delete'), on: { click: async () => { await DEL('/api/extensions/' + x.id); draw(); } } }, icon('trash', 12)) : null)));
      }
      el.append(grid, h('div', { style: { marginTop: '10px' } }, h('button.btn', { on: { click: () => addExtension(draw) } }, icon('plus', 14), t('ext.addCustom'))),
        h('p.faint', { style: { fontSize: '12px' } }, t('ext.note')));
      // native configuration of each agent
      el.append(h('div.section-title', { style: { marginTop: '22px' } }, t('ext.native')));
      for (const a of usableAgents()) {
        const out = h('pre.block', t('common.loading'));
        el.append(h('div.row', { style: { marginTop: '10px' } }, agentBadge(a, true), h('b', a.name)), out);
        GET(`/api/agents/${a.id}/mcp`).then(r => { out.textContent = r.output || t('ext.noNative'); }).catch(e => { out.textContent = e.message; });
      }
      // agy-specific: plugins + skills management
      const info = await GET('/api/info').catch(() => ({}));
      if (info.hasAgy) {
        const mcpCmd = h('input.input.mono', { placeholder: 'add my-server npx -y @scope/server   |   remove my-server' });
        const mcpOut = h('pre.block.hidden');
        el.append(h('div.section-title', { style: { marginTop: '18px' } }, 'Antigravity · agy mcp'), mcpOut,
          h('div.row', { style: { marginTop: '8px' } }, mcpCmd, h('button.btn', { on: { click: async () => {
            const args = mcpCmd.value.trim().match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
            if (!args.length) return;
            const r = await POST('/api/agy/mcp', { args: args.map(a => a.replace(/^["']|["']$/g, '')) }).catch(e => ({ output: e.message }));
            mcpOut.classList.remove('hidden'); mcpOut.textContent = r.output || '';
          } } }, 'agy mcp')));
        const plOut = h('pre.block', info.plugins || '');
        const plCmd = h('input.input.mono', { placeholder: 'install <source>   |   uninstall <name>   |   enable <name>' });
        el.append(h('div.section-title', { style: { marginTop: '18px' } }, 'Antigravity · plugins'), plOut,
          h('div.row', { style: { marginTop: '8px' } }, plCmd, h('button.btn', { on: { click: async () => {
            const args = plCmd.value.trim().split(/\s+/).filter(Boolean); if (!args.length) return;
            const r = await POST('/api/agy/plugin', { args }).catch(e => ({ output: e.message }));
            plOut.textContent = r.output || '';
          } } }, 'agy plugin')));
        el.append(h('div.section-title', { style: { marginTop: '18px' } }, `Skills (${(info.skills || []).length})`),
          h('div.list-rows', (info.skills || []).map(sk => h('div.list-row', { style: { cursor: 'default', alignItems: 'flex-start' } }, icon('sparkles', 15),
            h('div.grow', h('div', h('b.mono', sk.name), ' ', h('span.pill.xs', sk.scope)), h('div.muted', { style: { fontSize: '12px', marginTop: '3px' } }, sk.description))))));
      }
    };
    draw();
  },
  async server(el) {
    el.append(h('h2', t('settings.server')), h('div.muted', t('common.loading')));
    const info = await GET('/api/info?force=1').catch(e => ({ error: e.message }));
    el.innerHTML = '';
    el.append(h('h2', t('settings.server')),
      settingRow(t('connect.server'), conn.base ? t('connect.remote') : t('connect.local'), h('div.row', h('span.mono', conn.base || location.origin), (conn.base || isNativeApp) ? h('button.btn.sm', { on: { click: () => openConnectDialog(() => location.reload()) } }, icon('globe', 13), t('connect.change')) : null)),
      settingRow('agy-web', '', h('span.mono', info.version)),
      settingRow('Address', info.tls ? 'HTTPS' : 'HTTP', h('span.mono', `${info.tls ? 'https' : 'http'}://${info.hostname}:${info.port}`)),
      settingRow('Node.js', info.platform || '', h('span.mono', info.node)),
      settingRow('agy-web data', '', h('span.mono', shortPath(info.dataDir || '', info.home))),
      settingRow(t('connect.session'), info.auth ? t('connect.protected') : t('connect.noAuth'), conn.base ? h('button.btn.sm', { on: { click: () => { setConnection('', ''); location.reload(); } } }, icon('logout', 13), t('connect.disconnect')) : h('a.btn.sm', { href: apiUrl('/api/logout', false) }, icon('logout', 13), t('connect.logout'))),
      h('div.section-title', { style: { marginTop: '18px' } }, t('settings.agents')),
      h('div.list-rows', (info.agents || []).filter(a => a.enabled && a.installed).map(a => h('div.list-row', { style: { cursor: 'default' } }, agentBadge(a, true), h('span.grow', a.name, a.agentInfo ? h('span.faint', ` · ${a.agentInfo.version || ''}`) : null), h('span.dot.' + (a.status === 'ready' ? 'ok' : a.status === 'starting' ? 'warn' : 'err')), h('span.faint', a.status),
        h('button.btn.sm', { on: { click: async () => { const r = await GET(`/api/agents/${a.id}/log`); modal({ title: `${a.name} — stderr`, wide: true, body: h('div.dialog-body', h('pre.block', { style: { maxHeight: 'none' } }, r.stderr || '(empty)')) }); } } }, 'log')))),
      info.hasAgy ? [settingRow('agy CLI', '', h('span.mono', info.agyVersion || '?')), h('div.section-title', { style: { marginTop: '18px' } }, 'agy settings.json'), h('pre.block', JSON.stringify(info.agySettings || {}, null, 2))] : null,
    );
  },
  about(el) {
    el.append(h('h2', t('settings.about')),
      h('div.hero', { style: { alignItems: 'flex-start', textAlign: 'start' } },
        h('div.row', { style: { gap: '12px' } }, h('div.agy-orb.md'), h('div', h('div.row', { style: { gap: '8px' } }, h('span.brand-wordmark', { style: { fontSize: '18px' } }, 'AGY', h('span.brand-dot'), 'WEB'), h('span.ver-pill', 'v2.1.0')), h('div.muted', t('app.tagline'))))),
      h('p.muted', { style: { lineHeight: 1.6 } }, t('about.text')),
      h('div.row', { style: { flexWrap: 'wrap', gap: '6px' } }, state.agents.map(a => h('span.pill', agentBadge(a, true), a.name))),
      h('p.muted', 'Built with marked, DOMPurify, highlight.js, xterm.js, jsdiff and ws.'));
  },

};

// add / edit an agent (command, args, environment variables)
function editAgent(a, done) {
  const name = h('input.input', { value: a ? a.name : '', placeholder: 'My agent', disabled: !!(a && !a.custom) });
  const cmd = h('input.input.mono', { value: a ? a.command : '', placeholder: 'my-agent-cli' });
  const args = h('input.input.mono', { value: a ? (a.args || []).join(' ') : 'acp', placeholder: 'acp' });
  const env = h('textarea.input.mono', { rows: 4, placeholder: 'OPENAI_API_KEY=sk-…\nOPENAI_BASE_URL=https://…', style: { height: 'auto', padding: '8px' } });
  if (a && a.envKeys && a.envKeys.length) env.placeholder = a.envKeys.map(k => k + '=••• (saved, retype to change)').join('\n');
  const save = async () => {
    const body = { command: cmd.value.trim(), args: args.value.trim().split(/\s+/).filter(Boolean) };
    if (env.value.trim()) body.env = env.value;
    try {
      if (a) await PATCH('/api/agents/' + a.id, body);
      else await POST('/api/agents', Object.assign(body, { name: name.value.trim() }));
      m.close(); done && done(); emit('agents');
    } catch (e) { toast(e.message, 'error'); }
  };
  const m = modal({
    title: a ? `${t('common.edit')} · ${a.name}` : t('agents.addCustom'),
    body: h('div.dialog-body.col',
      h('div.muted', t('agents.customDesc')),
      h('label.col', { style: { gap: '4px' } }, h('span.faint', t('agents.name')), name),
      h('label.col', { style: { gap: '4px' } }, h('span.faint', t('agents.command')), cmd),
      h('label.col', { style: { gap: '4px' } }, h('span.faint', t('agents.args')), args),
      h('label.col', { style: { gap: '4px' } }, h('span.faint', t('agents.env')), env)),
    foot: [h('button.btn', { on: { click: () => m.close() } }, t('common.cancel')), h('button.btn.primary', { on: { click: save } }, t('common.save'))],
  });
}

// ask for an extension's API keys / tokens (stored server-side, never sent back)
function askSecrets(x) {
  return new Promise(resolve => {
    const inputs = (x.secrets || []).map(s => ({ s, el: h('input.input.mono', { type: 'password', placeholder: s.set ? '••••••• (saved)' : (s.optional ? t('ext.optional') : ''), autocomplete: 'off' }) }));
    const m = modal({
      title: x.name, onClose: () => resolve(false),
      body: h('div.dialog-body.col', h('div.muted', t('ext.secretsDesc')), inputs.map(({ s, el }) => h('label.col', { style: { gap: '4px' } }, h('span.faint', `${s.label || s.key} (${s.key})`), el))),
      foot: [h('button.btn', { on: { click: () => m.close() } }, t('common.cancel')), h('button.btn.primary', { on: { click: async () => {
        const secrets = {}; for (const { s, el } of inputs) if (el.value.trim()) secrets[s.key] = el.value.trim();
        try { await PATCH('/api/extensions/' + x.id, { secrets }); resolve(true); m.overlay.remove(); } catch (e) { toast(e.message, 'error'); }
      } } }, t('common.save'))],
    });
  });
}

// add a custom MCP server (stdio command or http url)
function addExtension(done) {
  const name = h('input.input', { placeholder: 'my-server' });
  const kind = sel([{ value: 'stdio', label: 'stdio (command)' }, { value: 'http', label: 'HTTP (url)' }, { value: 'sse', label: 'SSE (url)' }], 'stdio', v => { cmdRow.classList.toggle('hidden', v !== 'stdio'); urlRow.classList.toggle('hidden', v === 'stdio'); });
  const cmd = h('input.input.mono', { placeholder: 'npx -y @scope/mcp-server --flag' });
  const url = h('input.input.mono', { placeholder: 'https://example.com/mcp' });
  const kv = h('textarea.input.mono', { rows: 3, placeholder: 'KEY=value  (env for stdio, headers for http)', style: { height: 'auto', padding: '8px' } });
  const cmdRow = h('label.col', { style: { gap: '4px' } }, h('span.faint', 'Command'), cmd);
  const urlRow = h('label.col.hidden', { style: { gap: '4px' } }, h('span.faint', 'URL'), url);
  const m = modal({
    title: t('ext.addCustom'),
    body: h('div.dialog-body.col', h('label.col', { style: { gap: '4px' } }, h('span.faint', t('agents.name')), name), kind, cmdRow, urlRow, h('label.col', { style: { gap: '4px' } }, h('span.faint', 'Env / headers'), kv)),
    foot: [h('button.btn', { on: { click: () => m.close() } }, t('common.cancel')), h('button.btn.primary', { on: { click: async () => {
      const transport = kind.value; const parts = cmd.value.trim().split(/\s+/).filter(Boolean);
      const body = { name: name.value.trim(), transport };
      if (transport === 'stdio') { body.command = parts[0]; body.args = parts.slice(1); body.env = kv.value; } else { body.url = url.value.trim(); body.headers = kv.value; }
      try { await POST('/api/extensions', body); m.close(); done && done(); } catch (e) { toast(e.message, 'error'); }
    } } }, t('common.save'))],
  });
}

export { copyText };
