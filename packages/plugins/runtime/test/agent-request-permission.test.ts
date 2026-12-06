// request_permission (04 § 6, 05 § 7.3): Application for change of competence; category self_permission- Not just read;
// facts.permission Place as is change; no reply to the question assignment is provided; no authority until approval is granted is guaranteed by step 3 of the pipeline.execute Only the reward has been approved.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tool, ToolExecContext, ToolsetContext } from '@product/contracts';
import { requestPermissionProvider } from '../src/agent/request-permission.js';
import { TOOLSET_CTX } from './tools-support.js';

async function toolsFor(assignment: ToolsetContext['assignment']): Promise<Tool[]> {
  return requestPermissionProvider().toolsFor({ ...TOOLSET_CTX, assignment });
}

async function tool(): Promise<Tool> {
  const all = await toolsFor({ ...TOOLSET_CTX.assignment, purpose: 'work', role: 'solo' });
  const found = all.find((t) => t.name === 'request_permission');
  assert.ok(found !== undefined);
  return found;
}

function exec(): ToolExecContext {
  return {
    agentId: TOOLSET_CTX.agent.agentId, assignmentId: TOOLSET_CTX.assignment.assignmentId, toolCallId: 'tcl_01JD0000000000000000000001',
    rootTaskId: 'tsk_01JD0000000000000000000001', layers: ['fs'], workspace: '/w', signal: new AbortController().signal,
    emitOutput: () => undefined, blobs: { put: async () => { throw new Error('不该存'); }, stage: async () => { throw new Error('不该存'); }, open: async () => ({ purged: true }) },
  };
}

const valid = (t: Tool, args: unknown): unknown => {
  const v = t.validate(args);
  assert.ok(typeof v === 'object' && v !== null && !('error' in v), JSON.stringify(v));
  return v;
};

test('04 6.1：拟方案、统筹、单独交代、成员干活都有 request_permission；答疑没有', async () => {
  const names = async (purpose: ToolsetContext['assignment']['purpose'], role: ToolsetContext['assignment']['role']) =>
    (await toolsFor({ ...TOOLSET_CTX.assignment, purpose, role })).map((t) => t.name);
  assert.deepEqual(await names('plan', 'lead'), ['request_permission']);
  assert.deepEqual(await names('work', 'lead'), ['request_permission']);
  assert.deepEqual(await names('work', 'solo'), ['request_permission']);
  assert.deepEqual(await names('work', 'member'), ['request_permission']);
  assert.deepEqual(await names('consult', 'member'), []);
});

test('04 6.2 / 05 7.3：self_permission、非只读、finish、10 秒；facts.permission 原样是 change', async () => {
  const t = await tool();
  assert.deepEqual([t.category, t.readOnly, t.interrupt, t.timeoutMs], ['self_permission', false, 'finish', 10_000]);
  const change = { kind: 'site' as const, host: 'example.com' };
  const args = valid(t, { change, reason: '要查文档' });
  assert.equal(t.summarize(args), '申请访问网站 example.com');
  assert.deepEqual(t.facts(args, { agentId: TOOLSET_CTX.agent.agentId, rootTaskId: 'tsk_01JD0000000000000000000001', workspace: '/w' }), {
    tool: 'request_permission', category: 'self_permission', readOnly: false, permission: change, summary: '申请访问网站 example.com',
  });
});

test('参数：五种 change 都收；缺 change / reason、多字段、非法 kind 拒收', async () => {
  const t = await tool();
  const rejected = (args: unknown): boolean => 'error' in Object(t.validate(args));
  assert.ok(!rejected({ change: { kind: 'site', host: 'a.com', subdomains: true, port: 8080 }, reason: '查' }));
  assert.ok(!rejected({ change: { kind: 'path', path: '/w/out', access: 'write' }, reason: '写' }));
  assert.ok(!rejected({ change: { kind: 'desktop_app', app: 'Mail' }, reason: '看信' }));
  assert.ok(!rejected({ change: { kind: 'command', command: 'npm install' }, reason: '装包' }));
  assert.ok(!rejected({ change: { kind: 'mcp_tool', serverId: 'mcp_01JD0000000000000000000001', tool: 'search' }, reason: '搜' }));
  assert.ok(rejected({ change: { kind: 'site', host: 'a.com' } }));
  assert.ok(rejected({ reason: '缺 change' }));
  assert.ok(rejected({ change: { kind: 'site', host: 'a.com' }, reason: '好', extra: 1 }));
  assert.ok(rejected({ change: { kind: 'unknown', host: 'a.com' }, reason: '坏' }));
  assert.ok(rejected({ change: { kind: 'path', path: '/x', access: 'move' }, reason: '坏' }));
});

test('摘要按 change 种类由代码生成，不含 reason 原文；execute 回报已获批（管线批准后才到这里）', async () => {
  const t = await tool();
  assert.equal(t.summarize(valid(t, { change: { kind: 'path', path: '/w/out', access: 'write' }, reason: '模型写的理由不要出现' })), '申请写路径 /w/out');
  assert.equal(t.summarize(valid(t, { change: { kind: 'desktop_app', app: 'Mail' }, reason: 'x' })), '申请操作 Mail');
  assert.equal(t.summarize(valid(t, { change: { kind: 'command', command: 'npm install lodash' }, reason: 'x' })), '申请命令 npm install lodash');
  assert.equal(t.summarize(valid(t, { change: { kind: 'mcp_tool', serverId: 'mcp_01JD0000000000000000000001', tool: 'search' }, reason: 'x' })), '申请外部工具 search');
  const out = await t.execute(valid(t, { change: { kind: 'site', host: 'example.com' }, reason: '要查文档' }), exec());
  assert.equal(out.ok, true);
  assert.equal(out.effectsComplete, true);
  assert.match(String((out.content[0] as { text?: string }).text), /已获批准|本次任务内/);
});
