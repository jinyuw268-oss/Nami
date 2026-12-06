// Determination self-measured contrast (11 section 5.6): indicate the number of the first place, the field path and the value of the sides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyGolden, firstDiff } from '../../scenarios/compare.js';

const line = (v: unknown): string => JSON.stringify(v);

test('[I-21] firstDiff：相同为 undefined；字段不同给出路径和两边的值；长短不同指出多出的那条', () => {
  const a = [line({ type: 'task.created', data: { request: '写 notes', layers: ['fs'] } }), line({ type: 'task.completed', data: {} })];
  assert.equal(firstDiff(a, [...a]), undefined);
  const b = [line({ type: 'task.created', data: { request: '写 notes', layers: ['fs', 'browser'] } }), a[1] ?? ''];
  assert.deepEqual(firstDiff(a, b), { line: 1, path: 'data.layers[1]', left: '（没有）', right: '"browser"' });
  const c = [a[0] ?? '', line({ type: 'task.failed', data: {} })];
  assert.deepEqual(firstDiff(a, c), { line: 2, path: 'type', left: '"task.completed"', right: '"task.failed"' });
  assert.deepEqual(firstDiff(a, a.slice(0, 1)), { line: 2, path: '（整条）', left: a[1], right: '（没有）' });
});

test('[I-21] classifyGolden：只有请求清单和发送记录的摘要变了可以自己重做（Z-434），别的变了要先报', () => {
  const call = (manifest: string, wire: string, extra = 1): string => line({ type: 'model.call_started', data: { input: { manifest: { blob: manifest, mime: 'application/json' }, wire: { blob: wire, mime: 'application/json' } }, attempt: extra } });
  const done = line({ type: 'task.completed', data: {} });
  const golden = [call('aaaa', 'bbbb'), done];
  assert.equal(classifyGolden(golden, [...golden]), 'same');
  assert.equal(classifyGolden(golden, [call('cccc', 'dddd'), done]), 'request_digests_only');
  assert.equal(classifyGolden(golden, [call('cccc', 'bbbb', 2), done]), 'events_changed');
  assert.equal(classifyGolden(golden, [call('aaaa', 'bbbb')]), 'events_changed');
  assert.equal(classifyGolden(golden, [done, call('aaaa', 'bbbb')]), 'events_changed');
});
