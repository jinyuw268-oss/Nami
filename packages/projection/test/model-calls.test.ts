// Models are to be applied to extrapolation rules (01 equal model responses, output, error): on I-04 Based on the tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, type EventEnvelope } from '@product/protocol';
import { run, A, ASG, ROOT, callId, type Step } from './support/usage.js';

const SCOPE: EventEnvelope['scope'] = { rootTaskId: ROOT, agentId: A, assignmentId: ASG };
const at = (type: Step[0], data: Step[1]): Step => [type, data, { scope: SCOPE }];
const id = callId(1);

test('model.call_started 建一项：Agent、委派取自 scope，等输出；output_started 进输出中，stalled、resumed 开关 flowing', () => {
  const started = run([at('model.call_started', { callId: id, attempt: 2, purpose: 'summary' })]);
  const call = started.modelCalls[id];
  assert.deepEqual([call?.agentId, call?.assignmentId, call?.purpose, call?.attempt, call?.seq, call?.ts], [A, ASG, 'summary', 2, 1, 1_000]);
  assert.equal(call?.status.value, 'awaiting_output');
  const streaming = run([at('model.call_started', { callId: id }), at('model.output_started', { callId: id, latencyMs: 3 }), at('model.output_stalled', { callId: id, lastDataAt: 1 })]);
  assert.equal(streaming.modelCalls[id]?.status.value, 'streaming');
  assert.deepEqual([streaming.modelCalls[id]?.flowing.value, streaming.modelCalls[id]?.flowing.basis], [false, [3]]);
});

test('结束和失败只认还没结束的调用；失败记下 kind 和是否重试，排重试给时间，放弃重试去掉时间；依据把这几条都带上', () => {
  const failed = run([
    at('model.call_started', { callId: id }),
    at('model.call_failed', { callId: id, stage: 'connect', kind: 'timeout', message: 'm', retryable: true, willRetry: true }),
    at('model.retry_scheduled', { callId: id, attempt: 2, delayMs: 100, reason: 'timeout', retryAt: 9_000 }),
  ]).modelCalls[id];
  assert.deepEqual(failed?.failure, { kind: 'timeout', stage: 'connect', willRetry: true, retryAt: 9_000, retryAbandoned: false, basis: [2, 3] });
  assert.deepEqual(failed?.status.basis, [2]);
  const abandoned = run([
    at('model.call_started', { callId: id }),
    at('model.call_failed', { callId: id, stage: 'connect', kind: 'network', message: 'm', retryable: true, willRetry: true }),
    at('model.retry_scheduled', { callId: id, attempt: 2, delayMs: 100, reason: 'network', retryAt: 9_000 }),
    at('model.retry_abandoned', { callId: id, reason: 'cancelled' }),
    at('model.call_finished', { callId: id }),
  ]).modelCalls[id];
  assert.deepEqual(abandoned?.failure, { kind: 'network', stage: 'connect', willRetry: true, retryAbandoned: true, basis: [2, 3, 4] });
  assert.equal(abandoned?.status.value, 'failed', '失败之后的 call_finished 不改状态');
});

test('数据格式不对或没有对应调用的记录跳过，不抛错（格式是 I-02 的事）', () => {
  const state = run([
    at('model.output_started', { callId: id, latencyMs: 1 }),
    at('model.call_failed', { callId: id, stage: 'stream', kind: 'network', message: 'm', retryable: true, willRetry: false }),
    at('model.retry_scheduled', { callId: id, retryAt: 1 }),
    at('model.call_started', {}),
    at('model.call_started', { callId: id }),
    at('model.retry_scheduled', { callId: id }),
  ]);
  assert.deepEqual(Object.keys(state.modelCalls).sort(), [id]);
  assert.equal(state.modelCalls[id]?.attempt, 1);
  assert.equal(state.modelCalls[id]?.purpose, 'step');
  assert.equal(state.modelCalls[id]?.failure, undefined);
});

test('失败事件没带 stage：failure 里没有这个键（放弃重试以后也没有），状态写得进规范化 JSON；没带 kind 的失败事件当坏数据跳过', () => {
  const failing: Step[] = [at('model.call_started', { callId: id }), at('model.call_failed', { callId: id, kind: 'rate_limit', willRetry: true })];
  assert.deepEqual(run(failing).modelCalls[id]?.failure, { kind: 'rate_limit', willRetry: true, retryAbandoned: false, basis: [2] });
  const abandoned = run([...failing, at('model.retry_abandoned', { callId: id, reason: 'cancelled' })]);
  assert.deepEqual(abandoned.modelCalls[id]?.failure, { kind: 'rate_limit', willRetry: true, retryAbandoned: true, basis: [2, 3] });
  const written = canonicalJson(abandoned);
  assert.equal(written.ok, true, written.ok ? '' : JSON.stringify(written.issues));
  const noKind = run([at('model.call_started', { callId: id }), at('model.call_failed', { callId: id, stage: 'connect', willRetry: false })]);
  assert.deepEqual([noKind.modelCalls[id]?.status.value, noKind.modelCalls[id]?.failure], ['awaiting_output', undefined]);
});
