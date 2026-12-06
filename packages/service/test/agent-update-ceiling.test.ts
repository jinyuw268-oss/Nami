// agent.update Product path surveys: by-passes of host Orchestrator.updateAgent Write agent.updated The blogger says:
// 05-pressurized subscriptions policy.ceiling_applied (I-15 Recognition effectiveCeiling).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AppendOptions, Journal } from '@product/contracts';
import { createOrchestrator } from '@product/orchestrator';
import { createPolicyEngine } from '@product/policy';
import { createWorldProjection, type WorldState } from '@product/projection';
import {
  coreEventCatalog, type AgentId, type EventEnvelope, type PermissionCeiling, type SourceRef, type TaskId,
} from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds } from '@product/testkit';

const USER = { kind: 'user' as const };
const ORCH: SourceRef = { plugin: 'builtin.orchestrator', version: '0.0.0' };
const POLICY: SourceRef = { plugin: 'builtin.policy', version: '0.0.0' };
const LEAD: AgentId = 'agt_00000000000000000000000001';
const CHILD: AgentId = 'agt_00000000000000000000000002';
const ROOT: TaskId = 'tsk_00000000000000000000000001';
const LEAD_CEILING: PermissionCeiling = {
  maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any',
};
const CHILD_HIGH: PermissionCeiling = {
  maxMode: 'full_access', layers: ['fs', 'browser', 'desktop'], apps: 'any', mcpServers: 'any',
};

const BASE = () => ({
  workspace: 'out/tmp/agent-update-ceiling/w', scratch: 'out/tmp/agent-update-ceiling/s',
  netAllowAll: false, productEndpoints: [] as { host: string; port: number }[],
  platform: { commandRules: [], credentialPaths: [], systemConfigPaths: [], appCatalog: [], safeShortcuts: [] },
  machine: {
    home: 'out/tmp/agent-update-ceiling/home', dataDir: 'out/tmp/agent-update-ceiling/data',
    appRoot: 'out/tmp/agent-update-ceiling/app', systemWriteProtected: [], tempWritable: [], selfAppIds: [],
  },
});

async function settle(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await new Promise<void>((resolve) => { setImmediate(resolve); });
}

function policyJournal(journal: MemoryJournal<WorldState>): Journal<WorldState> {
  return {
    append: (drafts, opts?: AppendOptions<WorldState>) => journal.appendAs(POLICY, drafts, opts),
    read: (q) => journal.read(q),
    get: (seqs) => journal.get(seqs),
    head: () => journal.head(),
    view: () => journal.view(),
    snapshot: (at) => journal.snapshot(at),
    subscribe: (after, sink) => journal.subscribe(after, sink),
    blobs: journal.blobs,
  };
}

test('[agent.update] 抬高子 Agent 上限：写 agent.updated，并触发 policy.ceiling_applied', async () => {
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 21, clock });
  const journal = new MemoryJournal<WorldState>({
    clock, ids, catalog: coreEventCatalog, source: ORCH, projection: createWorldProjection({ checkBasis: true }),
  });
  createPolicyEngine({
    journal: policyJournal(journal), ids, clock, base: BASE,
    agents: {
      ceiling: (id) => {
        const agent = journal.view().agents[id];
        if (agent === undefined) throw new Error(`不认识的 Agent：${id}`);
        return agent.spec.value.permissionCeiling;
      },
      lead: (root) => journal.view().tasks[root]?.root?.leadAgentId,
      parentOf: (id) => journal.view().agents[id]?.spec.value.parentAgentId,
      childrenOf: (lead) => Object.values(journal.view().agents)
        .filter((a) => a.spec.value.parentAgentId === lead)
        .map((a) => a.spec.value.agentId),
    },
  });
  const orch = createOrchestrator({
    journal, clock, ids, providers: () => ({}),
  });
  await journal.append([{
    type: 'agent.created', provenance: 'observed', actor: USER, scope: { agentId: LEAD },
    data: {
      agentId: LEAD, name: '主管', role: { title: '主管', duties: '统筹' }, modelRef: { providerId: 'fake', modelId: 'm' },
      avatarRef: 'builtin.a', avatarPinned: false, origin: 'builtin', layers: ['fs'], skills: 'all', mcpServers: [],
      providerId: 'builtin', permissionCeiling: LEAD_CEILING,
    },
  }]);
  await journal.append([{
    type: 'agent.created', provenance: 'observed', actor: USER, scope: { agentId: CHILD },
    data: {
      agentId: CHILD, name: '整理员', role: { title: '整理员', duties: '整理' }, modelRef: { providerId: 'fake', modelId: 'm' },
      avatarRef: 'builtin.a', avatarPinned: false, origin: 'adhoc', layers: ['fs'], skills: 'all', mcpServers: [],
      providerId: 'builtin', parentAgentId: LEAD,
      permissionCeiling: { maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any' },
    },
  }]);
  await journal.append([{
    type: 'task.created', provenance: 'observed', actor: USER, scope: { rootTaskId: ROOT, taskId: ROOT },
    data: {
      taskId: ROOT, parentId: null, title: '整理', request: '整理', workspace: 'out/tmp/agent-update-ceiling/w',
      team: { source: 'none' }, start: 'solo', leadAgentId: LEAD, maxParallel: 1,
    },
  }]);
  await settle();
  const head = journal.head();
  await orch.updateAgent({ agentId: CHILD, changes: { permissionCeiling: CHILD_HIGH } }, USER);
  await settle();

  const written: EventEnvelope[] = [];
  for await (const e of journal.read({ afterSeq: head })) written.push(e);
  const updated = written.filter((e) => e.type === 'agent.updated');
  const applied = written.filter((e) => e.type === 'policy.ceiling_applied');
  assert.equal(updated.length, 1);
  assert.deepEqual(updated[0]?.data, { agentId: CHILD, changes: { permissionCeiling: CHILD_HIGH } });
  assert.equal(applied.length, 1);
  assert.deepEqual(applied[0]?.data, {
    agentId: CHILD, requested: CHILD_HIGH, effective: LEAD_CEILING, rootTaskId: ROOT, clipped: ['maxMode', 'layers'],
  });
});
