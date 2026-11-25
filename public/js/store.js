// Global client state, preferences and an event bus.
import { setLang } from './i18n.js';
import { applyTheme } from './themes.js';

const listeners = new Map();
export function on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); return () => listeners.get(ev).delete(fn); }
export function emit(ev, ...a) { const s = listeners.get(ev); if (s) for (const fn of [...s]) { try { fn(...a); } catch (e) { console.error(ev, e); } } }

const isTouch = matchMedia('(pointer: coarse)').matches;
export const DEFAULT_PREFS = {
  lang: (navigator.language || 'en').startsWith('ar') ? 'ar' : 'en',
  theme: 'agy', scheme: 'system', fontSize: 14, uiFont: '', codeFont: '',
  timeline: 'detailed', enterSend: !isTouch, followup: 'queue', terminalPlacement: 'side',
  notify: { done: true, perm: true, error: true }, sound: { done: true, perm: true, error: true }, desktop: false,
  wakeLock: true, vibrate: true, defaultAgent: '', agentDefaults: {}, agentFilter: '',
  keybinds: {}, defaultMode: '', defaultModel: '', panelWidth: '', sidebar: true, collapsed: {}, showArchived: false,
  lastProject: '',
};
function loadPrefs() {
  try { const p = JSON.parse(localStorage.getItem('agyweb.prefs') || '{}'); return Object.assign({}, DEFAULT_PREFS, p, { notify: Object.assign({}, DEFAULT_PREFS.notify, p.notify), sound: Object.assign({}, DEFAULT_PREFS.sound, p.sound) }); }
  catch (_) { return Object.assign({}, DEFAULT_PREFS); }
}

export const state = {
  prefs: loadPrefs(),
  boot: null, home: '',
  projects: [], sessions: [], sessionsLoaded: false,
  agents: [],               // ACP backends (agy, opencode, gemini, …) with status
  data: new Map(),          // sessionId -> reducer state
  activeId: null, activeProject: null,
  acp: 'starting', connected: false,
  terminals: [],
  panel: { open: false, tab: 'review' },
  search: '',
  drafts: {},               // sessionId -> text
  isTouch,
};

export function setPref(k, v) {
  state.prefs[k] = v;
  localStorage.setItem('agyweb.prefs', JSON.stringify(state.prefs));
  applyPrefs();
  emit('prefs', k, v);
}

export function applyPrefs() {
  const p = state.prefs;
  setLang(p.lang);
  applyTheme(p.theme, p.scheme);
  const r = document.documentElement.style;
  r.setProperty('--fs', (p.fontSize || 14) + 'px');
  if (p.uiFont) r.setProperty('--ui-font', `${p.uiFont}, ui-sans-serif, system-ui, sans-serif`); else r.removeProperty('--ui-font');
  if (p.codeFont) r.setProperty('--code-font', `${p.codeFont}, ui-monospace, monospace`); else r.removeProperty('--code-font');
  if (p.panelWidth) r.setProperty('--panel-w', p.panelWidth);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(state.prefs.theme, state.prefs.scheme));

export function activeSession() { return state.activeId ? state.data.get(state.activeId) : null; }
export function projectOf(cwd) { return state.projects.find(p => p.path === cwd); }

// ---- agents ----
export function agentInfo(id) { return state.agents.find(a => a.id === id) || { id: id || 'agy', name: id || 'agy', color: '#94a3b8' }; }
export function usableAgents() { return state.agents.filter(a => a.enabled && a.installed); }
export function defaultAgentId() {
  const u = usableAgents();
  const want = state.prefs.defaultAgent || (state.boot && state.boot.defaultAgent);
  return (u.find(a => a.id === want) || u[0] || { id: 'agy' }).id;
}
export function sessionAgent(id) {
  const s = state.data.get(id); if (s && s.agent) return s.agent;
  const m = state.sessions.find(x => x.id === id); return (m && m.agent) || 'agy';
}

// All known project directories: saved projects + cwd of any session.
export function allProjects() {
  const map = new Map();
  for (const p of state.projects) map.set(p.path, Object.assign({ saved: true }, p));
  for (const s of state.sessions) if (s.cwd && !map.has(s.cwd)) map.set(s.cwd, { path: s.cwd, name: s.cwd.split('/').pop() || s.cwd, saved: false });
  const last = {};
  for (const s of state.sessions) { const t = Date.parse(s.updatedAt) || 0; if (!last[s.cwd] || t > last[s.cwd]) last[s.cwd] = t; }
  return [...map.values()].sort((a, b) => Math.max(last[b.path] || 0, b.lastUsed || 0) - Math.max(last[a.path] || 0, a.lastUsed || 0));
}
