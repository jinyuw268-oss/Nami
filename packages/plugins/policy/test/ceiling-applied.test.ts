// 05 Section 7.2: a Agent When the ceiling exceeds the person in charge, press back and write policy.ceiling_applied (Same combination, same result only once)
// Trigger: agent.created / agent.updated / plan.confirmed / intervention.reassigned.I-15 Only recalculation, this event is recorded.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  AgentId, EventDraft, PermissionCeiling, PlanId, SourceRef, TaskId,
} from '@product/protocol';
import { createPolicyEngine } from '../src/index.js';
import { SYSTEM } from '../src/core.js';
import { CASES, events, worldJournal, type WorldJournal } from './rig.js';
import { FakeClock, SeededIds } from '@product/testkit';

const ORCH: SourceRef = { plugin: 'builtin.orchestrator', version: '0.0.0' };
const LEAD: AgentId = 'agt_00000000000000000000000001';
const CHILD: AgentId = 'agt_00000000000000000000000002';
const ROOT: TaskId = 'tsk_00000000000000000000000001';
const PLAN: PlanId = 'pln_00000000000000000000000001';

const LEAD_CEILING: PermissionCeiling = {
  maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any',
};
const CHILD_HIGH: PermissionCeiling = {
  maxMode: 'full_access', layers: ['fs', 'browser', 'desktop'], apps: 'any', mcpServers: 'any',
};
const CHILD_OK: PermissionCeiling = {
  maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any',
};

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

interface CeilingRig {
  engine: ReturnType<typeof createPolicyEngine>;
  journal: WorldJournal;
  ceilings: Map<AgentId, PermissionCeiling>;
  parents: Map<AgentId, AgentId>;
  children: Map<AgentId, AgentId[]>;
  leads: Map<TaskId, AgentId>;
  plans: Map<PlanId, { rootTaskId: TaskId; leadAgentId: AgentId }>;
}

function ceilingRig(): CeilingRig {
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 11, clock });
  const journal = worldJournal(clock, 11);
  const view = CASES.get('05 第 14 节第 2 条')?.view;
  assert.ok(view);
  const { mode: _m, ceiling: _c, grants: _g, onceApprovals: _o, settings: _s, ...base } = view;
  const ceilings = new Map<AgentId, PermissionCeiling>([[LEAD, LEAD_CEILING], [CHILD, CHILD_OK]]);
  const parents = new Map<AgentId, AgentId>([[CHILD, LEAD]]);
  const children = new Map<AgentId, AgentId[]>([[LEAD, [CHILD]]]);
  const leads = new Map<TaskId, AgentId>([[ROOT, LEAD]]);
  const plans = new Map<PlanId, { rootTaskId: TaskId; leadAgentId: AgentId }>();
  const engine = createPolicyEngine({
    journal, ids, clock, base: () => base,
    agents: {
      ceiling: (id) => {
        const found = ceilings.get(id);
        if (found === undefined) throw new Error(`不认识的 Agent：${id}`);
        return found;
      },
      lead: (root) => leads.get(root),
      parentOf: (id) => parents.get(id),
      childrenOf: (lead) => children.get(lead) ?? [],
    },
    planRoot: (planId) => plans.get(planId),
  });
  return { engine, journal, ceilings, parents, children, leads, plans };
}

function createRoot(): EventDraft {
  return {
    type: 'task.created', provenance: 'observed', actor: { kind: 'user' }, scope: { rootTaskId: ROOT, taskId: ROOT },
    data: {
      taskId: ROOT, parentId: null, title: '整理', request: '整理', workspace: '/w', team: { source: 'none' },
      start: 'solo', leadAgentId: LEAD, maxParallel: 1,
    },
  };
}

function createChild(ceiling: PermissionCeiling): EventDraft {
  return {
    type: 'agent.created', provenance: 'observed', actor: { kind: 'user' }, scope: { agentId: CHILD },
    data: {
      agentId: CHILD, name: '整理员', role: { title: '整理员', duties: '整理' },
      modelRef: { providerId: 'fake', modelId: 'm' }, avatarRef: 'builtin.default', avatarPinned: false,
      origin: 'adhoc', layers: ceiling.layers, skills: 'all', mcpServers: [], providerId: 'builtin',
      parentAgentId: LEAD, permissionCeiling: ceiling,
    },
  };
}

function updateChildCeiling(ceiling: PermissionCeiling): EventDraft {
  return {
    type: 'agent.updated', provenance: 'observed', actor: { kind: 'user' }, scope: { agentId: CHILD },
    data: { agentId: CHILD, changes: { permissionCeiling: ceiling } },
  };
}

async function applied(journal: WorldJournal) {
  return (await events(journal)).filter((e) => e.type === 'policy.ceiling_applied');
}

test('[ceiling] agent.updated 把子 Agent 上限抬过负责人：写一条 policy.ceiling_applied', async () => {
  const r = ceilingRig();
  await r.journal.appendAs(ORCH, [createRoot()]);
  await r.journal.appendAs(ORCH, [createChild(CHILD_OK)]);
  await settle();
  assert.equal((await applied(r.journal)).length, 0);

  r.ceilings.set(CHILD, CHILD_HIGH);
  await r.journal.appendAs(ORCH, [updateChildCeiling(CHILD_HIGH)]);
  await settle();

  const rows = await applied(r.journal);
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.ok(row !== undefined);
  assert.deepEqual(row.actor, SYSTEM);
  assert.deepEqual(row.scope, { agentId: CHILD, rootTaskId: ROOT });
  assert.deepEqual(row.data, {
    agentId: CHILD, requested: CHILD_HIGH, effective: LEAD_CEILING, rootTaskId: ROOT,
    clipped: ['maxMode', 'layers'],
  });
});

test('[ceiling] 同一组合、同一结果只写一次；再次 updated 成相同超限不重复写', async () => {
  const r = ceilingRig();
  await r.journal.appendAs(ORCH, [createRoot()]);
  r.ceilings.set(CHILD, CHILD_HIGH);
  await r.journal.appendAs(ORCH, [createChild(CHILD_HIGH)]);
  await settle();
  assert.equal((await applied(r.journal)).length, 1);

  await r.journal.appendAs(ORCH, [updateChildCeiling(CHILD_HIGH)]);
  await settle();
  assert.equal((await applied(r.journal)).length, 1);
});

test('[ceiling] 子 Agent 上限不超出负责人：不写 policy.ceiling_applied', async () => {
  const r = ceilingRig();
  await r.journal.appendAs(ORCH, [createRoot()]);
  await r.journal.appendAs(ORCH, [createChild(CHILD_OK)]);
  await settle();
  assert.equal((await applied(r.journal)).length, 0);
});

test('[ceiling] plan.confirmed 后对方案根任务下超限子 Agent 写压回记录', async () => {
  const r = ceilingRig();
  await r.journal.appendAs(ORCH, [createRoot()]);
  r.ceilings.set(CHILD, CHILD_HIGH);
  r.plans.set(PLAN, { rootTaskId: ROOT, leadAgentId: LEAD });
  await r.journal.appendAs(ORCH, [{
    type: 'plan.confirmed', provenance: 'observed', actor: { kind: 'user' }, scope: {}, corr: PLAN,
    data: { planId: PLAN, revision: 1, by: 'user' },
  }]);
  await settle();
  const rows = await applied(r.journal);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0]?.data, {
    agentId: CHILD, requested: CHILD_HIGH, effective: LEAD_CEILING, rootTaskId: ROOT,
    clipped: ['maxMode', 'layers'],
  });
});

test('[ceiling] intervention.reassigned 给新负责人设了超限：写压回记录', async () => {
  const r = ceilingRig();
  const other: AgentId = 'agt_00000000000000000000000003';
  r.ceilings.set(other, CHILD_HIGH);
  r.parents.set(other, LEAD);
  r.children.set(LEAD, [CHILD, other]);
  await r.journal.appendAs(ORCH, [createRoot()]);
  await r.journal.appendAs(ORCH, [{
    type: 'intervention.reassigned', provenance: 'observed', actor: { kind: 'user' }, scope: {},
    data: { taskId: ROOT, fromAgentId: LEAD, toAgentId: other, carryOver: 'none', newAgent: true },
  }]);
  await settle();
  const rows = await applied(r.journal);
  assert.equal(rows.length, 1);
  const data = rows[0]?.data as { agentId: AgentId; effective: PermissionCeiling };
  assert.equal(data.agentId, other);
  assert.deepEqual(data.effective, LEAD_CEILING);
});
