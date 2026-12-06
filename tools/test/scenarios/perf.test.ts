// Performance records are only counted: Node It's not right to refuse; counting only the start-up model calls and the tools call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countCalls, nodeMismatch } from '../../scenarios/perf.js';

test('Node 与 .node-version 一致才继续；差一个字就说明原因', () => {
  assert.equal(nodeMismatch('v26.13.0', '26.13.0'), undefined);
  assert.equal(nodeMismatch('26.13.0', '26.13.0'), undefined);
  assert.match(nodeMismatch('v25.0.0', '26.13.0') ?? '', /v25\.0\.0/);
});

test('modelCalls、toolCalls 只数 call_started', () => {
  const counts = countCalls([
    { type: 'model.call_started' },
    { type: 'model.call_finished' },
    { type: 'tool.call_requested' },
    { type: 'tool.call_started' },
    { type: 'tool.call_rejected' },
    { type: 'task.completed' },
  ]);
  assert.deepEqual(counts, { events: 6, modelCalls: 1, toolCalls: 1 });
});
