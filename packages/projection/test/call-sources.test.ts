// model.call_started.sources Copy ModelCallState;by Agent The biggest call with the serial number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope } from '@product/protocol';
import { latestCallSources, latestModelCall } from '../src/index.js';
import { run, A, ASG, ROOT, callId, type Step } from './support/usage.js';

const SCOPE: EventEnvelope['scope'] = { rootTaskId: ROOT, agentId: A, assignmentId: ASG };
const at = (type: Step[0], data: Step[1], extra?: Partial<EventEnvelope>): Step => [type, data, { scope: SCOPE, ...extra }];
const id = callId(1);
const sources = [{ kind: 'attachment' as const, label: '报错截图.png' }, { kind: 'mcp' as const, label: 'docs' }];

test('[Z-540] sources 照抄；空的、超过 5 条的省略；取这个 Agent 最近一次调用', () => {
  const copied = run([at('model.call_started', { callId: id, sources })]).modelCalls[id];
  assert.deepEqual(copied?.sources, sources);
  assert.equal('sources' in (run([at('model.call_started', { callId: id })]).modelCalls[id] ?? {}), false);
  assert.equal('sources' in (run([at('model.call_started', { callId: id, sources: [] })]).modelCalls[id] ?? {}), false);
  const tooMany = Array.from({ length: 6 }, (_, i) => ({ kind: 'attachment', label: `f${i}` }));
  assert.equal('sources' in (run([at('model.call_started', { callId: id, sources: tooMany })]).modelCalls[id] ?? {}), false);
  const newer = callId(2);
  const state = run([
    at('model.call_started', { callId: id, sources }),
    at('model.call_started', { callId: newer }),
  ]);
  assert.equal(latestModelCall(state.modelCalls, A)?.callId, newer);
  assert.equal(latestCallSources(state.modelCalls, A), undefined);
  assert.deepEqual(latestCallSources(run([at('model.call_started', { callId: id, sources })]).modelCalls, A), sources);
  assert.equal(latestModelCall(state.modelCalls, 'agt_nobody'), undefined);
});
