// Native bridge: one place for device features. Uses Capacitor plugins when the UI runs
// inside the mobile app, and falls back to Web APIs in the browser / PWA.
// (Next step — the Capacitor app — only needs to install the plugins named below.)
const cap = () => (window.Capacitor && window.Capacitor.Plugins) || {};

// Haptic feedback — @capacitor/haptics, else navigator.vibrate
export function haptic(kind = 'light') {
  const H = cap().Haptics;
  try {
    if (H) {
      if (kind === 'error') return H.notification({ type: 'ERROR' });
      if (kind === 'permission') return H.notification({ type: 'WARNING' });
      if (kind === 'done') return H.notification({ type: 'SUCCESS' });
      return H.impact({ style: 'LIGHT' });
    }
    if (navigator.vibrate) navigator.vibrate(kind === 'permission' ? [60, 60, 60] : kind === 'error' ? [200] : [40]);
  } catch (_) {}
}

// Keep the screen on — @capacitor-community/keep-awake, else the Screen Wake Lock API
let lock = null;
export async function keepAwake(on) {
  const K = cap().KeepAwake;
  try {
    if (K) return on ? K.keepAwake() : K.allowSleep();
    if (on && !lock && 'wakeLock' in navigator) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
    else if (!on && lock) { const l = lock; lock = null; await l.release(); }
  } catch (_) { lock = null; }
}

// System notification — @capacitor/local-notifications, else the Notification API
let nid = 1;
export async function notify(title, body, onClick) {
  const LN = cap().LocalNotifications;
  try {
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
export async function requestNotifyPermission() {
  const LN = cap().LocalNotifications;
  if (LN) { const r = await LN.requestPermissions(); return r.display === 'granted'; }
  if (!('Notification' in window)) return false;
  return (await Notification.requestPermission()) === 'granted';
}

// Open a link outside the app — @capacitor/browser, else a new tab
export function openExternal(url) {
  const B = cap().Browser;
  if (B) return B.open({ url });
  window.open(url, '_blank', 'noopener');
}

// Android back button → close dialogs / go back in the hash router — @capacitor/app
export function onBackButton(fn) {
  const A = cap().App;
  if (A && A.addListener) A.addListener('backButton', fn);
}
