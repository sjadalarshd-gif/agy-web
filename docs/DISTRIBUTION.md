# Distribution Channels

## 1. npm (`agy-web`)

- **Package availability:** Verified `agy-web` is currently unclaimed (`404` on `registry.npmjs.org/agy-web`).
- **Tarball audit:** `npm pack --dry-run` packs 40 files (`573.9 kB` compressed, `956.9 kB` unpacked) using `package.json` `"files"`. Excludes `node_modules/`, `android/`, `assets/`, `dist/`, `.github/`, and local secrets.
- **Publish steps (when ready & approved):**
  ```bash
  npm login
  npm pack --dry-run
  npm publish --access public
  ```
- **User installation after publish:**
  ```bash
  npm install -g agy-web
  agy-web start
  ```

---

## 2. GitHub Container Registry (`ghcr.io/sjadalarshd-gif/agy-web`)

- **Dockerfile & Compose:** Uses `node:22-bookworm-slim` (supports both `linux/amd64` and `linux/arm64`), runs as unprivileged `node` user, includes `python3` (for `pty-bridge.py`), `git`, and configurable `AGENTS` build arg (`opencode-ai` by default).
- **Persistent volumes:** `/home/node` (agent auth + `$AGY_WEB_DATA`) and `/workspace` (projects).
- **Workflow:** `.github/workflows/ghcr.yml` is configured for **manual `workflow_dispatch` only** with least-privilege permissions (`contents: read`, `packages: write`) and multi-arch build (`linux/amd64,linux/arm64`).
- **Publish steps (when ready & approved):** Open **Actions → Publish Docker to GHCR → Run workflow** and specify the tag (e.g. `2.0.0`).
- **User usage after publish:**
  ```bash
  docker run -d -p 127.0.0.1:4097:4097 \
    -e AGY_WEB_PASSWORD=change-me \
    -v agyweb-home:/home/node \
    -v "$PWD:/workspace" \
    ghcr.io/sjadalarshd-gif/agy-web:2.0.0
  ```

---

## 3. Obtainium (Android Direct Updates)

`agy-web` is **fully compatible** with [Obtainium](https://obtainium.imranr.dev/) out of the box via GitHub Releases:
- **Source URL:** `https://github.com/sjadalarshd-gif/agy-web`
- **Release Asset:** `agy-web-2.0.0.apk` (matches `*.apk` filter automatically)
- **Version tracking:** SemVer Git tags (`v2.0.0`) + `versionCode` / `versionName` in `android/app/build.gradle.kts`.
- **Signing continuity:** All releases must be signed with the same release keystore (`CN=agy web, O=agy-web`, SHA-256 `5526e3eb...`) so Obtainium can install updates in place.

---

## 4. IzzyOnDroid & F-Droid

### Assessment
- **Best initial target:** **IzzyOnDroid** — accepts prebuilt, reproducibly signed APKs directly from GitHub Releases with Fastlane metadata (`fastlane/metadata/android/en-US/` is now included in the repo).
- **F-Droid (official repo) blockers to address before applying:**
  1. `android/app/build.gradle.kts` `preBuild` invokes `node scripts/build-web.js`, which requires Node.js + `npm ci` (downloading npm packages from the internet during build). F-Droid's build server runs offline and requires all build inputs to be declared or vendored in source without network access during Gradle execution.
  2. `android/app/src/main/AndroidManifest.xml` declares `com.termux.permission.RUN_COMMAND` and `usesCleartextTraffic="true"` (for `127.0.0.1:4097` and LAN servers) — F-Droid typically flags these with an Anti-Feature or manual review note (acceptable if documented clearly, as `agy-web` is a local/LAN client).
- **Prepared metadata:** `fastlane/metadata/android/en-US/` (`title.txt`, `short_description.txt`, `full_description.txt`, `changelogs/1.txt`).
