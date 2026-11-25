#!/usr/bin/env node
'use strict';
// Builds a self-contained static copy of the web UI into dist/ (public/ + vendor libs).
// Used as the web assets of the mobile app (Capacitor `webDir: "dist"`), or to host the
// UI on any static host / CDN that talks to a remote agy-web server.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'dist'));
const VENDOR = require('../server/vendor');

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'public'), OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, 'vendor'), { recursive: true });
for (const [name, rel] of Object.entries(VENDOR)) fs.copyFileSync(path.join(ROOT, 'node_modules', rel), path.join(OUT, 'vendor', name));
// the login page is server-rendered only; the app uses the in-app "Connect to server" dialog
fs.rmSync(path.join(OUT, 'login.html'), { force: true });
const size = d => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log(`built ${path.relative(process.cwd(), OUT) || OUT} (${(size(OUT) / 1024).toFixed(0)} KB)`);
