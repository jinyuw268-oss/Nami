import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTracked, track } from '../src/tracked.js';
import { event } from './support/events.js';

test('[I-04] track 记下进入这个值的事件：since 是它的时间，basis 只有它的序号', () => {
  const entered = track('running', event(7, 'tool.call_started', {}, undefined, 42_000));
  assert.deepEqual(entered, { value: 'running', since: 42_000, basis: [7] });
});

test('[I-04] 组合状态的依据是各部分依据的并集：序号、事件、别的 Tracked 都能并进来，升序、不重复', () => {
  const upstream = track('done', event(3, 'task.completed'));
  const other = track('done', event(9, 'task.completed'));
  const combined = track('waiting', event(12, 'task.created'), upstream, 5, event(9, 'task.completed'), other, 12, { basis: [1, 5] });
  assert.deepEqual(combined.basis, [1, 3, 5, 9, 12]);
  assert.equal(combined.since, 12_000);
});

test('isTracked 按形状认：恰好 value、since、basis 三个键，since 是数，basis 是数的数组', () => {
  assert.equal(isTracked(track(null, event(1, 'service.started'))), true);
  assert.equal(isTracked({ value: undefined, since: 0, basis: [] }), true);
  assert.equal(isTracked({ value: 1, since: 0, basis: [1], extra: true }), false);
  assert.equal(isTracked({ value: 1, since: '0', basis: [1] }), false);
  assert.equal(isTracked({ value: 1, since: 0, basis: ['1'] }), false);
  assert.equal(isTracked({ value: 1, since: 0, basis: 1 }), false);
  assert.equal(isTracked({ value: 1, since: 0 }), false);
  assert.equal(isTracked([1, 0, [1]]), false);
  assert.equal(isTracked(null), false);
});
