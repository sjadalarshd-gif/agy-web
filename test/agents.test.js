'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { Agents } = require('../server/agents');

describe('Agents registry', () => {
  it('merges preset defaults, custom agents, and updates safely', () => {
    let saved = 0;
    const state = {};
    const agents = new Agents({ state, save: () => { saved++; }, cwd: '/tmp', version: '2.0.0' });

    assert.ok(agents.ids().includes('agy'));
    assert.ok(agents.ids().includes('opencode'));
    assert.equal(agents.def('agy').enabled, true);
    assert.equal(agents.def('gemini').enabled, false);

    const customId = agents.addCustom({
      name: 'My Custom Agent',
      command: process.execPath,
      args: '-e console.log(1)',
      env: 'FOO=bar\nAPI_KEY=secret',
    });
    assert.equal(customId, 'my-custom-agent');
    assert.equal(agents.def(customId).custom, true);
    assert.deepEqual(agents.def(customId).env, { FOO: 'bar', API_KEY: 'secret' });
    assert.equal(agents.installed(customId), true);

    assert.throws(() => agents.addCustom({ name: 'My Custom Agent', command: 'node' }), /already exists/i);
    assert.throws(() => agents.removeCustom('agy'), /Only custom agents/i);

    agents.update(customId, { enabled: false });
    assert.equal(agents.def(customId).enabled, false);

    agents.removeCustom(customId);
    assert.equal(agents.def(customId), null);
    assert.ok(saved >= 3);
  });
});
