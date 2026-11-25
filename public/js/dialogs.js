// Dialogs: modal, confirm, prompt, context menu, lightbox, command palette,
// model picker, project opener, file finder, settings, shortcuts.
import { h, icon, $, GET, POST, PATCH, q, toast, basename, shortPath, hashColor, debounce, copyText } from './util.js';
import { t, LANGS, getLang } from './i18n.js';
import { state, setPref, emit, allProjects } from './store.js';
import { THEMES } from './themes.js';
import { commands, keysFor, prettyKeys, setKeys, resetKeys, eventToKeys, run } from './keys.js';

// ---------- base modal ----------
export function modal({ title, body, foot, wide, onClose, cls }) {
  const close = () => { ov.remove(); document.removeEventListener('keydown', esc, true); onClose && onClose(); };
  const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const dlg = h('div.dialog' + (wide ? '.wide' : '') + (cls ? '.' + cls : ''),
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
  const m = modal({ body: h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 } }, input, list), wide, cls: 'picker' });
  m.el.style.height = wide ? '' : 'min(560px, 76vh)';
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
  const items = models.map(m => ({ label: m.name, hint: m.modelId, group: /claude/i.test(m.modelId) ? 'Anthropic' : /gpt/i.test(m.modelId) ? 'OpenAI' : 'Google', id: m.modelId, family: fam(m) }));
  picker({
    placeholder: t('model.search'), items, groups: true,
    render: (it) => h('div.pal-item', icon(it.id === cur ? 'check' : 'cpu', 16), h('span.lbl', it.label), h('span.hint.mono', it.id)),
    onPick: it => onPick(it.id),
  });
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
    title: t('project.open'),
    body: h('div.dialog-body.col',
      recent.length ? h('div', h('div.section-title', t('project.recent')), h('div.cards', recent.map(p => h('div.card', { on: { click: () => pick(p.path) } }, h('div.avatar', { style: { background: hashColor(p.path) } }, (p.name || '?')[0]), h('div.grow', h('div.ellipsis', { style: { fontWeight: 600 } }, p.name), h('div.faint.ellipsis.mono', { style: { fontSize: '11px' } }, shortPath(p.path, state.home))))))) : null,
      h('div.section-title', { style: { marginTop: '8px' } }, t('project.choose')),
      h('div.row', pathInput, h('button.icon-btn', { title: t('files.hidden'), on: { click: e => { hidden = !hidden; e.currentTarget.classList.toggle('active', hidden); load(cur); } } }, icon('eye')),
        h('button.icon-btn', { title: t('project.createFolder'), on: { click: async () => { const n = await promptDialog(t('project.createFolder'), '', { placeholder: 'my-app' }); if (n) { try { await POST('/api/fs/mkdir', { path: cur + '/' + n }); load(cur + '/' + n); } catch (e) { toast(e.message, 'error'); } } } } }, icon('plus'))),
      list),
    foot: [h('button.btn', { on: { click: () => m.close() } }, t('common.cancel')), h('button.btn.primary', { on: { click: () => pick(cur) } }, icon('folderOpen', 15), t('project.select'))],
    wide: false,
  });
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
    ['shortcuts', 'keyboard', t('settings.shortcuts')], ['agent', 'sparkles', t('settings.agent')], ['extensions', 'plug', t('settings.extensions')],
    ['server', 'cpu', t('settings.server')], ['about', 'info', t('settings.about')],
  ];
  const show = (id) => {
    nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.id === id));
    body.innerHTML = '';
    (PAGES[id] || PAGES.general)(body);
  };
  for (const [id, ic, label] of pages) nav.appendChild(h('button', { 'data-id': id, on: { click: () => show(id) } }, icon(ic, 15), label));
  modal({ title: t('settings.title'), wide: true, body: h('div.settings', nav, body) });
  show(page);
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
        if (v && 'Notification' in window && Notification.permission !== 'granted') { const r = await Notification.requestPermission(); if (r !== 'granted') { toast('Notification permission denied', 'error'); v = false; } }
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
  agent(el) {
    const p = state.prefs;
    const s = [...state.data.values()].find(x => x.models);
    const models = (s && s.models.availableModels) || [];
    const modes = (s && s.modes && s.modes.availableModes) || [{ id: 'default', name: 'Default' }, { id: 'accept-edits', name: 'Accept edits' }, { id: 'auto', name: 'Auto' }, { id: 'plan', name: 'Plan' }];
    el.append(h('h2', t('settings.agent')),
      settingRow(t('settings.defaultModel'), models.length ? '' : 'Open any session once to load the model list', sel([{ value: '', label: t('common.default') }].concat(models.map(m => ({ value: m.modelId, label: m.name }))), p.defaultModel, v => setPref('defaultModel', v))),
      settingRow(t('settings.defaultMode'), '', sel([{ value: '', label: t('common.default') }].concat(modes.map(m => ({ value: m.id, label: m.name }))), p.defaultMode, v => setPref('defaultMode', v))),
      settingRow(t('settings.autoApprove'), 'Like `agy --dangerously-skip-permissions` — use with care', sw(!!(state.boot && state.boot.settings && state.boot.settings.autoApprove), async v => { await PATCH('/api/settings', { autoApprove: v }); state.boot.settings.autoApprove = v; })),
    );
    if (s && s.tier) el.append(settingRow('Plan', '', h('span.pill.on', s.tier.name || s.tier.id)));
  },
  async extensions(el) {
    el.append(h('h2', t('settings.extensions')), h('div.muted', t('common.loading')));
    const info = await GET('/api/info').catch(e => ({ error: e.message }));
    el.innerHTML = '';
    el.append(h('h2', t('settings.extensions')));
    // MCP
    const mcpOut = h('pre.block', info.mcp || '');
    const mcpCmd = h('input.input.mono', { placeholder: 'add my-server npx -y @scope/server   |   remove my-server   |   enable x' });
    el.append(h('div.section-title', 'MCP servers'), mcpOut,
      h('div.row', { style: { marginTop: '8px' } }, mcpCmd, h('button.btn', { on: { click: async () => {
        const args = mcpCmd.value.trim().match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
        if (!args.length) return;
        const r = await POST('/api/agy/mcp', { args: args.map(a => a.replace(/^["']|["']$/g, '')) }).catch(e => ({ output: e.message }));
        toast(r.code ? 'agy mcp failed' : 'Done', r.code ? 'error' : 'success');
        const i2 = await GET('/api/info?force=1'); mcpOut.textContent = (r.output || '') + '\n\n' + i2.mcp;
      } } }, 'agy mcp')));
    // Plugins
    const plOut = h('pre.block', info.plugins || '');
    const plCmd = h('input.input.mono', { placeholder: 'install <source>   |   uninstall <name>   |   enable <name>' });
    el.append(h('div.section-title', { style: { marginTop: '18px' } }, 'Plugins'), plOut,
      h('div.row', { style: { marginTop: '8px' } }, plCmd, h('button.btn', { on: { click: async () => {
        const args = plCmd.value.trim().split(/\s+/).filter(Boolean); if (!args.length) return;
        const r = await POST('/api/agy/plugin', { args }).catch(e => ({ output: e.message }));
        plOut.textContent = r.output || '';
      } } }, 'agy plugin')));
    // Skills
    el.append(h('div.section-title', { style: { marginTop: '18px' } }, `Skills (${(info.skills || []).length})`),
      h('div.list-rows', (info.skills || []).map(sk => h('div.list-row', { style: { cursor: 'default', alignItems: 'flex-start' } }, icon('sparkles', 15),
        h('div.grow', h('div', h('b.mono', sk.name), ' ', h('span.pill', { style: { height: '20px', fontSize: '11px' } }, sk.scope)), h('div.muted', { style: { fontSize: '12px', marginTop: '3px' } }, sk.description))))));
  },
  async server(el) {
    el.append(h('h2', t('settings.server')), h('div.muted', t('common.loading')));
    const info = await GET('/api/info?force=1').catch(e => ({ error: e.message }));
    el.innerHTML = '';
    const a = info.acp || {};
    el.append(h('h2', t('settings.server')),
      settingRow('agy ACP', a.agentInfo ? `${a.agentInfo.name} ${a.agentInfo.version}` : '', h('div.row', h('span.dot.' + (a.status === 'ready' ? 'ok' : a.status === 'starting' ? 'warn' : 'err')), h('span', a.status), h('button.btn.sm', { on: { click: async () => { await POST('/api/acp/restart'); toast('Restarting agy…'); } } }, icon('refresh', 13), t('common.restart')))),
      settingRow('agy CLI', '', h('span.mono', info.agyVersion || '?')),
      settingRow('agy-web', '', h('span.mono', info.version)),
      settingRow('Address', '', h('span.mono', `http://${info.hostname}:${info.port}`)),
      settingRow('Node.js', '', h('span.mono', info.node)),
      settingRow('agy data', '', h('span.mono', shortPath(info.agyDir, info.home))),
      settingRow('agy-web data', '', h('span.mono', shortPath(info.dataDir, info.home))),
      settingRow('Session', state.boot && state.boot.auth ? 'Password protected' : 'No auth', h('a.btn.sm', { href: '/api/logout' }, icon('logout', 13), 'Log out')),
      h('div.section-title', { style: { marginTop: '18px' } }, 'Agent capabilities'), h('pre.block', JSON.stringify(a.capabilities || {}, null, 2)),
      h('div.section-title', { style: { marginTop: '18px' } }, 'agy settings.json'), h('pre.block', JSON.stringify(info.agySettings || {}, null, 2)),
      a.stderr ? [h('div.section-title', { style: { marginTop: '18px' } }, 'agy stderr'), h('pre.block', a.stderr)] : null,
    );
  },
  about(el) {
    el.append(h('h2', t('settings.about')),
      h('div.hero', { style: { alignItems: 'flex-start', textAlign: 'start' } },
        h('div.row', h('div.logo-mark', { style: { width: '44px', height: '44px', fontSize: '20px', borderRadius: '13px' } }, 'A'), h('div', h('div', { style: { fontWeight: 700, fontSize: '18px' } }, 'agy web'), h('div.muted', t('app.tagline'))))),
      h('p.muted', { style: { lineHeight: 1.6 } }, 'An opencode-serve style web interface for the Antigravity CLI. It drives `agy acp` (Agent Client Protocol) and adds sessions, projects, review & diffs, a file browser, terminals, a command palette, themes and notifications.'),
      h('p.muted', 'Built with marked, DOMPurify, highlight.js, xterm.js, jsdiff and ws.'));
  },
};

export { copyText };
