// 带样例数据的预览（P1-25）用的样例世界：一个任务、一个 Agent、几条对话（含一条等回答的提问、一条已作废的提问）、一张待批的审批卡片，加设置里“模型”一页的一家样例服务商。
// 不是手写的状态：写成真的事件草稿，交给 testkit 的 MemoryJournal 按核心目录校验、盖章，再用 B 的推算规则推出 WorldState，
// 所以快照一定合法（readWorldSnapshot 认得），依据面板要取的事件也是真的信封。
// 内容明显是假的：名字、路径、文字都带“样例”，没有真实产品名、人名、路径；Agent 的形象用内置的假图标识（不碰 assets/locked/）。
// 只在 tools/ 里：预览包构建时把它生成的 JSON 当数据写进去，正式构建（build:ui）不经过这里。
import { FakeClock, MemoryJournal, SeededIds, markTestOnly } from '@product/testkit';
import { createWorldProjection, readWorldSnapshot } from '@product/projection';
import {
  coreEventCatalog, type EpochMs, type EventDraft, type EventEnvelope, type EventType, type JsonValue, type ModelSummary, type QueryMap, type Scope, type Snapshot,
} from '@product/protocol';

markTestOnly('@@test-only@@/ui-sample');

type Provider = QueryMap['catalog.providers']['result'][number];

export interface SampleData {
  readonly snapshot: Snapshot; readonly events: readonly EventEnvelope[]; readonly serverTime: EpochMs; readonly models: readonly ModelSummary[];
  readonly providers: readonly Provider[];
}

const ULID = '01ARYZ6S41TSV4RRFFQ69G5F';
const AGT = `agt_${ULID}A1`;
const ROOT = `tsk_${ULID}R1`;
const A1 = `asg_${ULID}S1`;
const A2 = `asg_${ULID}S2`;
const T1 = `tcl_${ULID}T1`;
const T2 = `tcl_${ULID}T2`;
const APR = `apr_${ULID}P1`;
const MDL = `mdl_${ULID}C1`;
const Q1 = `msg_${ULID}Q1`;
const Q2 = `msg_${ULID}Q2`;
const U1 = `msg_${ULID}W1`;
const MODEL = { providerId: 'sample', modelId: '样例模型' };
const HASH = 'a'.repeat(64);
const WORKSPACE = '/样例/工作文件夹';

const SECOND = 1000;

interface Extra { scope?: Scope; corr?: string; actor?: EventDraft['actor']; provenance?: EventDraft['provenance'] }

export async function buildSample(): Promise<SampleData> {
  const clock = new FakeClock();
  const projection = createWorldProjection({ checkBasis: true });
  const journal = new MemoryJournal({
    clock, ids: new SeededIds({ seed: 7, clock }), catalog: coreEventCatalog,
    projection: { projectionVersion: projection.projectionVersion, initial: () => projection.initial(), apply: (state, event) => projection.apply(state, event) },
  });
  const emit = async (type: EventType, data: JsonValue, extra: Extra = {}): Promise<void> => {
    const producer = coreEventCatalog.get(type)?.producers[0] ?? 'runtime';
    const draft: EventDraft = {
      type, provenance: extra.provenance ?? 'observed', actor: extra.actor ?? { kind: 'system', module: producer }, scope: extra.scope ?? {}, data,
      ...(extra.corr === undefined ? {} : { corr: extra.corr }),
    };
    await journal.appendAs({ plugin: `builtin.${producer}`, version: '0.1.0' }, [draft]);
  };
  const wait = (seconds: number): void => { clock.jump(seconds * SECOND); };
  const agent = { kind: 'agent', agentId: AGT } as const;
  const user = { kind: 'user' } as const;

  await emit('agent.created', {
    agentId: AGT, name: '【样例】小甲', role: { title: '样例助手', duties: '这是一个样例角色，只用来看界面' }, modelRef: null, avatarRef: 'builtin.sample',
    avatarPinned: false, origin: 'default', layers: [], skills: 'all', mcpServers: [], providerId: 'builtin',
    permissionCeiling: { maxMode: 'workspace_auto', layers: [], apps: 'any', mcpServers: 'any' },
  });
  wait(1);
  await emit('provider.default_model_set', { modelRef: MODEL });
  wait(4);
  await emit('task.created', {
    taskId: ROOT, parentId: null, title: '【样例】整理资料', request: '【样例】把样例文件夹里的资料整理成一页摘要', workspace: WORKSPACE,
    team: { source: 'none' }, start: 'solo', leadAgentId: AGT, maxParallel: 1,
  }, { scope: { rootTaskId: ROOT, taskId: ROOT }, actor: user });
  wait(1);
  await emit('assignment.created', {
    assignmentId: A1, taskId: ROOT, assigneeAgentId: AGT, requester: { kind: 'user' }, purpose: 'work', attempt: 1, provider: 'builtin', reason: 'initial',
    modelRef: MODEL, layers: [],
  }, { scope: { rootTaskId: ROOT, taskId: ROOT, agentId: AGT, assignmentId: A1 } });
  wait(1);
  await emit('assignment.started', { assignmentId: A1 }, { scope: { rootTaskId: ROOT, taskId: ROOT, agentId: AGT, assignmentId: A1 } });
  wait(10);
  const inA1: Scope = { rootTaskId: ROOT, taskId: ROOT, agentId: AGT, assignmentId: A1 };
  await emit('tool.call_requested', {
    toolCallId: T1, agentId: AGT, modelCallId: MDL, tool: 'sample.list', category: 'fs_read', args: {}, summary: '【样例】列出样例文件夹', batchIndex: 0, batchSize: 1,
    providerId: 'builtin', readOnly: true, facts: {}, argsHash: HASH,
  }, { scope: inA1, corr: T1 });
  wait(1);
  await emit('tool.call_started', { toolCallId: T1, summary: '【样例】列出样例文件夹' }, { scope: inA1, corr: T1 });
  wait(22);
  await emit('message.sent', {
    messageId: Q1, from: agent, to: user, kind: 'question', summary: '【样例】摘要用哪种格式？', body: '【样例】摘要写成清单，还是写成一段话？', route: 'user',
  }, { scope: inA1 });
  wait(30);
  await emit('tool.call_interrupted', { toolCallId: T1, outcome: 'unknown' }, { scope: inA1, corr: T1 });
  await emit('assignment.failed', { assignmentId: A1, error: { kind: 'gave_up', message: '【样例】这次放弃了' } }, { scope: inA1 });
  wait(40);
  const inA2: Scope = { rootTaskId: ROOT, taskId: ROOT, agentId: AGT, assignmentId: A2 };
  await emit('assignment.created', {
    assignmentId: A2, taskId: ROOT, assigneeAgentId: AGT, requester: { kind: 'user' }, purpose: 'work', attempt: 2, provider: 'builtin', reason: 'retry',
    modelRef: MODEL, layers: [],
  }, { scope: inA2 });
  wait(1);
  await emit('assignment.started', { assignmentId: A2 }, { scope: inA2 });
  wait(10);
  await emit('message.sent', {
    messageId: U1, from: user, to: agent, kind: 'chat', summary: '【样例】继续', body: '【样例】前一个问题不用管了，继续做', route: 'next_call',
  }, { actor: user });
  wait(5);
  // 一条补充指示：样例里没有后续的模型调用，所以对话里写“还没看到”。
  await emit('intervention.instruction_added', { agentId: AGT, text: '【样例】摘要不要超过一页', target: { taskId: ROOT }, urgent: false }, { scope: inA2, actor: user });
  wait(15);
  await emit('tool.call_requested', {
    toolCallId: T2, agentId: AGT, modelCallId: MDL, tool: 'sample.write_outside', category: 'fs_outside', args: {}, summary: '【样例】把摘要存到工作文件夹外', batchIndex: 0,
    batchSize: 1, providerId: 'builtin', readOnly: false, facts: {}, argsHash: HASH,
  }, { scope: inA2, corr: T2 });
  wait(1);
  await emit('approval.requested', {
    approvalId: APR, kind: 'action', agentId: AGT, rootTaskId: ROOT, toolCallId: T2, call: { tool: 'sample.write_outside', argsHash: HASH, assignmentId: A2 },
    subject: { kind: 'tool_call', stage: 'pre' },
    action: { summary: '把整理好的摘要保存到工作文件夹外', category: 'fs_outside', target: { kind: 'path', path: '/样例/桌面/摘要.md', op: 'write' }, items: [], facts: [] },
    consequence: { text: '会在工作文件夹外新建或改动这个文件；本产品不做文件回滚', reversible: 'no' }, rule: 'C-40.1',
    options: {
      answers: ['approve', 'deny'], scopes: ['once', 'task', 'always'],
      objects: [{ default: { kind: 'path', category: 'fs_outside', root: '/样例/桌面/摘要.md', subtree: false, ops: ['write'] }, wider: { kind: 'path', category: 'fs_outside', root: '/样例/桌面', subtree: true, ops: ['write'] } }],
    },
    route: 'user', group: 'sample-group-1',
  }, { scope: inA2, corr: T2 });
  wait(30);
  await emit('message.sent', {
    messageId: Q2, from: agent, to: user, kind: 'question', summary: '【样例】要不要把资料翻成英文？', body: '【样例】摘要需要附一份英文版吗？', route: 'user',
  }, { scope: inA2 });

  const snapshot = await journal.snapshot();
  const checked = readWorldSnapshot(snapshot);
  if (!checked.ok) throw new Error(`样例状态没有通过快照校验：${checked.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}`);
  const events: EventEnvelope[] = [];
  for await (const event of journal.read({})) events.push(event);
  // 服务器时间取最后一条事件之后两分钟：“已等”从这里算起，卡片上能看到等了一会儿。
  const last = events.at(-1);
  // 模型列表：显示名和模型标识不同，预览里才看得出“写显示名”。
  const models: ModelSummary[] = [{ ref: MODEL, displayName: '样例模型 V1', providerName: '样例服务商', brand: 'sample', kind: 'other', ready: true, problems: [], images: null }];
  return { snapshot, events, serverTime: (last?.ts ?? clock.now()) + 120 * SECOND, models, providers: [SAMPLE_PROVIDER] };
}

// 设置里“模型”一页的预置服务商：样例服务商已经配过（上面的模型列表里有它，密钥就显示“已设置”）；模板只是形状对，预览里命令一律被拒。
const SAMPLE_PROVIDER: Provider = {
  providerId: MODEL.providerId, displayName: '样例服务商', kind: 'other', brand: 'sample', auth: 'api_key', keyHelpUrl: '', secretSlot: 'provider:sample',
  wireFormats: ['anthropic_messages'], configured: true,
  models: [{ modelId: MODEL.modelId, displayName: '样例模型 V1', images: null }],
  template: {
    providerId: MODEL.providerId, displayName: '样例服务商', kind: 'other', enabled: true, origin: 'custom', brand: 'sample', defaultAvatar: null,
    wireFormat: 'anthropic_messages', baseUrl: 'https://sample.invalid/v1', auth: { scheme: 'api_key', secretSlot: 'provider:sample' }, compat: {},
    models: [{ modelId: MODEL.modelId, displayName: '样例模型 V1', enabled: true, caps: {} }],
  },
};
