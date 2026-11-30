'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { Extensions } = require('../server/extensions');

describe('Extensions manager', () => {
  it('masks secrets in list() and enforces required secrets on enable', () => {
    const state = {};
    const ext = new Extensions({ state, save: () => {} });

    assert.throws(() => ext.update('github', { enabled: true }), /Missing: Personal access token/);
    assert.equal(ext.list().find(x => x.id === 'github').enabled, false);

    ext.update('github', { enabled: true, secrets: { GITHUB_TOKEN: 'ghp_test_value_123' } });
    const item = ext.list().find(x => x.id === 'github');
    assert.equal(item.enabled, true);
    assert.equal(item.secrets[0].set, true);
    assert.equal(JSON.stringify(item).includes('ghp_test_value_123'), false);

    ext.update('filesystem', { enabled: true });
    // Agent without HTTP capability receives only stdio extensions
    const stdioOnly = ext.forSession('/tmp/work', { http: false, sse: false });
    assert.equal(stdioOnly.some(s => s.name === 'github'), false);
    const fsServer = stdioOnly.find(s => s.name === 'filesystem');
    assert.ok(fsServer);
    assert.equal(fsServer.args[2], '/tmp/work');

    // Agent with HTTP capability receives GitHub with interpolated Authorization header
    const withHttp = ext.forSession('/tmp/work', { http: true, sse: false });
    const gh = withHttp.find(s => s.name === 'github');
    assert.ok(gh);
    assert.equal(gh.headers[0].value, 'Bearer ghp_test_value_123');
  });

  it('adds and removes custom stdio/http extensions with validation', () => {
    const ext = new Extensions({ state: {}, save: () => {} });
    assert.throws(() => ext.addCustom({ name: 'bad', transport: 'http', url: 'ftp://x' }), /valid http/);

    const id = ext.addCustom({ name: 'Local Docs', transport: 'http', url: 'http://127.0.0.1:9000/mcp', headers: 'X-Test: 1' });
    assert.ok(id.startsWith('x-'));
    const built = ext.forSession('/tmp', { http: true });
    assert.equal(built.find(s => s.name === id).headers[0].value, '1');

    ext.remove(id);
    assert.equal(ext.list().some(s => s.id === id), false);
  });
});
