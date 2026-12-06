// Default Agent: Active Agent When none of them are ready, write a system to start.agent.created (origin default, modelRef null)
// Build Assigned agent.modelRef♪ Default model, no or no action taken 03 Section 8.7 refuses and does not write events; follows default model, no nail image followed by default model for image change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OrchestratorError } from '@product/contracts';
import type { ModelRef, PackId, ProviderConfiguredData, SourceRef } from '@product/protocol';
import { avatarFor } from '../src/default-agent.js';
import { events, FakeRuntime, MODEL, only, orchestratorFor, rig, settle, summary, types, USER, type Rig } from './rig.js';

const MODELS: SourceRef = { plugin: 'builtin.models', version: '0.0.0' };
const OTHER_MODEL: ModelRef = { providerId: 'fake', modelId: 'n' };

function config(defaultAvatar: PackId | null, kind: ProviderConfiguredData['kind'] = 'cloud'): ProviderConfiguredData {
  return {
    providerId: 'fake', displayName: '假服务商', kind, enabled: true, origin: 'custom', brand: 'other', defaultAvatar, wireFormat: 'openai_chat',
    baseUrl: 'http://127.0.0.1:9/v1', auth: { scheme: 'none' }, compat: {}, models: [{ modelId: 'm', displayName: 'm', enabled: true, caps: {} }],
    configHash: 'a'.repeat(64),
  };
}

async function setDefault(r: Rig, modelRef: ModelRef | null): Promise<void> {
  await r.journal.appendAs(MODELS, [{ type: 'provider.default_model_set', provenance: 'observed', actor: USER, scope: {}, data: { modelRef } }]);
}

test('[P1-18] 没有在职 Agent 时就绪写一条系统发起的默认 Agent；重启后不再写；defaultAgentId 拿到它', async () => {
  const r = await rig(21, { agent: false });
  assert.equal(r.orch.defaultAgentId(), null);
  await r.orch.begin();
  const written = await events(r.journal);
  assert.deepEqual(types(written), ['agent.created']);
  const created = only(written, 'agent.created');
  assert.deepEqual(created.actor, { kind: 'system', module: 'orchestrator' });
  const data = created.data;
  assert.equal(data.name, '助手');
  assert.equal(data.origin, 'default');
  assert.equal(data.modelRef, null);
  assert.equal(data.avatarRef, 'builtin.other', '还没设默认模型用“其他模型”');
  assert.equal(data.avatarPinned, false);
  assert.equal(data.providerId, 'builtin');
  assert.equal(data.parentAgentId, undefined);
  assert.deepEqual(data.permissionCeiling, { maxMode: 'full_access', layers: ['fs', 'browser', 'desktop'], apps: 'any', mcpServers: 'any' });
  assert.equal(r.orch.defaultAgentId(), data.agentId);
  await r.orch.shutdown();

  const again = orchestratorFor(r.journal, r.clock, r.ids, new FakeRuntime());
  await again.begin();
  assert.equal((await events(r.journal)).length, 1, '重启不重复写');
  assert.equal(again.defaultAgentId(), data.agentId);
  await again.shutdown();
});

test('有在职的 Agent 就不建；只剩归档的照样建', async () => {
  const r = await rig(22);
  const head = r.journal.head();
  await r.orch.begin();
  assert.equal(r.journal.head(), head);
  assert.equal(r.orch.defaultAgentId(), null, '内置的 origin 是 builtin，不算默认 Agent');
  await r.orch.shutdown();

  await r.journal.append([{ type: 'agent.archived', provenance: 'observed', actor: USER, scope: { agentId: r.agentId }, data: { agentId: r.agentId } }]);
  const again = orchestratorFor(r.journal, r.clock, r.ids, new FakeRuntime());
  await again.begin();
  assert.deepEqual(types(await events(r.journal, r.journal.head())), ['agent.created']);
  assert.notEqual(again.defaultAgentId(), null);
  await again.shutdown();
});

test('跟随默认模型：没设、不可用都拒绝且不写事件；可用时 assignment.created 记下当时的默认模型', async () => {
  const r = await rig(23, { agent: false });
  await r.orch.begin();
  const agentId = r.orch.defaultAgentId();
  assert.ok(agentId !== null);
  const input = { request: '整理笔记', workspace: r.workspace, mode: { kind: 'solo' as const, agentId } };
  let head = r.journal.head();
  await assert.rejects(
    r.orch.createRootTask({ ...input, taskId: r.ids.next('tsk') }, USER),
    (e: OrchestratorError) => e.code === 'precondition_failed' && e.domain === 'default_model_not_set' && e.current === undefined,
  );
  assert.equal(r.journal.head(), head);

  await setDefault(r, OTHER_MODEL);
  r.models.push(summary(OTHER_MODEL, false));
  await settle();
  head = r.journal.head();
  await assert.rejects(
    r.orch.createRootTask({ ...input, taskId: r.ids.next('tsk') }, USER),
    (e: OrchestratorError) => e.code === 'precondition_failed' && e.domain === 'default_model_unavailable'
      && JSON.stringify(e.current) === JSON.stringify({ problems: ['no_credentials'] }) && JSON.stringify(e.problems) === JSON.stringify(['no_credentials']),
  );
  assert.equal(r.journal.head(), head);

  await setDefault(r, MODEL);
  await settle();
  head = r.journal.head();
  await r.orch.createRootTask({ ...input, taskId: r.ids.next('tsk') }, USER);
  await settle();
  const created = only(await events(r.journal, head + 1), 'assignment.created');
  assert.deepEqual(created.data.modelRef, MODEL);
  assert.deepEqual(r.runtime.last().job.modelRef, MODEL);
  await r.orch.shutdown();
});

test('缺密钥时拒绝开工的原文是「未配置密钥」；别的问题仍是「默认模型现在用不了」；不写事件、不启动做事循环', async () => {
  const r = await rig(25, { agent: false });
  await r.orch.begin();
  const agentId = r.orch.defaultAgentId();
  assert.ok(agentId !== null);
  const input = { request: '整理笔记', workspace: r.workspace, mode: { kind: 'solo' as const, agentId } };
  await setDefault(r, OTHER_MODEL);
  const listed = summary(OTHER_MODEL, false);
  r.models.push(listed);
  await settle();

  const head = r.journal.head();
  await assert.rejects(
    r.orch.createRootTask({ ...input, taskId: r.ids.next('tsk') }, USER),
    (e: OrchestratorError) => e.code === 'precondition_failed' && e.domain === 'default_model_unavailable' && e.message === '未配置密钥'
      && JSON.stringify(e.current) === JSON.stringify({ problems: ['no_credentials'] }) && JSON.stringify(e.problems) === JSON.stringify(['no_credentials']),
  );
  assert.equal(r.journal.head(), head, '拒绝开工不写事件');
  assert.equal(r.runtime.runs.length, 0, '请求不发出');

  listed.problems = ['no_credentials', 'key_store_locked'];
  const mixed = r.journal.head();
  await assert.rejects(
    r.orch.createRootTask({ ...input, taskId: r.ids.next('tsk') }, USER),
    (e: OrchestratorError) => e.code === 'precondition_failed' && e.domain === 'default_model_unavailable' && e.message === '默认模型现在用不了'
      && JSON.stringify(e.problems) === JSON.stringify(['no_credentials', 'key_store_locked']),
  );
  assert.equal(r.journal.head(), mixed);
  assert.equal(r.runtime.runs.length, 0);

  listed.problems = ['disabled'];
  await assert.rejects(
    r.orch.createRootTask({ ...input, taskId: r.ids.next('tsk') }, USER),
    (e: OrchestratorError) => e.message === '默认模型现在用不了' && JSON.stringify(e.problems) === JSON.stringify(['disabled']),
  );
  assert.equal(r.runtime.runs.length, 0);
  await r.orch.shutdown();
});

test('形象：默认模型变了，跟随的、没钉形象的 Agent 由系统补一条 agent.updated 换成服务商的默认形象；重启时也核对', async () => {
  const r = await rig(24, { agent: false });
  await r.journal.appendAs(MODELS, [{ type: 'provider.configured', provenance: 'observed', actor: USER, scope: {}, data: config('builtin.deepseek') }]);
  await r.orch.begin();
  const agentId = r.orch.defaultAgentId();
  let head = r.journal.head();
  await setDefault(r, MODEL);
  await settle();
  const updated = only(await events(r.journal, head + 2), 'agent.updated');
  assert.deepEqual(updated.actor, { kind: 'system', module: 'orchestrator' });
  assert.deepEqual(updated.data, { agentId, changes: { avatarRef: 'builtin.deepseek' } });
  await r.orch.shutdown();

  await setDefault(r, null);
  head = r.journal.head();
  const again = orchestratorFor(r.journal, r.clock, r.ids, new FakeRuntime());
  await again.begin();
  assert.deepEqual(only(await events(r.journal, head + 1), 'agent.updated').data.changes, { avatarRef: 'builtin.other' }, '服务停着时清掉了默认模型');
  await again.shutdown();
});

test('形象规则：服务商有 defaultAvatar 用它；没有的本地模型用“本地模型”，云服务和自定义接口用“其他模型”；没设默认模型用“其他模型”', () => {
  const of = (c: ProviderConfiguredData): Map<string, ProviderConfiguredData> => new Map([[c.providerId, c]]);
  assert.equal(avatarFor(MODEL, of(config('builtin.deepseek'))), 'builtin.deepseek');
  assert.equal(avatarFor(MODEL, of(config(null, 'local'))), 'builtin.local');
  assert.equal(avatarFor(MODEL, of(config(null, 'other'))), 'builtin.other');
  assert.equal(avatarFor(MODEL, new Map()), 'builtin.other');
  assert.equal(avatarFor(null, of(config('builtin.deepseek'))), 'builtin.other');
});
