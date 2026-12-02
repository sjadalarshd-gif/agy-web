// Theme palettes. Each theme has dark + light variants mapped onto CSS variables.
const base = {
  dark: { success: '#3fb950', warning: '#d29922', danger: '#f85149', info: '#58a6ff' },
  light: { success: '#1a7f37', warning: '#9a6700', danger: '#cf222e', info: '#0969da' },
};
function mk(d, l) { return { dark: Object.assign({}, base.dark, d), light: Object.assign({}, base.light, l) }; }

export const THEMES = {
  agy: { name: 'Antigravity', ...mk(
    { 'bg-deep': '#090a10', bg: '#0f1018', raised: '#161823', hover: '#1e2130', active: '#26293d', border: '#232638', 'border-strong': '#343852', text: '#eef0f6', muted: '#9da3b8', faint: '#676d85', accent: '#8b7cff', 'accent-2': '#c084fc', 'accent-fg': '#0b0c12', user: '#1a1d2e' },
    { 'bg-deep': '#f3f2f8', bg: '#fbfafd', raised: '#ffffff', hover: '#f0eef7', active: '#e6e1f6', border: '#e6e3f0', 'border-strong': '#d3cde3', text: '#161522', muted: '#5c5970', faint: '#8a869e', accent: '#6d5dfc', 'accent-2': '#a855f7', 'accent-fg': '#ffffff', user: '#f1eefc' }) },
  opencode: { name: 'OpenCode', ...mk(
    { 'bg-deep': '#080808', bg: '#0e0e0e', raised: '#151515', hover: '#1c1c1c', active: '#262626', border: '#232323', 'border-strong': '#333', text: '#eeeeee', muted: '#a0a0a0', faint: '#6a6a6a', accent: '#fab283', 'accent-2': '#5c9cf5', 'accent-fg': '#111', user: '#181818' },
    { 'bg-deep': '#fafafa', bg: '#ffffff', raised: '#f7f7f7', hover: '#efefef', active: '#e6e6e6', border: '#e5e5e5', 'border-strong': '#d0d0d0', text: '#1a1a1a', muted: '#606060', faint: '#959595', accent: '#d0702a', 'accent-2': '#3b7dd8', 'accent-fg': '#fff', user: '#f3f3f3' }) },
  tokyonight: { name: 'Tokyo Night', ...mk(
    { 'bg-deep': '#13141c', bg: '#1a1b26', raised: '#1f2030', hover: '#24283b', active: '#2f3549', border: '#292e42', 'border-strong': '#3b4261', text: '#c0caf5', muted: '#9aa5ce', faint: '#565f89', accent: '#7aa2f7', 'accent-2': '#bb9af7', 'accent-fg': '#1a1b26', user: '#222436' },
    { 'bg-deep': '#e1e2e7', bg: '#e9e9ed', raised: '#f0f0f4', hover: '#dcdee5', active: '#d0d3de', border: '#c8cbd6', 'border-strong': '#a8aecb', text: '#3760bf', muted: '#6172b0', faint: '#8990b3', accent: '#2e7de9', 'accent-2': '#9854f1', 'accent-fg': '#fff', user: '#dfe3f5' }) },
  catppuccin: { name: 'Catppuccin', ...mk(
    { 'bg-deep': '#11111b', bg: '#1e1e2e', raised: '#232335', hover: '#2a2b3d', active: '#313244', border: '#313244', 'border-strong': '#45475a', text: '#cdd6f4', muted: '#a6adc8', faint: '#6c7086', accent: '#cba6f7', 'accent-2': '#89b4fa', 'accent-fg': '#1e1e2e', user: '#262637' },
    { 'bg-deep': '#dce0e8', bg: '#eff1f5', raised: '#e6e9ef', hover: '#dfe3ea', active: '#ccd0da', border: '#ccd0da', 'border-strong': '#bcc0cc', text: '#4c4f69', muted: '#6c6f85', faint: '#9ca0b0', accent: '#8839ef', 'accent-2': '#1e66f5', 'accent-fg': '#fff', user: '#e6e0f6' }) },
  dracula: { name: 'Dracula', ...mk(
    { 'bg-deep': '#191a21', bg: '#21222c', raised: '#282a36', hover: '#303241', active: '#3a3c4e', border: '#343746', 'border-strong': '#44475a', text: '#f8f8f2', muted: '#bfbfd0', faint: '#6272a4', accent: '#bd93f9', 'accent-2': '#ff79c6', 'accent-fg': '#21222c', user: '#2c2e3c' },
    { 'bg-deep': '#f0f0f4', bg: '#fbfbfd', raised: '#f4f4f8', hover: '#ebebf2', active: '#dfdfe9', border: '#e0e0ea', 'border-strong': '#c8c8d8', text: '#282a36', muted: '#55576a', faint: '#8a8ca4', accent: '#7c4dda', 'accent-2': '#d6409f', 'accent-fg': '#fff', user: '#efe9fb' }) },
  nord: { name: 'Nord', ...mk(
    { 'bg-deep': '#242933', bg: '#2e3440', raised: '#333a47', hover: '#3b4252', active: '#434c5e', border: '#3b4252', 'border-strong': '#4c566a', text: '#eceff4', muted: '#d8dee9', faint: '#7b88a1', accent: '#88c0d0', 'accent-2': '#81a1c1', 'accent-fg': '#2e3440', user: '#363d4b' },
    { 'bg-deep': '#e5e9f0', bg: '#eceff4', raised: '#f3f5f8', hover: '#e1e5ec', active: '#d8dee9', border: '#d8dee9', 'border-strong': '#c2c9d6', text: '#2e3440', muted: '#4c566a', faint: '#7b88a1', accent: '#5e81ac', 'accent-2': '#88c0d0', 'accent-fg': '#fff', user: '#e2e8f2' }) },
  gruvbox: { name: 'Gruvbox', ...mk(
    { 'bg-deep': '#1d2021', bg: '#282828', raised: '#2e2c2b', hover: '#32302f', active: '#3c3836', border: '#3c3836', 'border-strong': '#504945', text: '#ebdbb2', muted: '#d5c4a1', faint: '#928374', accent: '#fabd2f', 'accent-2': '#83a598', 'accent-fg': '#282828', user: '#32302f' },
    { 'bg-deep': '#f2e5bc', bg: '#fbf1c7', raised: '#f9f0c9', hover: '#f2e5bc', active: '#ebdbb2', border: '#ebdbb2', 'border-strong': '#d5c4a1', text: '#3c3836', muted: '#504945', faint: '#928374', accent: '#b57614', 'accent-2': '#076678', 'accent-fg': '#fff', user: '#f2e5bc' }) },
  github: { name: 'GitHub', ...mk(
    { 'bg-deep': '#010409', bg: '#0d1117', raised: '#151b23', hover: '#1c2128', active: '#262c36', border: '#21262d', 'border-strong': '#30363d', text: '#e6edf3', muted: '#9198a1', faint: '#6e7681', accent: '#4493f8', 'accent-2': '#a371f7', 'accent-fg': '#fff', user: '#161b22' },
    { 'bg-deep': '#f6f8fa', bg: '#ffffff', raised: '#f6f8fa', hover: '#eff2f5', active: '#e6eaef', border: '#d1d9e0', 'border-strong': '#c1c9d1', text: '#1f2328', muted: '#59636e', faint: '#818b98', accent: '#0969da', 'accent-2': '#8250df', 'accent-fg': '#fff', user: '#f0f6ff' }) },
  solarized: { name: 'Solarized', ...mk(
    { 'bg-deep': '#00212b', bg: '#002b36', raised: '#05313d', hover: '#073642', active: '#0b4150', border: '#073642', 'border-strong': '#174b58', text: '#eee8d5', muted: '#93a1a1', faint: '#657b83', accent: '#268bd2', 'accent-2': '#d33682', 'accent-fg': '#fff', user: '#073642' },
    { 'bg-deep': '#eee8d5', bg: '#fdf6e3', raised: '#f8f1dc', hover: '#eee8d5', active: '#e4dcc4', border: '#e4dcc4', 'border-strong': '#d3cbb3', text: '#073642', muted: '#586e75', faint: '#93a1a1', accent: '#268bd2', 'accent-2': '#d33682', 'accent-fg': '#fff', user: '#f2ead3' }) },
  amoled: { name: 'AMOLED', ...mk(
    { 'bg-deep': '#000000', bg: '#000000', raised: '#0a0a0a', hover: '#141414', active: '#1e1e1e', border: '#1a1a1a', 'border-strong': '#2a2a2a', text: '#f0f0f0', muted: '#a8a8a8', faint: '#666', accent: '#00e5a0', 'accent-2': '#3ea6ff', 'accent-fg': '#000', user: '#0f0f0f' },
    { 'bg-deep': '#ffffff', bg: '#ffffff', raised: '#fafafa', hover: '#f2f2f2', active: '#e8e8e8', border: '#e8e8e8', 'border-strong': '#d0d0d0', text: '#000', muted: '#555', faint: '#999', accent: '#00a676', 'accent-2': '#0a72d6', 'accent-fg': '#fff', user: '#f3f3f3' }) },
};

export function applyTheme(id, scheme) {
  const th = THEMES[id] || THEMES.agy;
  const dark = scheme === 'dark' || (scheme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  const pal = dark ? th.dark : th.light;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(pal)) root.style.setProperty('--' + k, v);
  root.dataset.scheme = dark ? 'dark' : 'light';
  const hl = document.getElementById('hljs-theme');
  if (hl) hl.href = dark ? '/vendor/hljs-dark.css' : '/vendor/hljs-light.css';
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = pal['bg-deep'];
  // Android app: colour the status / navigation bars like the theme
  try { if (window.AgyNative) window.AgyNative.setBars(pal['bg-deep'], dark); } catch (_) {}
  return dark;
}
