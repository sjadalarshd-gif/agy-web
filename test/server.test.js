'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('os');
const path = require('path');

const PORT = 4299;
const BASE = `http://127.0.0.1:${PORT}`;
const PW = 'test-suite-pw';

describe('Server API, auth, CORS, and rate-limiting', () => {
  let proc, dataDir;

  before(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agyweb-test-'));
    proc = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js'), '--port', String(PORT), '--password', PW], {
      env: Object.assign({}, process.env, { AGY_WEB_DATA: dataDir }),
      stdio: 'pipe',
    });
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`${BASE}/api/health`);
        if (r.ok) return;
      } catch (_) {}
      await new Promise(r => setTimeout(r, 250));
    }
    throw new Error('Server failed to start in time');
  });

  after(() => {
    try { proc.kill('SIGTERM'); } catch (_) {}
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (_) {}
  });

  it('exposes public /api/health and blocks unauthenticated API calls', async () => {
    const h = await fetch(`${BASE}/api/health`);
    assert.equal(h.status, 200);
    const body = await h.json();
    assert.equal(body.ok, true);

    const unauth = await fetch(`${BASE}/api/bootstrap`);
    assert.equal(unauth.status, 401);
  });

  it('exchanges password for Bearer token and serves /api/bootstrap', async () => {
    const tokRes = await fetch(`${BASE}/api/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: PW }),
    });
    assert.equal(tokRes.status, 200);
    const { token } = await tokRes.json();
    assert.ok(token && token.length >= 32);

    const boot = await fetch(`${BASE}/api/bootstrap`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(boot.status, 200);
    const b = await boot.json();
    assert.equal(b.auth, true);
    assert.ok(Array.isArray(b.agents));
  });

  it('enforces CORS allowlist for app origins and blocks unknown origins', async () => {
    const okOrigin = await fetch(`${BASE}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://appassets.androidplatform.net' },
    });
    assert.equal(okOrigin.status, 204);
    assert.equal(okOrigin.headers.get('access-control-allow-origin'), 'https://appassets.androidplatform.net');

    const badOrigin = await fetch(`${BASE}/api/health`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(badOrigin.headers.get('access-control-allow-origin'), null);
  });

  it('rate-limits /api/login after 10 wrong attempts', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await fetch(`${BASE}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong' }),
      });
      assert.equal(r.status, 401);
    }
    const blocked = await fetch(`${BASE}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: PW }),
    });
    assert.equal(blocked.status, 429);
  });
});
