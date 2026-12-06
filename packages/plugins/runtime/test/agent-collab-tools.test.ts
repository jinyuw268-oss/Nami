// Internal collaboration tool (04 Section 6): Who can use it when, check the parameters, hand it over to the collaborative interface, and the results are written to the model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CollabPort, CollabResult, Tool, ToolExecContext, ToolsetContext } from '@product/contracts';
import { collabToolProvider } from '../src/agent/index.js';
import { TOOLSET_CTX } from './tools-support.js';

async function toolsFor(assignment: ToolsetContext['assignment']): Promise<Tool[]> {
  return collabToolProvider().toolsFor({ ...TOOLSET_CTX, assignment });
}

async function tool(name: string): Promise<Tool> {
  const all = await toolsFor({ ...TOOLSET_CTX.assignment, purpose: 'work', role: name === 'complete' ? 'member' : 'solo' });
  const found = all.find((t) => t.name === name);
  assert.ok(found !== undefined);
  return found;
}

/** Only call down, back to the collaborative interface for the results; other ways to be transferred are the fault of the tool.*/
function port(result: CollabResult, seen: unknown[][]): CollabPort {
  const record = (name: string) => async (...args: unknown[]): Promise<CollabResult> => { seen.push([name, ...args]); return result; };
  const missing = async (): Promise<never> => { throw new Error('不该调到'); };
  return {
    proposePlan: record('proposePlan'), revisePlan: missing, listAgents: missing, complete: record('complete'), deliver: record('deliver'), fail: record('fail'),
    sendMessage: record('sendMessage'), ask: record('ask'), reply: record('reply'), returnForRevision: record('returnForRevision'), reportStatus: record('reportStatus'),
  };
}

function exec(collab: CollabPort | undefined): ToolExecContext {
  return {
    agentId: TOOLSET_CTX.agent.agentId, assignmentId: TOOLSET_CTX.assignment.assignmentId, toolCallId: 'tcl_01JD0000000000000000000001',
    rootTaskId: 'tsk_01JD0000000000000000000001', layers: ['fs'], workspace: '/w', signal: new AbortController().signal,
    emitOutput: () => undefined, blobs: { put: async () => { throw new Error('不该存'); }, stage: async () => { throw new Error('不该存'); }, open: async () => ({ purged: true }) },
    ...(collab === undefined ? {} : { collab }),
  };
}

const valid = (t: Tool, args: unknown): unknown => {
  const v = t.validate(args);
  assert.ok(typeof v === 'object' && v !== null && !('error' in v), JSON.stringify(v));
  return v;
};

test('04 6.1：单独交代/统筹/成员有 send_message 与 reply；拟方案无；答疑只有 send_message 与 reply', async () => {
  const names = async (purpose: ToolsetContext['assignment']['purpose'], role: ToolsetContext['assignment']['role']) =>
    (await toolsFor({ ...TOOLSET_CTX.assignment, purpose, role })).map((t) => t.name);
  assert.deepEqual(await names('work', 'solo'), ['deliver', 'send_message', 'ask', 'reply', 'fail']);
  assert.deepEqual(await names('work', 'lead'), ['revise_plan', 'deliver', 'send_message', 'ask', 'reply', 'fail', 'return_for_revision', 'report_status']);
  assert.deepEqual(await names('work', 'member'), ['complete', 'send_message', 'ask', 'reply', 'fail', 'return_for_revision']);
  assert.deepEqual(await names('plan', 'lead'), ['propose_plan', 'revise_plan', 'ask', 'fail']);
  assert.deepEqual(await names('consult', 'member'), ['send_message', 'reply']);
});

test('04 6.2 propose_plan：拟方案委派能用；参数交给 proposePlan，yield 原样交回', async () => {
  const all = await toolsFor({ ...TOOLSET_CTX.assignment, purpose: 'plan', role: 'lead' });
  const propose = all.find((t) => t.name === 'propose_plan');
  assert.ok(propose !== undefined);
  const item = {
    itemId: 'i1', title: '写页面', brief: '小页面', assignee: {
      kind: 'new' as const, slotKey: 'dev', name: '实现', role: { title: '实现', duties: '写' },
      modelRef: { providerId: 'fake', modelId: 'm' }, layers: ['fs' as const],
    },
    layers: ['fs' as const], dependsOn: [] as string[],
    expectedOutputs: [{ key: 'page', name: '页面', kind: 'file' as const, origin: 'new' as const, required: true }],
  };
  const args = valid(propose, { items: [item], rationale: '先写页面' });
  assert.equal(propose.summarize(args), '提出方案（1 项）');
  const seen: unknown[][] = [];
  const planId = 'pln_01JD0000000000000000000001';
  const out = await propose.execute(args, exec(port({ ok: true, text: '方案已提交，等用户确认', yield: { on: { kind: 'plan_confirmation', planId } } }, seen)));
  assert.deepEqual(seen, [['proposePlan', [item], '先写页面']]);
  assert.deepEqual(out.yield, { on: { kind: 'plan_confirmation', planId } });
});

test('04 6.2 ask：参数照抄给协作接口，结果里的 yield 原样交给循环；摘要只分“问用户”“问别的 Agent”，不放模型写的字', async () => {
  const ask = await tool('ask');
  const args = valid(ask, { to: 'user', summary: '按什么分', question: '按月还是按周？' });
  assert.equal(ask.summarize(args), '向用户提问');
  assert.equal(ask.summarize(valid(ask, { to: '检索员', summary: '问一下', question: '找到了吗' })), '向别的 Agent 提问');
  const missing = ask.validate({ to: 'user', summary: '按什么分' });
  assert.ok(typeof missing === 'object' && missing !== null && 'error' in missing);
  const seen: unknown[][] = [];
  const on = { kind: 'reply' as const, messageId: 'msg_01JD0000000000000000000001' as const, fromAgentId: 'user' as const };
  const out = await ask.execute(args, exec(port({ ok: true, text: '已发出，等用户回答', yield: { on } }, seen)));
  assert.deepEqual(seen, [['ask', 'user', '按什么分', '按月还是按周？']]);
  assert.deepEqual(out.yield, { on });
});

test('04 6.2 send_message / reply：参数照抄给协作接口；答疑也能拿到这两个工具', async () => {
  const send = await tool('send_message');
  const sendArgs = valid(send, { to: 'user', summary: '进度', body: '翻到第二节了' });
  assert.equal(send.summarize(sendArgs), '通知用户');
  assert.equal(send.summarize(valid(send, { to: '检索员', summary: '进度', body: '好了' })), '通知别的 Agent');
  const seen: unknown[][] = [];
  const sent = await send.execute(sendArgs, exec(port({ ok: true, text: '已发给用户。' }, seen)));
  assert.deepEqual(seen, [['sendMessage', 'user', '进度', '翻到第二节了']]);
  assert.equal(sent.ok, true);

  const reply = await tool('reply');
  const messageId = 'msg_01JD0000000000000000000001';
  const replyArgs = valid(reply, { messageId, summary: '用单栏', answer: '用单栏布局' });
  assert.equal(reply.summarize(replyArgs), '回答提问');
  const replied = await reply.execute(replyArgs, exec(port({ ok: true, text: '已回答。' }, seen)));
  assert.deepEqual(seen[1], ['reply', messageId, '用单栏', '用单栏布局']);
  assert.equal(replied.ok, true);

  const consult = await toolsFor({ ...TOOLSET_CTX.assignment, purpose: 'consult', role: 'member' });
  assert.deepEqual(consult.map((t) => t.name), ['send_message', 'reply']);
});

test('04 6.2：都是 collab 类、只读、做完这一步再停、10 秒超时；一句话摘要由代码生成，不含模型写的字', async () => {
  const deliver = await tool('deliver');
  assert.deepEqual([deliver.category, deliver.readOnly, deliver.interrupt, deliver.timeoutMs], ['collab', true, 'finish', 10_000]);
  const args = valid(deliver, { summary: '整理好了', outputs: [{ kind: 'file', path: 'a.md' }] });
  assert.equal(deliver.summarize(args), '交付根任务（1 份产出）');
  assert.deepEqual(deliver.facts(args, { agentId: TOOLSET_CTX.agent.agentId, rootTaskId: 'tsk_01JD0000000000000000000001', workspace: '/w' }),
    { tool: 'deliver', category: 'collab', readOnly: true, summary: '交付根任务（1 份产出）' });
  const fail = await tool('fail');
  assert.equal(fail.summarize(valid(fail, { reason: '缺少权限，写不了 /x' })), '放弃这个任务');
});

test('参数核对：summary 超过 60 个字、产出种类不对、多出的字段、缺必填的都拒收', async () => {
  const deliver = await tool('deliver');
  const rejected = (args: unknown): boolean => 'error' in Object(deliver.validate(args));
  assert.ok(rejected({ summary: '字'.repeat(61) }));
  assert.ok(!rejected({ summary: '字'.repeat(60) }));
  assert.ok(rejected({ summary: '好', outputs: [{ kind: 'dir', path: 'a' }] }));
  assert.ok(rejected({ summary: '好', extra: 1 }));
  assert.ok(rejected({}));
  assert.ok(rejected({ summary: '好', artifacts: ['不是产出标识'] }));
  const complete = await tool('complete');
  assert.ok('error' in Object(complete.validate({ summary: '好' })));
});

test('执行：参数原样交给协作接口；被核对拦下时 ok 为 false，问题逐条列给模型；要求等待的原样交回', async () => {
  const seen: unknown[][] = [];
  const deliver = await tool('deliver');
  const outputs = [{ kind: 'text', name: '答案', text: '42' }];
  const ok = await deliver.execute(valid(deliver, { summary: '答案是 42', outputs }), exec(port({ ok: true, text: '已交付，等你验收' }, seen)));
  assert.deepEqual(seen, [['deliver', '答案是 42', outputs, undefined]]);
  assert.deepEqual(ok, { ok: true, content: [{ kind: 'text', text: '已交付，等你验收' }], effectsComplete: true });
  const complete = await tool('complete');
  const no = await complete.execute(valid(complete, { outputs: [{ kind: 'file', path: 'a.md' }], summary: '好了' }),
    exec(port({ ok: false, text: '核对没过：', problems: ['a.md 不存在', '缺少预期产出“报告”'] }, seen)));
  assert.deepEqual(no.content, [{ kind: 'text', text: '核对没过：\n1. a.md 不存在\n2. 缺少预期产出“报告”' }]);
  assert.equal(no.ok, false);
  const fail = await tool('fail');
  const waited = await fail.execute(valid(fail, { reason: '等你回答' }), exec(port({ ok: true, text: '已放弃', yield: { on: { kind: 'reply', messageId: 'msg_01JD0000000000000000000001', fromAgentId: 'user' } } }, seen)));
  assert.deepEqual(waited.yield, { on: { kind: 'reply', messageId: 'msg_01JD0000000000000000000001', fromAgentId: 'user' } });
});

test('没拿到协作接口是装配的错，直接抛出', async () => {
  const fail = await tool('fail');
  await assert.rejects(fail.execute(valid(fail, { reason: '做不了' }), exec(undefined)), /没拿到协作接口/);
});
