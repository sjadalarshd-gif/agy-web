// Command / keybinding registry (used by the command palette, shortcuts and settings).
import { state, setPref } from './store.js';

export const commands = new Map(); // id -> {id, title, group, keys, run, when, icon}
export function register(cmd) { commands.set(cmd.id, cmd); }
export function run(id, ...a) { const c = commands.get(id); if (c && (!c.when || c.when())) return c.run(...a); }

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
export function keysFor(id) {
  const o = state.prefs.keybinds || {};
  if (id in o) return o[id];
  const c = commands.get(id); return c ? (c.keys || '') : '';
}
export function setKeys(id, keys) { const kb = Object.assign({}, state.prefs.keybinds); kb[id] = keys; setPref('keybinds', kb); }
export function resetKeys() { setPref('keybinds', {}); }

export function eventToKeys(e) {
  const k = e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return '';
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push('mod');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey) parts.push('shift');
  let key = k.length === 1 ? k.toLowerCase() : k.toLowerCase();
  if (e.code && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3).toLowerCase();
  if (e.code && /^Digit\d$/.test(e.code)) key = e.code.slice(5);
  if (key === ' ') key = 'space';
  if (e.code === 'Backquote') key = '`';
  if (e.code === 'Period') key = '.';
  if (e.code === 'Comma') key = ',';
  if (e.code === 'Slash') key = '/';
  parts.push(key);
  return parts.join('+');
}
export function prettyKeys(keys) {
  if (!keys) return '';
  return keys.split('+').map(p => ({ mod: isMac ? '⌘' : 'Ctrl', alt: isMac ? '⌥' : 'Alt', shift: '⇧', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: '↵', escape: 'Esc', space: 'Space' }[p] || p.toUpperCase())).join(isMac ? '' : '+');
}

export function installShortcuts() {
  document.addEventListener('keydown', e => {
    if (document.querySelector('.capture-keys')) return;
    const combo = eventToKeys(e);
    if (!combo) return;
    const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    for (const c of commands.values()) {
      const k = keysFor(c.id);
      if (!k || k !== combo) continue;
      if (inField && !combo.includes('mod') && !combo.includes('alt')) continue;
      if (c.when && !c.when()) continue;
      e.preventDefault(); e.stopPropagation();
      c.run();
      return;
    }
  }, true);
}
