// "Only this time" for the implementation of documentation tools in the boundary (05 Section 9.2, 06 Section 3.2): toolCallId, the file tool, it (or the original call it reruns) has one that has not been called elsewhere.
// When you're using "only this time", write class fill.onceWritable Read your own off-limits fill in onceReadable, fill out the object approved by the user; sandbox As usual.enforce The order "only this time" is the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Interception, PolicyInput } from '@product/contracts';
import type { ApprovalRequest, GrantMatcher, SandboxDeniedData, ToolCallId } from '@product/protocol';
import { DESKTOP, events, input, rig, type Rig } from './rig.js';

const AGENT = 'agt_00000000000000000000000001';
const ENFORCED = { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] } as const;

/** Article 2 (File tools written outside the work folder), Article 16 (File tools read), in exchange for short false paths and given call identifiers.*/
function fileCall(name: '05 第 14 节第 2 条' | '05 第 14 节第 16 条', toolCallId: ToolCallId, path: string, retryOf?: ToolCallId): PolicyInput {
  const base = structuredClone(input(name));
  if (base.subject.kind !== 'tool_call' || base.subject.facts.paths?.[0] === undefined) assert.fail(`${name} 应是文件工具调用`);
  const paths = [{ path, access: base.subject.facts.paths[0].access }];
  return { ...base, subject: { ...base.subject, toolCallId, facts: { ...base.subject.facts, paths }, ...(retryOf === undefined ? {} : { retryOf }) } };
}

function commandCall(toolCallId: ToolCallId, retryOf?: ToolCallId): PolicyInput {
  const base = structuredClone(input('05 第 14 节第 6 条'));
  if (base.subject.kind !== 'tool_call' || base.subject.facts.program === undefined) assert.fail('第 6 条应是命令');
  const program = { ...base.subject.facts.program, command: 'npm test' };
  return { ...base, subject: { ...base.subject, toolCallId, facts: { ...base.subject.facts, program }, ...(retryOf === undefined ? {} : { retryOf }) } };
}

/** Reading stopped by the permanent document working process (in the case of the fs_worker) And write the ordered sandboxes to stop (tool_call). */
function denied(toolCallId: ToolCallId, op: 'read' | 'write', target: string, seq: number, denyReadEntry?: string): Interception {
  const denial: SandboxDeniedData = {
    denialId: `dny_000000000000000000000000${seq}`,
    subject: op === 'read' ? { kind: 'fs_worker', agentId: AGENT, toolCallId } : { kind: 'tool_call', toolCallId, agentId: AGENT },
    op, target, detectedBy: 'os_report', held: false, ...(denyReadEntry === undefined ? {} : { denyReadEntry }),
  };
  return { kind: 'sandbox', seq, denial };
}

async function requestOf(r: Rig, approvalId: string | undefined): Promise<ApprovalRequest> {
  const found = (await events(r.journal)).find((e) => e.type === 'approval.requested' && (e.data as ApprovalRequest).approvalId === approvalId);
  assert.ok(found, `没有审批请求 ${approvalId}`);
  return found.data as ApprovalRequest;
}

const who = { agentId: AGENT, rootTaskId: 'tsk_00000000000000000000000001' } as const;

test('[Z-504] 文件工具在工作文件夹外写，用户点了“只这一次·批准”：这次调用的边界多一条 onceWritable（批准的那个路径），sandbox 仍是 enforce', async () => {
  const r = rig();
  const call = fileCall('05 第 14 节第 2 条', 'tcl_00000000000000000000009001', '/h/Desktop/r.md');
  assert.equal(call.rootTaskId, who.rootTaskId);
  const judged = await r.engine.judge(call);
  assert.ok(judged.approvalId !== undefined);
  await r.engine.queue.answer(judged.approvalId, { kind: 'approve', scope: 'once' }, DESKTOP);
  assert.deepEqual(r.engine.boundaryFor({ ...who, toolCallId: 'tcl_00000000000000000000009001' }), {
    ...ENFORCED, onceWritable: [{ path: '/h/Desktop/r.md', subtree: false }],
  });
  assert.deepEqual(r.engine.boundaryFor(who), ENFORCED, '没带 toolCallId：没有这两项');
  await r.engine.judge(fileCall('05 第 14 节第 2 条', 'tcl_00000000000000000000009002', '/w/notes.txt'));
  assert.deepEqual(r.engine.boundaryFor({ ...who, toolCallId: 'tcl_00000000000000000000009002' }), ENFORCED, '别的调用：没有这两项');
});

test('[Z-504] 用户勾了“更宽”（所在文件夹）再点“只这一次”：onceWritable 是更宽的那条', async () => {
  const r = rig();
  const judged = await r.engine.judge(fileCall('05 第 14 节第 2 条', 'tcl_00000000000000000000009101', '/h/Desktop/r.md'));
  const wider = (await requestOf(r, judged.approvalId)).options.objects[0]?.wider;
  assert.deepEqual(wider, { kind: 'path', category: 'fs_outside', root: '/h/Desktop', subtree: true, ops: ['write'] } satisfies GrantMatcher);
  assert.ok(judged.approvalId !== undefined);
  await r.engine.queue.answer(judged.approvalId, { kind: 'approve', scope: 'once', objects: [wider] }, DESKTOP);
  assert.deepEqual(r.engine.boundaryFor({ ...who, toolCallId: 'tcl_00000000000000000000009101' }), {
    ...ENFORCED, onceWritable: [{ path: '/h/Desktop', subtree: true }],
  });
});

test('[Z-504] 文件工具读“沙箱里不能读的位置”被拦、批准“只这一次”：重跑那次是 enforce 加 onceReadable；原调用的批准被重跑用掉以后别的调用拿不到', async () => {
  const r = rig();
  const first: ToolCallId = 'tcl_00000000000000000000009201';
  const retry: ToolCallId = 'tcl_00000000000000000000009202';
  await r.engine.judge(fileCall('05 第 14 节第 16 条', first, '/h/private/a.txt'));
  const blocked = await r.engine.intercept(denied(first, 'read', '/h/private/a.txt', 31, '/h/private'));
  assert.ok(blocked.approvalId !== undefined);
  await r.engine.queue.answer(blocked.approvalId, { kind: 'approve', scope: 'once' }, DESKTOP);
  const rerun = await r.engine.judge(fileCall('05 第 14 节第 16 条', retry, '/h/private/a.txt', first));
  assert.deepEqual([rerun.verdict.rule, rerun.verdict.approvalId], ['allow.once', blocked.approvalId]);
  assert.deepEqual(r.engine.boundaryFor({ ...who, toolCallId: retry }), { ...ENFORCED, onceReadable: [{ path: '/h/private/a.txt', subtree: false }] });
  assert.deepEqual(r.engine.boundaryFor({ ...who, toolCallId: first }), ENFORCED, '批准已被重跑那次用掉');
});

test('[Z-504] 命令的“只这一次”不变：被沙箱拦下、批准后重跑的那次整条出沙箱，没有 onceWritable', async () => {
  const r = rig();
  const first: ToolCallId = 'tcl_00000000000000000000009301';
  const retry: ToolCallId = 'tcl_00000000000000000000009302';
  await r.engine.judge(commandCall(first));
  const blocked = await r.engine.intercept(denied(first, 'write', '/h/out.txt', 32));
  assert.ok(blocked.approvalId !== undefined);
  await r.engine.queue.answer(blocked.approvalId, { kind: 'approve', scope: 'once' }, DESKTOP);
  assert.equal((await r.engine.judge(commandCall(retry, first))).verdict.rule, 'allow.once');
  assert.deepEqual(r.engine.boundaryFor({ ...who, toolCallId: retry }), { mode: 'workspace_auto', sandbox: 'none', extraWritable: [], extraReadable: [] });
});
