// F3 The filter agent's location is correct, the connection is closed and the object is disabled.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FACT_KIND_LABELS, type SandboxDeniedData } from '@product/protocol';
import type { Interception } from '@product/contracts';
import { addressKind } from '../src/pure/site.js';
import { DESKTOP, events, input, rig, type Rig } from './rig.js';

const CALL = '05 第 14 节第 9 条';

function held(target: string, resolved?: string, n = 1): Interception {
  const denial: SandboxDeniedData = {
    denialId: `dny_${String(n).padStart(26, '0')}`, subject: { kind: 'tool_call', toolCallId: 'tcl_00000000000000000000000901', agentId: 'agt_00000000000000000000000001' },
    op: 'net', target, detectedBy: 'proxy', held: true, ...(resolved === undefined ? {} : { resolved }),
  };
  return { kind: 'sandbox', seq: n, denial };
}

async function afterCall(): Promise<Rig> {
  const r = rig();
  await r.engine.judge(input(CALL));
  return r;
}

test('指向本机的别名：0.0.0.0 一带和 :: 是回环，IPv4 映射的 IPv6 按对应的 IPv4 判', () => {
  assert.deepEqual(
    ['0.0.0.0', '0.1.2.3', '::', '[::]', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::ffff:169.254.1.1', '::ffff:93.184.216.34'].map(addressKind),
    ['loopback', 'loopback', 'loopback', 'loopback', 'loopback', 'loopback', 'private', 'link_local', 'public'],
  );
});

test('代理挂起的连接（op net、held）回判定：公网网站要问，解析到本机别名的拒绝', async () => {
  const r = await afterCall();
  const site = await r.engine.intercept(held('example.org:443'));
  assert.equal(site.verdict.decision, 'ask');
  assert.equal(site.verdict.category, 'site');
  assert.ok(site.outcome !== undefined);
  for (const resolved of ['0.0.0.0', '::', '::ffff:127.0.0.1', '169.254.1.1']) {
    const local = await r.engine.intercept(held('evil.example:443', resolved));
    assert.deepEqual([local.verdict.decision, local.verdict.rule], ['deny', 'design.local_address'], resolved);
  }
  const privateAddress = await r.engine.intercept(held('evil.example:443', '10.1.2.3', 2));
  assert.deepEqual([privateAddress.verdict.decision, privateAddress.verdict.rule], ['ask', 'C-40.3']);
});

/** denyReadEntry By the executive match, only reading records will be taken.*/
function blockedRead(target: string, n: number, denyReadEntry?: string): Interception {
  const denial: SandboxDeniedData = {
    denialId: `dny_0000000000000000000000000${n}`, subject: { kind: 'tool_call', toolCallId: 'tcl_00000000000000000000000901', agentId: 'agt_00000000000000000000000001' },
    op: 'read', target, detectedBy: 'os_report', held: false, ...(denyReadEntry === undefined ? {} : { denyReadEntry }),
  };
  return { kind: 'sandbox', seq: n, denial };
}

test('[ST-1.7] 命令读“沙箱里不能读的位置”被拦下：照旧先问，事实里是被拦的真实路径，加上它命中的那一条（照用户写的原样）（Z-439、Z-450、Z-506）', async () => {
  const r = rig();
  await r.engine.judge(input(CALL));
  const listed = await r.engine.intercept(blockedRead('/h/.ssh/id_ed25519', 2, '/h/.ssh'));
  const other = await r.engine.intercept(blockedRead('/h/notes.txt', 3));
  assert.deepEqual([listed.verdict.decision, other.verdict.decision], ['ask', 'ask']);
  const requests = (await events(r.journal)).filter((e) => e.type === 'approval.requested').map((e) => e.data as { approvalId: string; action: { facts: unknown[] } });
  const factsOf = (id: string | undefined): unknown[] => requests.find((q) => q.approvalId === id)?.action.facts ?? [];
  assert.deepEqual(factsOf(listed.approvalId), [
    { label: FACT_KIND_LABELS.path, value: '/h/.ssh/id_ed25519', recognizedBy: 'boundary' },
    { label: FACT_KIND_LABELS.deny_read, value: '/h/.ssh', recognizedBy: 'fact' },
  ]);
  assert.deepEqual(factsOf(other.approvalId), [{ label: FACT_KIND_LABELS.path, value: '/h/notes.txt', recognizedBy: 'boundary' }]);
});

const RERUN = '原命令已经失败，请重跑';
const HELD_CALL = 'tcl_00000000000000000000000901';

async function endHeldCall(r: Rig, how: 'failed' | 'interrupted'): Promise<void> {
  const data = how === 'interrupted'
    ? { toolCallId: HELD_CALL, outcome: 'unknown' as const }
    : { toolCallId: HELD_CALL, error: { kind: 'timeout', message: '命令自己超时退出了' }, started: true };
  await r.journal.appendAs({ plugin: 'builtin.runtime', version: '0.0.0' }, [{
    type: how === 'interrupted' ? 'tool.call_interrupted' : 'tool.call_failed',
    provenance: 'observed', actor: { kind: 'system', module: 'runtime' }, scope: {}, corr: HELD_CALL, data,
  }]);
}

test('[Z-536] 网站批准到达时，发起这次联网的调用已经失败或被打断：结果里写明原命令已经失败，请重跑；调用还在则只写已批准', async () => {
  const failed = await afterCall();
  await endHeldCall(failed, 'failed');
  const asked = await failed.engine.intercept(held('example.org:443'));
  assert.ok(asked.approvalId !== undefined && asked.outcome !== undefined);
  await failed.engine.queue.answer(asked.approvalId, { kind: 'approve', scope: 'once' }, DESKTOP);
  assert.equal((await asked.outcome).agentText, `已批准。${RERUN}`);

  const interrupted = await afterCall();
  await endHeldCall(interrupted, 'interrupted');
  const second = await interrupted.engine.intercept(held('example.org:443', undefined, 2));
  assert.ok(second.approvalId !== undefined && second.outcome !== undefined);
  await interrupted.engine.queue.answer(second.approvalId, { kind: 'approve', scope: 'once' }, DESKTOP);
  assert.equal((await second.outcome).agentText, `已批准。${RERUN}`);

  const live = await afterCall();
  const third = await live.engine.intercept(held('example.org:443'));
  assert.ok(third.approvalId !== undefined && third.outcome !== undefined);
  await live.engine.queue.answer(third.approvalId, { kind: 'approve', scope: 'once' }, DESKTOP);
  assert.equal((await third.outcome).agentText, '已批准');

  const exited = await afterCall();
  const result = await exited.journal.blobs.put(new Uint8Array([1]), 'text/plain');
  await exited.journal.appendAs({ plugin: 'builtin.runtime', version: '0.0.0' }, [{
    type: 'tool.call_finished', provenance: 'observed', actor: { kind: 'system', module: 'runtime' }, scope: {}, corr: HELD_CALL, blobs: [result],
    data: { toolCallId: HELD_CALL, ok: false, result, effects: [], effectsComplete: true, durationMs: 1 },
  }]);
  const fourth = await exited.engine.intercept(held('example.org:443', undefined, 3));
  assert.ok(fourth.approvalId !== undefined && fourth.outcome !== undefined);
  await exited.engine.queue.answer(fourth.approvalId, { kind: 'approve', scope: 'once' }, DESKTOP);
  assert.equal((await fourth.outcome).agentText, `已批准。${RERUN}`);
});

test('abandon({ denialId })：等待中的审批以 aborted 结束，原因 abandoned', async () => {
  const r = await afterCall();
  const judged = await r.engine.intercept(held('example.org:443'));
  await r.engine.queue.abandon({ denialId: 'dny_00000000000000000000000001' });
  assert.equal((await judged.outcome)?.decision, 'aborted');
  const resolved = (await events(r.journal)).filter((e) => e.type === 'approval.resolved').map((e) => e.data);
  assert.deepEqual(resolved, [{ approvalId: judged.approvalId, decision: 'aborted', by: 'system', abortReason: 'abandoned' }]);
  assert.ok(!r.engine.queue.list().some((a) => a.approvalId === judged.approvalId));
});
