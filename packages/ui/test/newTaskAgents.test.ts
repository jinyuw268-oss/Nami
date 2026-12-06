import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentState, WorldState } from '@product/projection';
import type { AgentId } from '@product/protocol';
import { defaultAgentId, modelText, readDefaultModel, selectNewTaskAgents } from '../src/store/select/newTaskAgents.js';
import { tracked, world } from './support/chatFixtures.js';
import type { ModelSummary } from '@product/protocol';

// 07 Section 5.4, 5.6: Hand over to a certain person Agent Can not open message origin- Yes.default" On duty Agent If you don't, you can choose the first one.
// Model column: Specific model descriptions; modelRef Yes null The "following default models" is not written yet.
// B4 Merged: modelRef Can null, origin Yes.default'There's a world.defaultModel (with tracers)ModelRef | null).

const id = (n: number): AgentId => `agt_${String(n).padStart(26, '0')}` as AgentId;

function agentState(spec: Record<string, unknown>, archived = false): AgentState {
  return {
    spec: tracked({ name: `助手${String(spec.n ?? '')}`, role: 'general', ...spec } as never, 1), archived, seat: tracked(null, 1), open: [], waits: {},
    takeover: tracked(null, 1), memoryHead: tracked(null, 1), memoryChangeCount: 0,
  };
}
const model = (modelId: string) => ({ providerId: 'p', modelId });
const withDefault = (w: WorldState, value: WorldState['defaultModel']): WorldState => ({ ...w, defaultModel: value });

test('[E-01] 默认选 origin 为 default 的在职 Agent；没有就选列表里第一个；已归档的不列', () => {
  const w = world({ agents: {
    [id(1)]: agentState({ origin: 'custom', modelRef: model('m1') }),
    [id(2)]: agentState({ origin: 'default', modelRef: null }),
    [id(3)]: agentState({ origin: 'default', modelRef: null }, true),
  } });
  const agents = selectNewTaskAgents(w);
  assert.deepEqual(agents.map((agent) => agent.agentId), [id(1), id(2)]);
  assert.equal(defaultAgentId(agents), id(2));
  const none = world({ agents: { [id(1)]: agentState({ origin: 'custom', modelRef: model('m1') }), [id(2)]: agentState({ origin: 'custom', modelRef: model('m2') }) } });
  assert.equal(defaultAgentId(selectNewTaskAgents(none)), id(1), '没有 origin 为 default 的：选第一个');
  assert.equal(defaultAgentId(selectNewTaskAgents(world({}))), undefined);
});

test('[E-01] 模型一栏：具体模型写模型名；modelRef 为 null 的写“跟随默认模型”', () => {
  const w = world({ agents: { [id(1)]: agentState({ origin: 'custom', modelRef: model('deepseek-v4') }), [id(2)]: agentState({ origin: 'default', modelRef: null }) } });
  const [own, follow] = selectNewTaskAgents(w);
  assert.deepEqual(own?.model, { kind: 'own', text: 'deepseek-v4' });
  assert.equal(modelText(own?.model ?? { kind: 'own', text: '' }), 'deepseek-v4');
  assert.deepEqual(follow?.model, { kind: 'follow', current: null }, '世界里默认模型初值是 null：还没设');
  assert.equal(modelText(follow?.model ?? { kind: 'own', text: '' }), '跟随默认模型 · 还没设');
});

test('[E-01] 跟随默认模型：后面跟现在的默认模型；还没设写“还没设”', () => {
  const agents = { [id(2)]: agentState({ origin: 'default', modelRef: null }) };
  const set = selectNewTaskAgents(withDefault(world({ agents }), tracked(model('deepseek-v4'), 3)));
  assert.equal(modelText(set[0]?.model ?? { kind: 'own', text: '' }), '跟随默认模型 · deepseek-v4');
  const unset = selectNewTaskAgents(withDefault(world({ agents }), tracked(null, 3)));
  assert.equal(modelText(unset[0]?.model ?? { kind: 'own', text: '' }), '跟随默认模型 · 还没设');
  assert.equal(readDefaultModel(withDefault(world({}), tracked(model('m'), 3))), 'm');
  assert.equal(readDefaultModel(world({})), null);
});

const named = (modelId: string, displayName: string): ModelSummary => ({
  ref: { providerId: 'p', modelId }, displayName, providerName: 'P', brand: 'p', kind: 'cloud', ready: true, problems: [], images: null,
});

test('[E-01] 模型一栏写显示名（models.list 的 displayName），取不到才退回模型标识', () => {
  const w = withDefault(world({ agents: { [id(1)]: agentState({ origin: 'custom', modelRef: model('deepseek-v4') }), [id(2)]: agentState({ origin: 'default', modelRef: null }) } }), tracked(model('deepseek-v4'), 3));
  const names = [named('deepseek-v4', 'DeepSeek V4')];
  const [own, follow] = selectNewTaskAgents(w, names);
  assert.equal(modelText(own?.model ?? { kind: 'own', text: '' }), 'DeepSeek V4');
  assert.equal(modelText(follow?.model ?? { kind: 'own', text: '' }), '跟随默认模型 · DeepSeek V4');
  const [ownRaw, followRaw] = selectNewTaskAgents(w, []);
  assert.equal(modelText(ownRaw?.model ?? { kind: 'own', text: '' }), 'deepseek-v4');
  assert.equal(modelText(followRaw?.model ?? { kind: 'own', text: '' }), '跟随默认模型 · deepseek-v4');
  assert.equal(readDefaultModel(w, names), 'DeepSeek V4');
});

test('[E-01] 显示名要认服务商和模型两个标识：别的服务商的同名模型不混', () => {
  const w = world({ agents: { [id(1)]: agentState({ origin: 'custom', modelRef: { providerId: 'other', modelId: 'deepseek-v4' } }) } });
  const [agent] = selectNewTaskAgents(w, [named('deepseek-v4', 'DeepSeek V4')]);
  assert.equal(modelText(agent?.model ?? { kind: 'own', text: '' }), 'deepseek-v4');
});
