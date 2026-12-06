// Inner Agent Provider (04 § 10): start It's going to be a loop, it's all visible, it's all three floors.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentRun, AgentRuntime, AssignmentJob, SubAgentHost } from '@product/contracts';
import { builtinSubAgentProvider } from '../src/agent/index.js';
import { FakeHost, hostOf, JOB } from './agent-rig.js';

test('04 第 10 节：id builtin、visibility full、支持指示消息立即停止接管继续、三层都能用；start 原样交给做事循环', () => {
  const run: AgentRun = {
    notify: () => undefined, pause: async () => undefined, resume: () => undefined,
    stop: async () => ({ tools: [] }), done: new Promise(() => undefined),
  };
  const seen: [AssignmentJob, SubAgentHost][] = [];
  const runtime: AgentRuntime = { start: (job, host) => { seen.push([job, host]); return run; } };
  const provider = builtinSubAgentProvider(runtime);
  assert.equal(provider.id, 'builtin');
  assert.deepEqual(provider.info, {
    displayName: '本产品的 Agent', visibility: 'full',
    supports: { instructions: true, messages: true, stop: 'immediate', takeover: true, resume: true }, layers: ['fs', 'browser', 'desktop'],
  });
  const host = hostOf(new FakeHost({ assignments: {}, messages: {}, instructions: {} }));
  const started = provider.start(JOB, host);
  assert.equal(started, run);
  assert.deepEqual(seen, [[JOB, host]]);
});
