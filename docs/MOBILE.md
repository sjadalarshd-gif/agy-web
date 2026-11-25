# Mobile app — handoff for the next task

Goal: ship agy web as an installable Android (and later iOS) app, without forking the UI.

## What is already in place

| Requirement | Status | Where |
| --- | --- | --- |
| UI works from a different origin than the server | ✅ every request goes through `conn.base` + bearer token | `public/js/util.js` (`conn`, `api`, `apiUrl`, `wsUrl`, `setConnection`, `isNativeApp`) |
| Token auth for apps (no cookies) | ✅ `POST /api/auth/token {password}` → `{token}`; `Authorization: Bearer` for fetch, `?token=` for SSE / WebSocket / images | `server/index.js` |
| CORS for the app WebView | ✅ `capacitor://localhost`, `https://localhost`, `ionic://localhost` allowed by default (+ `--cors`) — bearer only, never cookies | `server/index.js` |
| First-run "Connect to server" screen | ✅ shown automatically in the native app and on any 401 | `openConnectDialog` in `public/js/dialogs.js` |
| Server switch / disconnect | ✅ Settings → Server | `public/js/dialogs.js` |
| Device features behind one bridge | ✅ haptics, keep-awake, local notifications, external links, Android back button — Capacitor plugin if present, Web API fallback | `public/js/native.js` |
| Self-contained web bundle | ✅ `npm run build:web` → `dist/` (public + vendor libs, ~1 MB, no CDN) | `scripts/build-web.js` |
| App icons | ✅ `public/icons/icon-1024.png` (source), 512/192 PNG, maskable | `public/icons/` |
| Responsive / touch UI, RTL, safe areas | ✅ | `public/css/app.css` |

## Recommended stack: Capacitor 7

The UI is plain ES modules; Capacitor wraps `dist/` in a native WebView with zero code changes.

```bash
mkdir mobile && cd mobile
npm init -y
npm i @capacitor/core @capacitor/android @capacitor/app @capacitor/haptics \
      @capacitor/local-notifications @capacitor/browser @capacitor/status-bar \
      @capacitor-community/keep-awake
npm i -D @capacitor/cli @capacitor/assets
```

`mobile/capacitor.config.json`:
```json
{
  "appId": "dev.agyweb.app",
  "appName": "agy web",
  "webDir": "../dist",
  "android": { "allowMixedContent": true },
  "server": { "androidScheme": "https", "cleartext": true },
  "plugins": {
    "StatusBar": { "style": "DARK", "backgroundColor": "#07080b" },
    "LocalNotifications": { "smallIcon": "ic_stat_icon", "iconColor": "#7c8cff" }
  }
}
```

```bash
(cd .. && npm run build:web)
npx cap add android
npx capacitor-assets generate --iconBackgroundColor '#07080b' --assetPath ../public/icons   # from icon-1024.png
npx cap sync android
npx cap open android          # or: cd android && ./gradlew assembleDebug
```

Notes:
- `cleartext` + `allowMixedContent` are needed for `http://` servers on the LAN / Termux. For production prefer HTTPS
  and add `android:networkSecurityConfig` limiting cleartext to private ranges.
- The app talks to **any** agy-web server: Termux on the same phone (`http://127.0.0.1:4097`), a PC on the LAN,
  or a remote server behind HTTPS.
- Keep the plugin names in sync with `public/js/native.js` (`Haptics`, `KeepAwake`, `LocalNotifications`, `Browser`, `App`).

## Suggested scope for the mobile task

1. Scaffold `mobile/` (above), build a debug APK, verify connect → sessions → streaming → permissions → terminal.
2. Store the token in secure storage (`@capacitor/preferences` or a Keystore plugin) instead of `localStorage`.
3. Saved servers list (home Termux, office PC, cloud) with quick switching.
4. Background notifications: SSE stops when the app is backgrounded — add server-side Web Push / FCM
   (`attention` events already exist server-side: `sessions.on('attention')`).
5. Share-target: "Share to agy" (text / files / screenshots → new prompt).
6. QR pairing: server prints a QR with `url + one-time token` (`agy-web pair`) → app scans it.
7. Optional: embed the server in the app on Android via Termux:API / nodejs-mobile for a fully local setup.
8. Release: signing config, Play Store listing, F-Droid metadata, CI (GitHub Actions) building the APK.

## Testing checklist

- [ ] Connect with wrong password → error shown, no crash; 10 failures → 429 message.
- [ ] Rotate / background / resume → SSE reconnects and resyncs (`hello` → `resync()`).
- [ ] Android back button closes dialogs → sidebar → panel → navigates back.
- [ ] Permission request while app is in background → local notification + haptic.
- [ ] Terminal over `wss://` with the token in the query string.
- [ ] RTL (Arabic) layout, small screens (360 px), keyboard overlap (`interactive-widget=resizes-content`).
