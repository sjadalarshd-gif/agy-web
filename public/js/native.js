// Native bridge: one place for device features.
//  1. Kotlin Android app  → window.AgyNative (@JavascriptInterface, see mobile/android)
//  2. Capacitor app       → window.Capacitor.Plugins
//  3. Browser / PWA       → Web APIs
const cap = () => (window.Capacitor && window.Capacitor.Plugins) || {};
const K = () => window.AgyNative || null;
export const hasKotlin = () => !!window.AgyNative;

// Haptic feedback
export function haptic(kind = 'light') {
  try {
    if (K()) return K().haptic(kind);
    const H = cap().Haptics;
    if (H) {
      if (kind === 'error') return H.notification({ type: 'ERROR' });
      if (kind === 'permission') return H.notification({ type: 'WARNING' });
      if (kind === 'done') return H.notification({ type: 'SUCCESS' });
      return H.impact({ style: 'LIGHT' });
    }
    if (navigator.vibrate) navigator.vibrate(kind === 'permission' ? [60, 60, 60] : kind === 'error' ? [200] : [40]);
  } catch (_) {}
}

// Keep the screen on
let lock = null;
export async function keepAwake(on) {
  try {
    if (K()) return K().keepAwake(!!on);
    const KA = cap().KeepAwake;
    if (KA) return on ? KA.keepAwake() : KA.allowSleep();
    if (on && !lock && 'wakeLock' in navigator) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
    else if (!on && lock) { const l = lock; lock = null; await l.release(); }
  } catch (_) { lock = null; }
}

// System notification (tap → opens the session)
let nid = 1;
const clickHandlers = new Map();
window.__agyNotificationClick = (key) => { const fn = clickHandlers.get(String(key)); if (fn) fn(); };
export async function notify(title, body, onClick, key) {
  try {
    if (K()) { key = String(key || nid++); if (onClick) clickHandlers.set(key, onClick); return K().notify(title, body, key); }
    const LN = cap().LocalNotifications;
    if (LN) {
      const perm = await LN.checkPermissions();
      if (perm.display !== 'granted') { const r = await LN.requestPermissions(); if (r.display !== 'granted') return false; }
      await LN.schedule({ notifications: [{ id: nid++, title, body }] });
      return true;
    }
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    const n = new Notification(title, { body, icon: 'icons/icon.svg', tag: title + body });
    n.onclick = () => { window.focus(); onClick && onClick(); n.close(); };
    return true;
  } catch (_) { return false; }
}

// Android 13+ asks at runtime; the Kotlin side answers through window.__agyPermResult
let permWaiter = null;
window.__agyPermResult = (granted) => { if (permWaiter) { permWaiter(!!granted); permWaiter = null; } };
export async function requestNotifyPermission() {
  if (K()) {
    if (K().hasNotifyPermission()) return true;
    return new Promise(res => { permWaiter = res; K().requestNotifyPermission(); setTimeout(() => { if (permWaiter === res) { permWaiter = null; res(K().hasNotifyPermission()); } }, 60000); });
  }
  const LN = cap().LocalNotifications;
  if (LN) { const r = await LN.requestPermissions(); return r.display === 'granted'; }
  if (!('Notification' in window)) return false;
  return (await Notification.requestPermission()) === 'granted';
}

// Open a link outside the app
export function openExternal(url) {
  if (K()) return K().openExternal(url);
  const B = cap().Browser;
  if (B) return B.open({ url });
  window.open(url, '_blank', 'noopener');
}

// Clipboard (WebView's async clipboard can be unreliable)
export function nativeCopy(text) { if (K()) { K().copy(String(text)); return true; } return false; }

// Save a file (export): Android "Save as…" document picker
export function nativeSave(name, text, mime) { if (K()) { K().saveFile(name, text, mime || 'text/plain'); return true; } return false; }

// Android back button → handler returns true when it consumed the press
export function onBackButton(fn) {
  window.__agyBack = () => { try { return !!fn(); } catch (_) { return false; } };
  const A = cap().App;
  if (A && A.addListener) A.addListener('backButton', () => { if (!fn()) A.exitApp && A.exitApp(); });
}

// Start / query the agy-web server in Termux on the same phone (Kotlin app only)
export function termuxStart() { return K() ? K().startTermuxServer() : 'unsupported'; }
export const appInfo = () => { try { return K() ? JSON.parse(K().info()) : null; } catch (_) { return null; } };
