// Field commands and events.list, and then click the 04b..of the type of 05,01.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMAND_SHAPES, QUERY_LIST_PARAMS, QUERY_SHAPES, type Schema } from '../../src/index.js';

const TASK = 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV';
const AGENT = 'agt_01ARYZ6S41TSV4RRFFQ69G5FAV';
const MESSAGE = 'msg_01ARYZ6S41TSV4RRFFQ69G5FAV';
const APPROVAL = 'apr_01ARYZ6S41TSV4RRFFQ69G5FAV';

function accepts<T>(schema: Schema<T>, value: unknown): boolean {
  return schema.check(value).ok;
}

test('[CR-03] task.create：taskId 加 04b 的 CreateRootTaskInput；三种开工方式；不认识的字段 422', () => {
  const params = COMMAND_SHAPES['task.create'].params;
  const base = { taskId: TASK, request: '整理发票', workspace: 'out/tmp/run-1/work' };
  assert.equal(accepts(params, { ...base, mode: { kind: 'adhoc' } }), true);
  assert.equal(accepts(params, { ...base, mode: { kind: 'template', templateId: 'tmp_01ARYZ6S41TSV4RRFFQ69G5FAV' }, maxParallel: 2 }), true);
  assert.equal(accepts(params, { ...base, mode: { kind: 'solo', agentId: AGENT }, budget: { limitMicros: 5_000_000, currency: 'USD' } }), true);
  assert.equal(accepts(params, { ...base, mode: { kind: 'solo' } }), false);
  assert.equal(accepts(params, { ...base, mode: { kind: 'adhoc' }, team: 'x' }), false);
  assert.equal(accepts(params, { ...base, taskId: 'tsk_bad', mode: { kind: 'adhoc' } }), false);
  assert.equal(COMMAND_SHAPES['task.create'].result, undefined);
});

test('[CR-03] approval.resolve 带路径里的 approvalId 和 05 的 ApprovalAnswer；message.send 只用于回答提问', () => {
  const resolve = COMMAND_SHAPES['approval.resolve'].params;
  assert.equal(accepts(resolve, { approvalId: APPROVAL, answer: { kind: 'deny' } }), true);
  assert.equal(accepts(resolve, { approvalId: APPROVAL, answer: { kind: 'maybe' } }), false);
  assert.equal(accepts(resolve, { answer: { kind: 'deny' } }), false);
  const send = COMMAND_SHAPES['message.send'].params;
  assert.equal(accepts(send, { messageId: MESSAGE, inReplyTo: MESSAGE, body: '用第二个方案' }), true);
  assert.equal(accepts(send, { messageId: MESSAGE, body: '没有 inReplyTo' }), false);
});

test('[CR-03] agent.instruct 的 target 是委派或任务；intervention.stop 的 target 是 StopTarget', () => {
  const instruct = COMMAND_SHAPES['agent.instruct'].params;
  assert.equal(accepts(instruct, { agentId: AGENT, text: '先查价格' }), true);
  assert.equal(accepts(instruct, { agentId: AGENT, text: '先查价格', target: { taskId: TASK }, urgent: true }), true);
  assert.equal(accepts(instruct, { agentId: AGENT, text: '' }), false);
  const stop = COMMAND_SHAPES['intervention.stop'].params;
  assert.equal(accepts(stop, { target: { kind: 'root', rootTaskId: TASK } }), true);
  assert.equal(accepts(stop, { target: { kind: 'everything' } }), false);
});

test('[CR-03] events.list：按范围或按 seqs 取，两种不混；limit 至多 1000、seqs 至多 200；响应是 {events, headSeq, nextAfterSeq?}', () => {
  const { params, result } = QUERY_SHAPES['events.list'];
  assert.equal(accepts(params, {}), true);
  assert.equal(accepts(params, { afterSeq: 10, rootTaskId: TASK, types: ['task.created'], excludeTypes: ['model.delta'], limit: 1000 }), true);
  assert.equal(accepts(params, { limit: 1001 }), false);
  assert.equal(accepts(params, { seqs: [1, 2] }), true);
  assert.equal(accepts(params, { seqs: Array.from({ length: 201 }, (_, i) => i + 1) }), false);
  assert.equal(accepts(params, { seqs: [1], afterSeq: 0 }), false);
  assert.equal(accepts(params, { types: ['not a type'] }), false);
  assert.equal(accepts(result, { events: [], headSeq: 0 }), true);
  assert.equal(accepts(result, { events: [], headSeq: 3, nextAfterSeq: 3 }), true);
  assert.equal(accepts(result, { events: [{ seq: 1 }], headSeq: 1 }), false);
  assert.deepEqual(QUERY_LIST_PARAMS['events.list'], ['types', 'excludeTypes', 'seqs'], '查询串里只有一项时也要拆回数组');
});

test('[CR-03] 预算两种写法：task.create 的 budget 与 budget.set 的 { budget } 都是 BudgetInput 或 unlimited（Z-370、Z-342）', () => {
  const create = COMMAND_SHAPES['task.create'].params;
  const base = { taskId: TASK, request: '整理发票', workspace: 'out/tmp/run-1/work', mode: { kind: 'adhoc' } };
  assert.equal(accepts(create, { ...base, budget: 'unlimited' }), true);
  assert.equal(accepts(create, { ...base, budget: { limitMicros: 1, currency: 'CNY', warnPermille: 800, fxRates: { USD: 7_100_000 } } }), true);
  assert.equal(accepts(create, { ...base, budget: 'none' }), false);
  const set = COMMAND_SHAPES['budget.set'].params;
  assert.equal(accepts(set, { rootTaskId: TASK, budget: 'unlimited' }), true);
  assert.equal(accepts(set, { rootTaskId: TASK, budget: { limitMicros: 2_000_000, currency: 'USD' } }), true);
  assert.equal(accepts(set, { rootTaskId: TASK, limitMicros: 2_000_000, currency: 'USD' }), false, '不包成 { budget } 的算错');
  assert.equal(accepts(set, { rootTaskId: TASK, budget: null }), false);
  assert.equal(COMMAND_SHAPES['budget.set'].result, undefined);
});

test('[CR-03] workspace.listUsed 回 04b 的 UsedWorkspace[]；models.list 回 03 的 ModelSummary[]，images 可以是 null（Z-342、Z-379）', () => {
  const used = QUERY_SHAPES['workspace.listUsed'];
  assert.equal(accepts(used.params, {}), true);
  assert.equal(accepts(used.result, [{ path: 'out/tmp/run-1/work', lastUsedAt: 5, lastRootTaskId: TASK, rootTaskCount: 2 }]), true);
  assert.equal(accepts(used.result, [{ path: '', lastUsedAt: 5, lastRootTaskId: TASK, rootTaskCount: 2 }]), false);
  const models = QUERY_SHAPES['models.list'];
  const summary = {
    ref: { providerId: 'deepseek', modelId: 'm1' }, displayName: 'M1', providerName: 'P', brand: 'b', kind: 'cloud',
    ready: false, problems: ['no_credentials'], images: null,
  };
  assert.equal(accepts(models.params, {}), true);
  assert.equal(accepts(models.result, [summary, { ...summary, images: true }]), true);
  assert.equal(accepts(models.result, [{ ...summary, images: 'maybe' }]), false);
  assert.equal(accepts(models.result, [{ ...summary, problems: ['broken'] }]), false);
  assert.equal(accepts(models.result, [{ ...summary, problems: ['wire_missing'] }, { ...summary, problems: ['not_configured'] }]), true, '契约的两个新问题码（公告 22:20）');
});

test('[CR-03] team.list 回 04b 的 TeamTemplateEntry[]：模板，或标出取不到的来源', () => {
  const { params, result } = QUERY_SHAPES['team.list'];
  const slot = { slotId: 'lead', name: '主管', role: { title: '主管', duties: '拆分任务' }, layers: [], skills: 'all', mcpServers: [] };
  const template = { templateId: 'tmp_01ARYZ6S41TSV4RRFFQ69G5FAV', name: '写作', source: 'preset', version: 1, lead: slot, members: [] };
  assert.equal(accepts(params, {}), true);
  assert.equal(accepts(result, [{ sourceId: 'preset', template }, { sourceId: 'x.team', unavailable: { reason: 'timeout' } }]), true);
  assert.equal(accepts(result, [{ sourceId: 'preset', template: { ...template, source: 'third' } }]), false);
  assert.equal(accepts(result, [{ sourceId: 'x.team', unavailable: { reason: 'gone' } }]), false);
});

test('[Z-420] prices.setManual 的请求体是 { entries: PriceEntry[] }：条目按 protocol 的 priceEntry 校验，不包成 entries 的、条目不合格的都算错', () => {
  const set = COMMAND_SHAPES['prices.setManual'].params;
  const entry = {
    model: { providerId: 'deepseek', modelId: 'deepseek-chat' }, currency: 'CNY', perMTok: { input: 2_000_000, output: 8_000_000 },
    timeOfDay: { utcOffset: '+08:00', basePermille: 500, windows: [{ weekdays: [6, 7], from: '22:00', to: '24:00', permille: 1000 }] },
    source: { kind: 'manual', sourceId: 'manual', version: '1', enteredAt: 1_762_000_000_000 },
  };
  assert.equal(accepts(set, { entries: [entry] }), true);
  assert.equal(accepts(set, { entries: [] }), true, '清空手填价格');
  assert.equal(accepts(set, [entry]), false, '不包成 { entries } 的算错');
  assert.equal(accepts(set, { entries: [{ ...entry, perMTok: { input: 1.5, output: 1 } }] }), false, '单价要是整数');
  assert.equal(accepts(set, { entries: [entry], extra: 1 }), false, '不认识的字段算错');
  assert.equal(COMMAND_SHAPES['prices.setManual'].result, undefined);
});

test('[Z-456] 模型设置的四条命令：secret.set、provider.save、provider.test、models.setDefault 的请求按 08 第 6 节、03 的类型校验', () => {
  const secret = COMMAND_SHAPES['secret.set'].params;
  assert.equal(accepts(secret, { slot: 'provider:deepseek', value: 'sk-test' }), true);
  assert.equal(accepts(secret, { slot: 'provider:deepseek', value: '' }), false, '空值不收');
  assert.equal(accepts(secret, { slot: 'provider:deepseek', value: 'x'.repeat(16 * 1024 + 1) }), false, '值不超过 16 KB');
  assert.equal(accepts(secret, { slot: 'Provider DeepSeek', value: 'sk-test' }), false, '密钥位要合格');
  assert.equal(COMMAND_SHAPES['secret.set'].result, undefined, '只写不读：响应里没有值');

  const save = COMMAND_SHAPES['provider.save'].params;
  const config = {
    providerId: 'deepseek', displayName: 'DeepSeek', kind: 'cloud', enabled: true, origin: { catalog: 'deepseek', catalogVersion: '1' },
    brand: 'deepseek', defaultAvatar: null, wireFormat: 'openai_chat', baseUrl: 'https://api.deepseek.com/', auth: { scheme: 'api_key', secretSlot: 'provider:deepseek' },
    compat: {}, models: [{ modelId: 'deepseek-chat', displayName: 'DeepSeek Chat', enabled: true, caps: {} }],
  };
  assert.equal(accepts(save, config), true, '请求体就是 03 的 ProviderConfig（providerId 在路径里，gateway 合回来）');
  assert.equal(accepts(save, { ...config, configHash: 'a'.repeat(64) }), false, '摘要由服务端算，请求里带算错');
  assert.equal(accepts(COMMAND_SHAPES['provider.save'].result, { configHash: 'b'.repeat(64) }), true);

  const probe = COMMAND_SHAPES['provider.test'].params;
  assert.equal(accepts(probe, { providerId: 'deepseek', modelId: 'deepseek-chat' }), true, '03 的 testConnection(ref: ModelRef)');
  assert.equal(accepts(probe, { providerId: 'deepseek' }), false, '要说测哪个模型');
  assert.equal(COMMAND_SHAPES['provider.test'].result, undefined, '回 202，结果在 provider.connection_tested 里');

  const pick = COMMAND_SHAPES['models.setDefault'].params;
  assert.equal(accepts(pick, { modelRef: { providerId: 'deepseek', modelId: 'deepseek-chat' } }), true);
  assert.equal(accepts(pick, { modelRef: null }), true, 'null 是不设默认');
  assert.equal(accepts(pick, {}), false);
  assert.equal(COMMAND_SHAPES['models.setDefault'].result, undefined);
});

test('[Z-456] catalog.providers 的回应：每家预置服务商的标识、名字、密钥位和现成的配置模板（03 的 CatalogProviderOffer），模板原样交给 provider.save', () => {
  const { params, result } = QUERY_SHAPES['catalog.providers'];
  assert.equal(accepts(params, {}), true);
  assert.equal(accepts(params, { kind: 'cloud' }), false, '不带参数');
  const template = {
    providerId: 'deepseek', displayName: 'DeepSeek', kind: 'cloud', enabled: true, origin: { catalog: 'deepseek', catalogVersion: '1' },
    brand: 'deepseek', defaultAvatar: null, wireFormat: 'openai_chat', baseUrl: 'https://api.deepseek.com/', auth: { scheme: 'api_key', secretSlot: 'provider:deepseek' },
    compat: {}, models: [{ modelId: 'deepseek-chat', displayName: 'DeepSeek Chat', enabled: true, caps: {} }],
  };
  const offer = {
    providerId: 'deepseek', displayName: 'DeepSeek', kind: 'cloud', brand: 'deepseek', auth: 'api_key', keyHelpUrl: 'https://platform.deepseek.com/api_keys',
    secretSlot: 'provider:deepseek', wireFormats: ['openai_chat', 'anthropic_messages'], configured: false, template,
    models: [{ modelId: 'deepseek-chat', displayName: 'DeepSeek Chat', images: false }, { modelId: 'deepseek-reasoner', displayName: 'DeepSeek Reasoner', images: null }],
  };
  assert.equal(accepts(result, [offer]), true);
  assert.equal(accepts(result, []), true);
  assert.equal(accepts(result, [{ ...offer, auth: 'none', secretSlot: null }]), true, '本地服务不要密钥');
  assert.equal(accepts(result, [{ ...offer, extra: 1 }]), true, '回应多出的字段忽略（08 第 2.1 节）');
  assert.equal(accepts(result, [{ ...offer, wireFormats: ['test.scripted'] }]), false, '目录里只有三种写法');
  assert.equal(accepts(result, [{ ...offer, template: { ...template, baseUrl: '' } }]), false, '模板要是合格的 ProviderConfig');
  assert.equal(accepts(result, [{ ...offer, models: [{ modelId: 'x', displayName: 'X' }] }]), false, 'images 要写，没写是 null');
});

test('[08-6.3] secrets.status：只有密钥位的元数据和密钥库的健康状况（03 的 status()、health()），没有值；多出的字段忽略', () => {
  const { params, result } = QUERY_SHAPES['secrets.status'];
  assert.equal(accepts(params, {}), true);
  const health = { usable: true, masterKeySource: 'local_file', protectedByOs: false };
  const slot = { slot: 'provider:deepseek', setAt: 1_767_225_600_000, fingerprint: 'fp-1' };
  assert.equal(accepts(result, { slots: [slot], health }), true);
  assert.equal(accepts(result, { slots: [], health: { ...health, usable: false, problem: '主密钥读不出来' } }), true);
  assert.equal(accepts(result, { slots: [{ ...slot, extra: 1 }], health, extra: 1 }), true, '回应多出的字段忽略（08 第 2.1 节）');
  assert.equal(accepts(result, { slots: [{ ...slot, slot: 'not a slot' }], health }), false, '密钥位要合格');
  assert.equal(accepts(result, { slots: [slot], health: { ...health, masterKeySource: 'cloud' } }), false, '主密钥来源只有四种');
  assert.equal(accepts(result, { slots: [slot] }), false, 'health 要有');
});

test('[Z-478] task.resume：只有路径里的 rootTaskId（04b 的 Orchestrator.resume），请求体没有别的字段；回已执行，不带数据', () => {
  const { params, result } = COMMAND_SHAPES['task.resume'];
  assert.equal(accepts(params, { rootTaskId: TASK }), true);
  assert.equal(accepts(params, {}), false, 'rootTaskId 要有');
  assert.equal(accepts(params, { rootTaskId: AGENT }), false, '要是任务标识');
  assert.equal(accepts(params, { rootTaskId: TASK, speed: 2 }), false, '不认识的字段 422');
  assert.equal(result, undefined);
});

test('[C-92] task.pause：只有路径里的 rootTaskId（04b 的 Orchestrator.pause），请求体没有别的字段；回已执行，不带数据', () => {
  const { params, result } = COMMAND_SHAPES['task.pause'];
  assert.equal(accepts(params, { rootTaskId: TASK }), true);
  assert.equal(accepts(params, {}), false, 'rootTaskId 要有');
  assert.equal(accepts(params, { rootTaskId: TASK, reason: 'user' }), false, '不认识的字段 422');
  assert.equal(result, undefined);
});
