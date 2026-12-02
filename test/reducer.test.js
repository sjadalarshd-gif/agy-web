'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const R = require('../public/js/reducer.js');

describe('AgyReducer', () => {
  it('folds streaming text, thinking, tools, todos, and token usage', () => {
    const s = R.createSession('ses-1', '/tmp/proj');
    assert.equal(s.id, 'ses-1');
    assert.equal(s.cwd, '/tmp/proj');

    R.apply(s, { sessionUpdate: 'x_user_prompt', parts: [{ type: 'text', text: 'hi' }], time: 1000 });
    R.apply(s, { sessionUpdate: 'x_turn_start', time: 1001 });
    assert.equal(s.running, true);

    R.apply(s, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking ' } });
    R.apply(s, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'more' } });
    R.apply(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hello ' } });
    R.apply(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'world' } });

    const assistant = s.messages[s.messages.length - 1];
    assert.equal(assistant.role, 'assistant');
    assert.equal(assistant.parts[0].text, 'thinking more');
    assert.equal(assistant.parts[1].text, 'Hello world');

    R.apply(s, {
      sessionUpdate: 'tool_call',
      toolCallId: 'tc-1',
      name: 'update_steps',
      kind: 'other',
      status: 'in_progress',
      rawInput: { steps: [{ title: 'Step A', status: 'in_progress' }, { title: 'Step B', status: 'pending' }] },
    });
    assert.equal(s.todos.length, 2);
    assert.equal(s.todos[0].title, 'Step A');

    R.apply(s, {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tc-1',
      status: 'completed',
      rawOutput: { output: 'ok' },
    });
    const tool = assistant.parts.find(p => p.type === 'tool');
    assert.equal(tool.status, 'completed');
    assert.ok(tool.endedAt > 0);

    R.apply(s, {
      sessionUpdate: 'x_turn_end',
      stopReason: 'end_turn',
      duration: 250,
      usage: { inputTokens: 10, outputTokens: 20, cachedReadTokens: 5, thoughtTokens: 3, totalTokens: 38 },
    });
    assert.equal(s.running, false);
    assert.deepEqual(s.tokens, { input: 10, output: 20, cached: 5, thought: 3, total: 38 });
  });

  it('tracks permissions, queue, shell output, and replay reset', () => {
    const s = R.createSession('ses-2', '/tmp');
    R.apply(s, { sessionUpdate: 'x_permission_add', permission: { id: 'p1', options: [] } });
    assert.equal(s.permissions.length, 1);
    R.apply(s, { sessionUpdate: 'x_permission_remove', id: 'p1' });
    assert.equal(s.permissions.length, 0);

    R.apply(s, { sessionUpdate: 'x_queue', queue: [{ id: 'q1', preview: 'next' }] });
    assert.equal(s.queue.length, 1);

    R.apply(s, { sessionUpdate: 'x_shell', id: 'sh1', command: 'echo hi' });
    R.apply(s, { sessionUpdate: 'x_shell', id: 'sh1', append: 'hi\n' });
    R.apply(s, { sessionUpdate: 'x_shell', id: 'sh1', done: true, exitCode: 0 });
    const sh = s.messages.find(m => m.role === 'shell');
    assert.equal(sh.output, 'hi\n');
    assert.equal(sh.running, false);
    assert.equal(sh.exitCode, 0);

    R.apply(s, { sessionUpdate: 'x_replay_start' });
    assert.equal(s.replaying, true);
    assert.equal(s.messages.length, 0);
    R.apply(s, { sessionUpdate: 'x_replay_end' });
    assert.equal(s.replaying, false);
    assert.equal(s.loaded, true);
  });

  it('coalesces interleaved thinking and text chunks within a turn segment without splitting words', () => {
    const s = R.createSession('ses-3', '/tmp');
    R.apply(s, { sessionUpdate: 'x_turn_start', time: 1 });
    R.apply(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'إصلاح الث' } });
    R.apply(s, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'plan 1 ' } });
    R.apply(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'غرات' } });
    R.apply(s, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'plan 2' } });

    const m = s.messages[0];
    assert.equal(m.parts.length, 2);
    assert.equal(m.parts[0].type, 'thinking');
    assert.equal(m.parts[0].text, 'plan 1 plan 2');
    assert.equal(m.parts[1].type, 'text');
    assert.equal(m.parts[1].text, 'إصلاح الثغرات');

    // A tool call closes the prior segment so subsequent text/thinking start fresh after the tool
    R.apply(s, { sessionUpdate: 'tool_call', toolCallId: 't1', name: 'bash', status: 'completed' });
    R.apply(s, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done.' } });
    assert.equal(m.parts.length, 4);
    assert.equal(m.parts[2].type, 'tool');
    assert.equal(m.parts[3].type, 'text');
    assert.equal(m.parts[3].text, 'Done.');
  });
});
