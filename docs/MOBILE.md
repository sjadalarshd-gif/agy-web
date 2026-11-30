# agy web — Android app (Kotlin)

A native Kotlin app (`android/`) that hosts the agy-web UI and adds device features.
No Capacitor / no Node at runtime: the web UI is bundled into the APK and talks to any agy-web server.

```
┌──────────── Android app (dev.agyweb.app) ────────────┐
│ MainActivity (WebView)                               │        HTTP + SSE + WS
│   https://appassets.androidplatform.net/  ◄─ assets/www (bundled UI)  ───────►  agy-web server
│   window.AgyNative ◄─ AgyBridge.kt (haptics, notifications,             (Termux on this phone,
│                        keep-awake, clipboard, save-as, Termux start)      a PC on the LAN, a cloud
└──────────────────────────────────────────────────────┘                    server behind HTTPS)
```

## Build

Requirements on Termux (already present on the dev phone): `openjdk-21`, `aapt2`, Android SDK at
`~/tools/android-sdk` (platform 35, build-tools 35), Node.js.

```bash
cd android
bash ./gradlew assembleRelease     # → app/build/outputs/apk/release/app-release.apk
bash ./gradlew assembleDebug       # → app-debug.apk (id dev.agyweb.app.debug, installs side by side)
```

- `preBuild` runs `node scripts/build-web.js android/app/src/main/assets/www`, so the APK always contains the current UI.
- On Termux, `~/.gradle/gradle.properties` sets `android.aapt2FromMavenOverride` to Termux's native `aarch64` `aapt2`.
  On desktop Linux/macOS and CI, `android/gradle.properties` works out of the box (just set `sdk.dir` in `local.properties` or `ANDROID_HOME`).
- Release signing: `android/keystore.properties` (git-ignored) → `~/.agyweb-keys/agyweb-release.jks`. **Back up that keystore** —
  updates must be signed with the same key. Without it the build falls back to the debug key.

## Use

1. Install the APK (tap it in Files / Downloads, allow "install unknown apps").
2. First launch shows **Connect to agy-web server**:
   - same phone: tap **Start server in Termux** (asks once for the "Run commands in Termux" permission), then enter the password, or
   - run `agy-web app` in Termux — it starts the server and opens the app already signed in (`agyweb://connect?url=…&key=…`), or
   - any other server: its URL (e.g. `http://192.168.1.20:4097`, `https://agy.example.com`) + password.
3. Settings → Server → *Change* to switch servers; *Disconnect* to forget the token.

## Native features (`public/js/native.js` → `AgyBridge.kt`)

| Feature | Android implementation |
| --- | --- |
| Notifications for finished turns, permission requests, errors (tap → opens the session) | `NotificationCompat`, channel "Agents", POST_NOTIFICATIONS runtime permission on 13+ |
| Haptics | `VibrationEffect` patterns per event |
| Keep screen on while agents work | `FLAG_KEEP_SCREEN_ON` |
| Status / navigation bar colours follow the theme | `themes.js` → `setBars()` |
| Back button closes dialogs → sidebar → panel → navigates back; else app goes to background (keeps running) | `OnBackPressedCallback` → `window.__agyBack()` |
| Export (Markdown / JSON) | Storage Access Framework "Save as…" |
| Copy | `ClipboardManager` |
| Attachments | WebView file chooser |
| Share text from any app → composer | `ACTION_SEND` intent filter → `window.__agyShare()` |
| Start agy-web in Termux | `com.termux.RUN_COMMAND` (needs `allow-external-apps = true` in `~/.termux/termux.properties`) |
| Keyboard / cutouts / gesture bar | edge-to-edge with window-insets padding |

Security: the WebView only loads the bundled UI; any other URL opens in the external browser. File access from the
WebView is disabled. The server token is stored in the WebView's localStorage for the bundled origin only.

## Roadmap

- Background delivery when the app is closed: Web Push / FCM from the server's `attention` events, or a foreground service holding the SSE stream.
- Saved servers list + QR pairing (`agy-web pair`).
- Token in Android Keystore (EncryptedSharedPreferences) instead of localStorage.
- Share files / screenshots (not only text) into a prompt.
- CI: GitHub Actions building and signing the APK; F-Droid / Play Store metadata.
