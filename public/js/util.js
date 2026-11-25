// Small DOM / API / formatting helpers shared by all UI modules.
import { nativeCopy, nativeSave } from './native.js';
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// h('div.cls#id', {attrs, on:{click}}, ...children)
export function h(tag, attrs, ...children) {
  let [name, ...rest] = tag.split(/(?=[.#])/);
  const el = document.createElement(name || 'div');
  for (const r of rest) { if (r[0] === '.') el.classList.add(r.slice(1)); else if (r[0] === '#') el.id = r.slice(1); }
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

// ---- icons (inline SVG, lucide-style) ----
const ICONS = {
  plus: 'M12 5v14M5 12h14',
  x: 'M18 6 6 18M6 6l12 12',
  menu: 'M4 6h16M4 12h16M4 18h16',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  settings: 'M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  send: 'M12 19V5M5 12l7-7 7 7',
  stop: 'M7 7h10v10H7z',
  folder: 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z',
  folderOpen: 'm6 14 1.5-2.9A2 2 0 0 1 9.2 10H20a2 2 0 0 1 1.9 2.5l-1.5 6A2 2 0 0 1 18.5 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.7.9l.8 1.2a2 2 0 0 0 1.7.9H18a2 2 0 0 1 2 2v2',
  file: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7zM14 2v4a2 2 0 0 0 2 2h4',
  terminal: 'm4 17 6-6-6-6M12 19h8',
  diff: 'M12 3v14M5 10h14M5 21h14',
  chevronRight: 'm9 18 6-6-6-6',
  chevronDown: 'm6 9 6 6 6-6',
  chevronLeft: 'm15 18-6-6 6-6',
  check: 'M20 6 9 17l-5-5',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  trash: 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  pin: 'M12 17v5M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V17h14v-1.8a2 2 0 0 0-1.1-1.8l-1.8-.9a2 2 0 0 1-1.1-1.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
  archive: 'M2 3h20v5H2zM4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4',
  more: 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  sidebar: 'M3 3h18v18H3zM9 3v18',
  panel: 'M3 3h18v18H3zM15 3v18',
  bolt: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  brain: 'M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18zM12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18z',
  globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',
  eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  tool: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z',
  paperclip: 'm21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5',
  image: 'M3 3h18v18H3zM9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM21 15l-5-5L5 21',
  undo: 'M3 7v6h6M21 17a9 9 0 0 0-15-6.7L3 13',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  share: 'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13',
  refresh: 'M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M8 16H3v5',
  shield: 'M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.7 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.5 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  arrowDown: 'M12 5v14M19 12l-7 7-7-7',
  arrowUp: 'M12 19V5M5 12l7-7 7 7',
  home: 'm3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10',
  keyboard: 'M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4',
  moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z',
  cpu: 'M4 4h16v16H4zM9 9h6v6H9zM9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3',
  sparkles: 'M9.9 15.5A2 2 0 0 0 8.5 14l-6.1-1.6a.5.5 0 0 1 0-1L8.5 9.9A2 2 0 0 0 9.9 8.5l1.6-6.1a.5.5 0 0 1 1 0l1.6 6.1a2 2 0 0 0 1.4 1.4l6.1 1.6a.5.5 0 0 1 0 1L15.5 14a2 2 0 0 0-1.4 1.4l-1.6 6.1a.5.5 0 0 1-1 0zM20 3v4M22 5h-4',
  git: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  external: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
  plug: 'M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  alert: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
  message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  play: 'm6 3 14 9-14 9z',
  hash: 'M4 9h16M4 15h16M10 3 8 21M16 3l-2 18',
  at: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8',
  layers: 'm12 2 10 5-10 5L2 7zM2 17l10 5 10-5M2 12l10 5 10-5',
  zap: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
};
export function icon(name, size = 16, cls = '') {
  const d = ICONS[name] || ICONS.info;
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('class', 'icon ' + cls);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.appendChild(p);
  return s;
}

// ---- API ----
// `conn.base` is empty when the UI is served by the agy-web server itself (browser / PWA).
// The mobile app (Capacitor WebView, different origin) stores the server URL + a bearer token.
export const conn = {
  base: (localStorage.getItem('agyweb.server') || '').replace(/\/+$/, ''),
  token: localStorage.getItem('agyweb.token') || '',
};
export const isNativeApp = !!window.AgyNative || !!(window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform())) || /^(capacitor|ionic):$/.test(location.protocol) || location.hostname === 'appassets.androidplatform.net';
export function setConnection(base, token) {
  conn.base = String(base || '').replace(/\/+$/, ''); conn.token = token || '';
  if (conn.base) localStorage.setItem('agyweb.server', conn.base); else localStorage.removeItem('agyweb.server');
  if (conn.token) localStorage.setItem('agyweb.token', conn.token); else localStorage.removeItem('agyweb.token');
}
// URL for things the browser loads itself (img src, links, EventSource): token goes in the query.
export function apiUrl(path, withToken = true) {
  let u = conn.base + path;
  if (withToken && conn.token) u += (u.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(conn.token);
  return u;
}
export function wsUrl(path) {
  const base = conn.base || location.origin;
  return base.replace(/^http/, 'ws') + path + (conn.token ? (path.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(conn.token) : '');
}
export async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  if (conn.token) opts.headers.Authorization = 'Bearer ' + conn.token;
  const r = await fetch(conn.base + url, opts);
  if (r.status === 401) {
    if (conn.base || isNativeApp) window.dispatchEvent(new CustomEvent('agyweb:unauthorized'));
    else location.reload();
    throw new Error('unauthorized');
  }
  let data; const txt = await r.text();
  try { data = txt ? JSON.parse(txt) : {}; } catch (_) { data = { error: txt }; }
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data;
}
export const GET = u => api('GET', u);
export const POST = (u, b) => api('POST', u, b || {});
export const PATCH = (u, b) => api('PATCH', u, b || {});
export const PUT = (u, b) => api('PUT', u, b || {});
export const DEL = u => api('DELETE', u);
export const q = obj => Object.entries(obj).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');

// ---- toasts ----
export function toast(msg, kind = 'info', ms = 3500) {
  let box = $('#toasts');
  if (!box) { box = h('div#toasts'); document.body.appendChild(box); }
  const t = h('div.toast.' + kind, icon(kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'info', 16), h('span', msg));
  box.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

// ---- formatting ----
export function relTime(ts, lang) {
  const t = typeof ts === 'number' ? ts : Date.parse(ts);
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  const ar = lang === 'ar';
  if (s < 45) return ar ? 'الآن' : 'now';
  const m = Math.round(s / 60); if (m < 60) return ar ? `${m} د` : `${m}m`;
  const hh = Math.round(m / 60); if (hh < 24) return ar ? `${hh} س` : `${hh}h`;
  const d = Math.round(hh / 24); if (d < 30) return ar ? `${d} ي` : `${d}d`;
  return new Date(t).toLocaleDateString();
}
export function fmtNum(n) { n = n || 0; if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M'; if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k'; return String(n); }
export function fmtDur(ms) { if (!ms && ms !== 0) return ''; const s = ms / 1000; if (s < 60) return s.toFixed(1) + 's'; const m = Math.floor(s / 60); return m + 'm ' + Math.round(s % 60) + 's'; }
export function fmtSize(b) { if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; return (b / 1048576).toFixed(1) + ' MB'; }
export function basename(p) { return String(p || '').replace(/\/+$/, '').split('/').pop() || p; }
export function shortPath(p, home) { if (home && p && p.startsWith(home)) return '~' + p.slice(home.length); return p; }
export function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function copyText(t) {
  if (nativeCopy(t)) return Promise.resolve();
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
  const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } }); ta.value = t; document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); } finally { ta.remove(); }
  return Promise.resolve();
}
export function download(name, text, type = 'text/plain') {
  if (nativeSave(name, text, type)) return;
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
export function hashColor(s) { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${x % 360} 55% 52%)`; }

const EXT_LANG = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', rs: 'rust', go: 'go', java: 'java', kt: 'kotlin', kts: 'kotlin', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', cs: 'csharp', php: 'php', sh: 'bash', bash: 'bash', zsh: 'bash', json: 'json', yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', md: 'markdown', html: 'xml', xml: 'xml', vue: 'xml', svg: 'xml', css: 'css', scss: 'scss', less: 'less', sql: 'sql', dart: 'dart', swift: 'swift', lua: 'lua', r: 'r', pl: 'perl', gradle: 'gradle', dockerfile: 'dockerfile', makefile: 'makefile' };
export function langOf(p) { const b = basename(p).toLowerCase(); if (b === 'dockerfile') return 'dockerfile'; if (b === 'makefile') return 'makefile'; const e = b.includes('.') ? b.split('.').pop() : ''; return EXT_LANG[e] || ''; }

// Small LRU cache: streaming re-renders the same finished code blocks many times.
const hlCache = new Map();
const HL_MAX = 400;
export function highlight(code, lang) {
  const cacheable = code.length > 40 && code.length < 200000;
  const key = cacheable ? (lang || '') + '\u0000' + code : null;
  if (key && hlCache.has(key)) { const v = hlCache.get(key); hlCache.delete(key); hlCache.set(key, v); return v; }
  let out = null;
  try {
    if (window.hljs) {
      if (lang && hljs.getLanguage(lang)) out = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
      else if (code.length < 20000) out = hljs.highlightAuto(code).value;
    }
  } catch (_) {}
  if (out === null) out = escapeHtml(code);
  if (key) { hlCache.set(key, out); if (hlCache.size > HL_MAX) hlCache.delete(hlCache.keys().next().value); }
  return out;
}

// ---- markdown ----
let mdReady = false;
function setupMarked() {
  if (mdReady || !window.marked) return;
  mdReady = true;
  const renderer = new marked.Renderer();
  renderer.code = function (token) {
    const code = typeof token === 'object' ? token.text : token;
    const lang = (typeof token === 'object' ? token.lang : arguments[1]) || '';
    const l = (lang || '').split(/\s/)[0];
    const preview = /^(html|svg)$/i.test(l) && /<(html|body|div|svg|!doctype|style|canvas|main|section)\b/i.test(code) ? '<button class="code-copy code-preview" type="button">Preview</button>' : '';
    return `<div class="code-block"><div class="code-head"><span>${escapeHtml(l || 'text')}</span><span>${preview}<button class="code-copy" type="button">Copy</button></span></div><pre><code class="hljs language-${escapeHtml(l)}">${highlight(code, l)}</code></pre></div>`;
  };
  renderer.link = function (token) {
    const href = typeof token === 'object' ? token.href : token;
    const text = typeof token === 'object' ? this.parser.parseInline(token.tokens) : arguments[2];
    const safe = escapeHtml(href || '');
    if (/^file:\/\//.test(href) || /^\//.test(href)) return `<a href="#" class="file-link" data-path="${safe}">${text}</a>`;
    return `<a href="${safe}" target="_blank" rel="noopener">${text}</a>`;
  };
  marked.use({ renderer, gfm: true, breaks: false });
}
export function renderMarkdown(text) {
  setupMarked();
  if (!window.marked) return escapeHtml(text).replace(/\n/g, '<br>');
  const html = marked.parse(text || '');
  return window.DOMPurify ? DOMPurify.sanitize(html, { ADD_ATTR: ['target', 'data-path'] }) : html;
}

// ---- diff rendering ----
export function diffLines(before, after) {
  if (!window.Diff) return [];
  const parts = Diff.diffLines(before || '', after || '');
  const rows = []; let a = 1, b = 1;
  for (const p of parts) {
    const lines = p.value.replace(/\n$/, '').split('\n');
    for (const l of lines) {
      if (p.added) rows.push({ t: '+', n2: b++, text: l });
      else if (p.removed) rows.push({ t: '-', n1: a++, text: l });
      else rows.push({ t: ' ', n1: a++, n2: b++, text: l });
    }
  }
  return rows;
}
export function diffStats(before, after) {
  let add = 0, del = 0;
  for (const r of diffLines(before, after)) { if (r.t === '+') add++; else if (r.t === '-') del++; }
  return { add, del };
}
export function renderDiff(before, after, path, opts = {}) {
  const rows = diffLines(before, after);
  const ctx = opts.context ?? 3;
  const keep = new Array(rows.length).fill(false);
  rows.forEach((r, i) => { if (r.t !== ' ') for (let k = Math.max(0, i - ctx); k <= Math.min(rows.length - 1, i + ctx); k++) keep[k] = true; });
  const lang = langOf(path || '');
  const table = h('div.diff');
  let skipped = 0;
  const flushSkip = () => { if (skipped) { table.appendChild(h('div.diff-row.skip', h('span.ln'), h('span.ln'), h('span.code', `⋯ ${skipped} unchanged`))); skipped = 0; } };
  rows.forEach((r, i) => {
    if (!keep[i] && !opts.full) { skipped++; return; }
    flushSkip();
    const code = h('span.code'); code.innerHTML = highlight(r.text, lang) || '&nbsp;';
    table.appendChild(h('div.diff-row' + (r.t === '+' ? '.add' : r.t === '-' ? '.del' : ''), h('span.ln', r.n1 || ''), h('span.ln', r.n2 || ''), h('span.sign', r.t), code));
  });
  flushSkip();
  if (!rows.length) table.appendChild(h('div.muted.pad', 'No changes'));
  return table;
}

export function fileToBase64(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
}
export function fileToText(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsText(file); });
}

// ACP session config options may be flat ({value,name}) or grouped ({group,name,options:[…]}).
export function cfgOptions(o) {
  const out = [];
  for (const x of (o && o.options) || []) {
    if (x && Array.isArray(x.options)) for (const y of x.options) out.push(Object.assign({ group: x.name || x.group }, y));
    else if (x) out.push(x);
  }
  return out;
}

// "anthropic/Claude Opus 4.7" → "Claude Opus 4.7" (the provider is shown as a group / elsewhere)
export function displayName(name) { return String(name || '').replace(/^[\w.-]+\//, ''); }
