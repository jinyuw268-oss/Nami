import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeClock, SeededIds } from '@product/testkit';
import { ProxyRuns } from '../src/proxy/runs.js';

// 06 第 4.3 节“认到哪次调用”：同一个 Agent 并行的几条命令共用一个端口；联网记录写进每一次，挂起的审批绑定最早开始的那次。

const ids = new SeededIds({ seed: 11, clock: new FakeClock() });
const agentA = ids.next('agt');
const agentB = ids.next('agt');
const task1 = ids.next('tsk');
const task2 = ids.next('tsk');
const start = (agentId = agentA, rootTaskId = task1): Parameters<ProxyRuns['begin']>[0] => ({ agentId, rootTaskId, runId: ids.next('run'), toolCallId: ids.next('tcl') });

test('[06-4.3] ProxyRuns.ownerOf：同一个主体的几次运行按开始先后排，最早的在前；别的 Agent、别的根任务的不算', () => {
  const runs = new ProxyRuns();
  const first = runs.begin(start());
  runs.begin(start(agentB));
  runs.begin(start(agentA, task2));
  const third = runs.begin(start());
  const owner = runs.ownerOf(agentA, task1);
  assert.equal(owner.agentId, agentA);
  assert.equal(owner.rootTaskId, task1);
  assert.deepEqual(owner.runs.map((run) => run.runId), [first.run.runId, third.run.runId]);
  assert.deepEqual(runs.ownerOf(agentB, task2).runs, []);
});

test('[06-4.3] ProxyRuns：运行结束就不再出现在 ownerOf 里，ended 兑现；重复结束没有副作用', async () => {
  const runs = new ProxyRuns();
  const first = runs.begin(start());
  const second = runs.begin(start());
  let settled = false;
  void first.run.ended.then(() => { settled = true; }); // 测试里观察 ended 什么时候兑现，不会悬空：下面的 await 会等到它
  await Promise.resolve();
  assert.equal(settled, false, '结束之前 ended 不兑现');
  first.end();
  await first.run.ended;
  assert.equal(settled, true);
  first.end();
  assert.deepEqual(runs.ownerOf(agentA, task1).runs.map((run) => run.runId), [second.run.runId]);
  second.end();
  assert.deepEqual(runs.ownerOf(agentA, task1).runs, []);
});

test('[06-4.3] ProxyRuns：联网的主机名记在各自的运行上，按第一次出现的先后、不重复', () => {
  const runs = new ProxyRuns();
  const first = runs.begin(start());
  const second = runs.begin(start());
  first.run.recordHost('registry.npmjs.org');
  first.run.recordHost('github.com');
  first.run.recordHost('registry.npmjs.org');
  second.run.recordHost('example.com');
  assert.deepEqual(first.hosts(), ['registry.npmjs.org', 'github.com']);
  assert.deepEqual(second.hosts(), ['example.com']);
  first.end();
  assert.deepEqual(first.hosts(), ['registry.npmjs.org', 'github.com'], '运行结束后记录还在，交结果时取');
});

test('[06-4.3] ProxyRuns.begin：同一个 runId 登记两次是调用方的缺陷，抛错', () => {
  const runs = new ProxyRuns();
  const one = start();
  runs.begin(one);
  assert.throws(() => runs.begin(one), /已经登记过/);
});
