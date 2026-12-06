import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DenialLog, targetOf } from '../src/proxy/events.js';
import { ProxyRuns } from '../src/proxy/runs.js';
import { deniedOf, eventsOf, fakeCore, must, resolvedOf } from './support/proxy-fakes.js';

// Section 4.3, 4.4: Two events written by filter agents.MemoryJournal Check the draft by core event catalogue (generator, association, data format), and the unqualified will be rejected.

function setup(): ReturnType<typeof fakeCore> & { denials: DenialLog; owner: ReturnType<ProxyRuns['ownerOf']>; run: ReturnType<ProxyRuns['begin']> } {
  const core = fakeCore();
  const runs = new ProxyRuns();
  const agentId = core.ids.next('agt');
  const rootTaskId = core.ids.next('tsk');
  const run = runs.begin({ agentId, rootTaskId, runId: core.ids.next('run'), toolCallId: core.ids.next('tcl') });
  return { ...core, run, owner: runs.ownerOf(agentId, rootTaskId), denials: new DenialLog({ ids: core.ids, journal: core.journal, log: core.log }) };
}

test('[06-4.4] targetOf：主机:端口；IPv6 带方括号', () => {
  assert.equal(targetOf('files.test', 443), 'files.test:443');
  assert.equal(targetOf('127.0.0.1', 8080), '127.0.0.1:8080');
  assert.equal(targetOf('::1', 8080), '[::1]:8080');
});

test('[06-4.4] DenialLog.denied：写 sandbox.denied——工具调用的 subject、op=net、detectedBy=proxy、带解析到的地址；关联号是这次工具调用，范围是 Agent 和根任务', async () => {
  const s = setup();
  const denial = must(await s.denials.denied({ owner: s.owner, run: s.run.run, host: 'files.test', port: 443, address: '203.0.113.7', held: true }), '拦截记录');
  const [event, ...rest] = await eventsOf(s.journal, 'sandbox.denied');
  assert.equal(rest.length, 0);
  const written = must(event, '事件');
  assert.equal(written.seq, denial.seq);
  assert.deepEqual(written.scope, { rootTaskId: s.owner.rootTaskId, agentId: s.owner.agentId });
  assert.equal(written.corr, s.run.run.toolCallId);
  assert.deepEqual(written.actor, { kind: 'system', module: 'exec' });
  assert.equal(written.provenance, 'observed');
  assert.deepEqual(deniedOf(written), {
    denialId: denial.denialId, runId: s.run.run.runId, subject: { kind: 'tool_call', toolCallId: s.run.run.toolCallId, agentId: s.owner.agentId },
    op: 'net', target: 'files.test:443', resolved: '203.0.113.7', detectedBy: 'proxy', held: true,
  });
});

test('[06-4.4] DenialLog.denied：没挂起的拒绝 held=false；每条拦截有自己的 denialId', async () => {
  const s = setup();
  const first = must(await s.denials.denied({ owner: s.owner, run: s.run.run, host: '::1', port: 3000, address: '::1', held: false }), '拦截记录');
  const second = must(await s.denials.denied({ owner: s.owner, run: s.run.run, host: '::1', port: 3000, address: '::1', held: false }), '拦截记录');
  assert.notEqual(first.denialId, second.denialId);
  assert.deepEqual(first.data.held, false);
  assert.equal(first.data.target, '[::1]:3000');
});

test('[06-4.4] DenialLog.denied：执行记录拒绝写入时返回 undefined、日志里记一笔，不抛（没有记录就没有审批可发，调用方按拒绝处理）', async () => {
  const s = setup();
  s.journal.failNext(new Error('磁盘满了'));
  assert.equal(await s.denials.denied({ owner: s.owner, run: s.run.run, host: 'files.test', port: 443, address: '203.0.113.7', held: true }), undefined);
  assert.equal(s.log.at('error').length, 1);
  assert.deepEqual(await eventsOf(s.journal, 'sandbox.denied'), []);
});

test('[06-4.3] DenialLog.resolved：写 sandbox.denial_resolved，cause 指向那条拦截；带不带 approvalId 都合目录', async () => {
  const s = setup();
  const denial = must(await s.denials.denied({ owner: s.owner, run: s.run.run, host: 'files.test', port: 443, address: '203.0.113.7', held: true }), '拦截记录');
  const approvalId = s.ids.next('apr');
  await s.denials.resolved(denial, 'allowed', approvalId);
  await s.denials.resolved(denial, 'abandoned');
  const [withApproval, without] = await eventsOf(s.journal, 'sandbox.denial_resolved');
  assert.deepEqual(resolvedOf(must(withApproval, '事件')), { denialId: denial.denialId, outcome: 'allowed', approvalId });
  assert.deepEqual(resolvedOf(must(without, '事件')), { denialId: denial.denialId, outcome: 'abandoned' });
  assert.equal(must(withApproval, '事件').cause, denial.seq);
  assert.equal(must(withApproval, '事件').corr, s.run.run.toolCallId);
  assert.deepEqual(must(withApproval, '事件').scope, { rootTaskId: s.owner.rootTaskId, agentId: s.owner.agentId });
});

test('[06-4.3] DenialLog.resolved：写不进去只记日志、不抛', async () => {
  const s = setup();
  const denial = must(await s.denials.denied({ owner: s.owner, run: s.run.run, host: 'files.test', port: 443, address: '203.0.113.7', held: true }), '拦截记录');
  s.journal.failNext(new Error('写不进去'));
  await s.denials.resolved(denial, 'denied');
  assert.equal(s.log.at('error').length, 1);
  assert.deepEqual(await eventsOf(s.journal, 'sandbox.denial_resolved'), []);
});
