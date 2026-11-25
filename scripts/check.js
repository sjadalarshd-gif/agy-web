#!/usr/bin/env node
'use strict';
// Static checks: syntax of every server + browser module, and that every named
// ES-module import in public/js resolves to an export.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const os = require('os');
const ROOT = path.join(__dirname, '..');
let bad = 0;
for (const f of fs.readdirSync(path.join(ROOT, 'server')).filter(f => f.endsWith('.js'))) {
  try { execFileSync(process.execPath, ['--check', path.join(ROOT, 'server', f)], { stdio: 'pipe' }); } catch (e) { bad++; console.error(`✗ server/${f}\n${e.stderr}`); }
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agyweb-check-'));
const js = path.join(ROOT, 'public', 'js');
const mods = {};
for (const f of fs.readdirSync(js).filter(f => f.endsWith('.js'))) {
  mods[f] = fs.readFileSync(path.join(js, f), 'utf8');
  const t = path.join(tmp, f.replace(/\.js$/, '.mjs'));
  fs.writeFileSync(t, mods[f]);
  try { execFileSync(process.execPath, ['--check', t], { stdio: 'pipe' }); } catch (e) { bad++; console.error(`✗ public/js/${f}\n${e.stderr}`); }
}
const exportsOf = src => {
  const names = new Set([...src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|class)\s+([\w$]+)/g)].map(m => m[1]));
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const n of m[1].split(',')) { const k = n.trim().split(/\s+as\s+/).pop(); if (k) names.add(k); }
  return names;
};
for (const [f, src] of Object.entries(mods)) {
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]\.\/([\w.]+)['"]/g)) {
    const ex = exportsOf(mods[m[2]] || '');
    for (const n of m[1].split(',')) { const k = n.trim().split(/\s+as\s+/)[0]; if (k && !ex.has(k)) { bad++; console.error(`✗ public/js/${f}: "${k}" is not exported by ${m[2]}`); } }
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
if (bad) { console.error(`${bad} problem(s)`); process.exit(1); }
console.log('✓ all checks passed');
