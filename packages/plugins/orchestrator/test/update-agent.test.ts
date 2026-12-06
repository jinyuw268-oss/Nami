// agent.update Product path (08)PATCH /agents/{agentId} → Orchestrator.updateAgent → agent.updated).
// 05 Thrust-received maximum saver; this calculator only writes down path.ceiling_applied By policy Subscriptions agent.updated Write (see)service Condensed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentId, PermissionCeiling } from '@product/protocol';
import { OrchestratorFailure } from '../src/index.js';
import { events, only, rig, settle, USER } from './rig.js';

const HIGH: PermissionCeiling = {
  maxMode: 'full_access', layers: ['fs', 'browser', 'desktop'], apps: 'any', mcpServers: 'any',
};

test('updateAgent：把子 Agent 的 permissionCeiling 抬高，写一条 agent.updated（存盘可超限）', async () => {
  const r = await rig();
  const child: AgentId = r.ids.next('agt');
  await r.journal.append([{
    type: 'agent.created', provenance: 'observed', actor: USER, scope: { agentId: child },
    data: {
      agentId: child, name: '整理员', role: { title: '整理员', duties: '整理' }, modelRef: { providerId: 'fake', modelId: 'm' },
      avatarRef: 'builtin.a', avatarPinned: false, origin: 'adhoc', layers: ['fs'], skills: 'all', mcpServers: [],
      providerId: 'builtin', parentAgentId: r.agentId,
      permissionCeiling: { maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any' },
    },
  }]);
  const head = r.journal.head();
  await r.orch.updateAgent({ agentId: child, changes: { permissionCeiling: HIGH } }, USER);
  await settle();
  const updated = only(await events(r.journal, head + 1), 'agent.updated');
  assert.deepEqual(updated.actor, USER);
  assert.deepEqual(updated.data, { agentId: child, changes: { permissionCeiling: HIGH } });
  assert.deepEqual(r.journal.view().agents[child]?.spec.value.permissionCeiling, HIGH);
});

test('updateAgent：没有这个 Agent、已归档、或 changes 为空时拒绝且不写事件', async () => {
  const r = await rig();
  const head = r.journal.head();
  const missing = r.orch.updateAgent({ agentId: 'agt_00000000000000000000000099', changes: { name: 'x' } }, USER);
  await assert.rejects(missing, (e: unknown) => e instanceof OrchestratorFailure && e.code === 'not_found');
  await r.journal.append([{
    type: 'agent.archived', provenance: 'observed', actor: USER, scope: { agentId: r.agentId }, data: { agentId: r.agentId },
  }]);
  await assert.rejects(
    r.orch.updateAgent({ agentId: r.agentId, changes: { name: '还想改' } }, USER),
    (e: unknown) => e instanceof OrchestratorFailure && e.code === 'not_found',
  );
  await assert.rejects(
    r.orch.updateAgent({ agentId: r.agentId, changes: {} }, USER),
    (e: unknown) => e instanceof OrchestratorFailure && e.code === 'invalid',
  );
  assert.equal(r.journal.head(), head + 1, '拒绝时只该有归档那一条，没有 agent.updated');
});
