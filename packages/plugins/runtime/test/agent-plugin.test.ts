// Inline Plugins builtin.runtime (02 Section 5.1, 5.4, 7.2): Appointments runtime location; assembly line, registry, collab, read_result Model access, clearance, dissensitizers.
// recover The tool in transit calls and waits (01 Section 9.1, step 4). One of the assembly levels: testkit The double model plugin + this plugin + a co-formulation-based double,
// From the construction mission to the deliver (See the device.plugin-rig.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CollabResult, ModelRequest, SubAgentHost } from '@product/contracts';
import type { ActorRef } from '@product/protocol';
import { fakeModelPlugin } from '@product/testkit';
import { createRuntimePlugin, RUNTIME_PLUGIN_ID } from '../src/agent/index.js';
import { hostOf, FakeHost } from './agent-rig.js';
import { assembly, boundTo, draft, eventsOf, facadeOf, orchestratorHost, soloStarted, SPEC, startPlugins, USER } from './plugin-rig.js';
import { fakeTool } from './tools-support.js';

const toolResults = (req: ModelRequest | undefined): string[] => (req?.messages ?? []).flatMap((m) => m.content.flatMap((p) =>
  p.type === 'tool_result' ? p.content.map((c) => (c.type === 'text' ? c.text : '')) : []));

test('[P1-18] builtin.runtime：清单担任 runtime 位置，requires 都排在它前面；start 只登记，交出的对象同时是做事循环和工具登记处', async () => {
  const plugin = createRuntimePlugin();
  assert.equal(plugin.manifest.id, 'builtin.runtime');
  assert.deepEqual(plugin.manifest.contributes, [{ kind: 'slot', slot: 'runtime', version: 1 }]);
  assert.deepEqual(plugin.manifest.requires, ['journal', 'secrets', 'policy', 'models']);
  const a = assembly();
  await plugin.start(a.ctxFor(RUNTIME_PLUGIN_ID));
  const runtime = facadeOf(a);
  assert.deepEqual(runtime.thirdPartyTools('x.plugin'), []);
});

test('builtin.runtime：工具集 = collab、read_result、装配根给的提供者，再加用时才取的扩展点 tool；模型能力取模型接入的', async () => {
  const a = assembly();
  const fakeModel = fakeModelPlugin({ script: { format: 1, name: 'caps', clock: { startAt: 0 }, ids: { seed: 1 }, models: { m: { caps: { contextWindow: 9_000, maxOutput: 100, tools: true, images: false }, turns: [] } } } });
  await fakeModel.start(a.ctxFor('test.fake-model'));
  await createRuntimePlugin({ providers: [{ id: 'fs', toolsFor: () => [fakeTool('read_file')] }] }).start(a.ctxFor(RUNTIME_PLUGIN_ID));
  a.tools.push({ id: 'acme/web', toolsFor: (ctx) => (ctx.model.contextWindow === 9_000 ? [fakeTool('fetch')] : []) });
  const runtime = facadeOf(a);
  const names = (await runtime.toolsetFor({ agent: SPEC, assignment: { assignmentId: 'asg_01JD0000000000000000000009', purpose: 'work', role: 'solo' }, layers: ['fs'], workspace: '/w', model: { contextWindow: 9_000, maxOutputTokens: 100, input: { images: false }, tools: { supported: true, parallel: true, choice: true }, reasoning: { supported: false, canTurnOff: null, efforts: [], streams: null, replay: null }, params: { temperature: true, topP: true, stop: true }, caching: null, streamUsage: null } })).map((t) => t.name);
  assert.deepEqual(names.sort(), ['ask', 'deliver', 'ext__acme__fetch', 'fail', 'read_file', 'read_result', 'reply', 'request_permission', 'send_message']);
  const leadNames = (await runtime.toolsetFor({
    agent: SPEC, assignment: { assignmentId: 'asg_01JD0000000000000000000009', purpose: 'work', role: 'lead' }, layers: ['fs'], workspace: '/w',
    model: { contextWindow: 9_000, maxOutputTokens: 100, input: { images: false }, tools: { supported: true, parallel: true, choice: true }, reasoning: { supported: false, canTurnOff: null, efforts: [], streams: null, replay: null }, params: { temperature: true, topP: true, stop: true }, caching: null, streamUsage: null },
  })).map((t) => t.name);
  assert.ok(leadNames.includes('report_status'));
  assert.ok(leadNames.includes('return_for_revision'));
});

test('[P1-18] 装配：替身模型插件 + builtin.runtime + 照协作编排写法的替身，从建任务到 deliver；身份和任务两段来自推算', async () => {
  const a = assembly();
  const { model, plugin } = await startPlugins(a, [{ toolCalls: [{ name: 'deliver', args: { summary: '整理好了' } }] }]);
  const runtime = facadeOf(a);
  const { assignmentId, scope, job } = await soloStarted(a);
  const fake = new FakeHost({ assignments: {}, messages: {}, instructions: {} });
  const host: SubAgentHost = {
    ...hostOf(fake),
    deliver: async (summary): Promise<CollabResult> => {
      fake.calls.push(`deliver ${summary}`);
      await a.journal.append([draft('assignment.completed', { assignmentId, artifacts: [], via: 'deliver' }, { kind: 'agent', agentId: SPEC.agentId }, scope)]);
      return { ok: true, text: '已交付' };
    },
  };
  const run = runtime.start(job, host);
  assert.deepEqual(await run.done, { outcome: 'completed' });
  assert.deepEqual(fake.calls, ['deliver 整理好了']);

  const req = model.gateway()?.calls[0];
  assert.ok(req !== undefined);
  assert.match(req.system ?? '', /你叫整理员，岗位：整理员。职责：整理文件/);
  const first = req.messages[0]?.content[0];
  assert.equal(first?.type === 'text' ? first.text : '', '把笔记按月份整理\n\n工作文件夹：/w');
  const types = (await eventsOf(a.journal)).map((e) => e.type);
  assert.ok(types.indexOf('model.call_started') < types.indexOf('tool.call_requested'));
  assert.ok(types.includes('tool.call_finished'));
  assert.equal(a.journal.view().assignments[assignmentId]?.status.value, 'completed');
  assert.deepEqual(await plugin.recover?.(a.ctxFor(RUNTIME_PLUGIN_ID)), []);
});

test('[Z-479] 装配：read_result 读 msg:<标识> 取被截短的消息全文，按 message.delivered 那次调用认分派；别的分派、没送达的读不到', async () => {
  const a = assembly();
  const full = `${'甲'.repeat(7_000)}完`;
  const stored = await a.journal.blobs.put(new TextEncoder().encode(full), 'text/plain; charset=utf-8');
  const messageId = a.ids.next('msg');
  const unsent = a.ids.next('msg');
  const { model } = await startPlugins(a, [
    { toolCalls: [{ name: 'read_result', args: { ref: `msg:${messageId}`, offset: 20_997 } }] },
    { toolCalls: [{ name: 'deliver', args: { summary: '读完了' } }] },
  ]);
  const solo = await soloStarted(a);
  await a.journal.append([draft('message.sent', {
    messageId, from: { kind: 'user' }, to: { kind: 'agent', agentId: SPEC.agentId }, kind: 'chat', summary: '很长的说明',
    body: { modelText: '甲甲甲', truncated: true, fullRef: stored }, route: 'next_call',
  }, USER, { rootTaskId: solo.taskId, agentId: SPEC.agentId })]);
  const runtime = facadeOf(a);
  assert.deepEqual(await runtime.start(solo.job, orchestratorHost(a, solo, [])).done, { outcome: 'completed' });
  assert.deepEqual(toolResults(model.gateway()?.calls[1]), [
    `【工具结果开始：read_result，来自 context】\nmsg:${messageId} 第 20997 至 21003 字节，共 21003 字节（已读完）\n甲完\n【工具结果结束】`,
  ]);

  const tools = await runtime.toolsetFor({
    agent: SPEC, assignment: { assignmentId: solo.assignmentId, purpose: 'work', role: 'solo' }, layers: ['fs'], workspace: '/w',
    model: { contextWindow: 9_000, maxOutputTokens: 100, input: { images: false }, tools: { supported: true, parallel: true, choice: true }, reasoning: { supported: false, canTurnOff: null, efforts: [], streams: null, replay: null }, params: { temperature: true, topP: true, stop: true }, caching: null, streamUsage: null },
  });
  const read = tools.find((t) => t.name === 'read_result');
  assert.ok(read !== undefined);
  const ctx = (assignmentId: typeof solo.assignmentId) => ({
    agentId: SPEC.agentId, assignmentId, toolCallId: a.ids.next('tcl'), rootTaskId: solo.taskId, layers: [], workspace: '/w',
    signal: new AbortController().signal, emitOutput: () => undefined, blobs: a.journal.blobs,
  });
  const other = await read.execute(read.validate({ ref: `msg:${messageId}` }), ctx(a.ids.next('asg')));
  const never = await read.execute(read.validate({ ref: `msg:${unsent}` }), ctx(solo.assignmentId));
  assert.equal(other.error?.kind, 'result_not_found');
  assert.equal(never.error?.kind, 'result_not_found');
});

test('builtin.runtime 的 recover：已开始的工具调用写中断（结果未知），已请求没开始的按 interrupted 拒绝，等待以 interrupted 结束', async () => {
  const a = assembly();
  const plugin = createRuntimePlugin();
  const { scope } = await soloStarted(a, '整理');
  const modelCallId = a.ids.next('mdl');
  const [running, pending] = [a.ids.next('tcl'), a.ids.next('tcl')];
  const waitId = a.ids.next('wai');
  const agent: ActorRef = { kind: 'agent', agentId: SPEC.agentId };
  const requested = (toolCallId: typeof running) => draft('tool.call_requested', {
    toolCallId, agentId: SPEC.agentId, modelCallId, tool: 'look', summary: '看一眼', argsHash: '0'.repeat(64), args: {}, category: 'fs_read', batchIndex: 0, batchSize: 2, readOnly: true, facts: {},
  }, agent, scope, toolCallId);
  const own = boundTo(a.journal, RUNTIME_PLUGIN_ID);
  await own.append([requested(running), requested(pending)]);
  await own.append([draft('tool.call_started', { toolCallId: running, summary: '看一眼' }, agent, scope, running)]);
  await own.append([draft('agent.waiting_started', { agentId: SPEC.agentId, waitId, on: { kind: 'reply', messageId: a.ids.next('msg'), fromAgentId: 'user' } }, agent, scope)]);
  const drafts = await plugin.recover?.(a.ctxFor(RUNTIME_PLUGIN_ID));
  assert.deepEqual(drafts?.map((d) => [d.type, d.data]), [
    ['tool.call_interrupted', { toolCallId: running, outcome: 'unknown' }],
    ['tool.call_rejected', { toolCallId: pending, by: 'interrupted' }],
    ['agent.waiting_ended', { agentId: SPEC.agentId, waitId, outcome: 'interrupted' }],
  ]);
  await own.append(drafts ?? []);
  assert.deepEqual(await plugin.recover?.(a.ctxFor(RUNTIME_PLUGIN_ID)), []);
});
