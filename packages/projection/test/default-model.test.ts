// 默认模型（01 第 7.2 节 defaultModel；03 第 8.7 节）：初值 null，由 provider.default_model_set 推算；null 表示取消。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventType, JsonValue } from '@product/protocol';
import { createWorldProjection, type WorldState } from '../src/world.js';
import type { Projected } from '../src/projection.js';
import { event } from './support/events.js';

const REF = { providerId: 'deepseek', modelId: 'deepseek-chat' };

function run(steps: readonly [EventType, JsonValue][]): Projected<WorldState> {
  const projection = createWorldProjection({ checkBasis: true });
  return steps.reduce((state, [type, data], i): Projected<WorldState> => projection.apply(state, event(i + 1, type, data)), projection.initial());
}

test('没有设过默认模型时是 null，没有依据', () => {
  assert.deepEqual(run([]).defaultModel, { value: null, since: 0, basis: [] });
});

test('设定、再取消：值跟着最近一条，依据是那一条', () => {
  const set = run([['provider.default_model_set', { modelRef: REF }]]);
  assert.deepEqual(set.defaultModel.value, REF);
  assert.deepEqual(set.defaultModel.basis, [1]);
  const cleared = run([['provider.default_model_set', { modelRef: REF }], ['provider.default_model_set', { modelRef: null }]]);
  assert.equal(cleared.defaultModel.value, null);
  assert.deepEqual(cleared.defaultModel.basis, [2]);
});
