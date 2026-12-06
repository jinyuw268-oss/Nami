// I-15 Special record: no change plan-record Serial number.Agent The maximum limit for the saver is higher than the person in charge and is correct policy.ceiling_applied.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { EventEnvelope, PermissionCeiling } from '@product/protocol';
import { discoverInvariants } from '../../replay-check/invariant.js';
import type { Mutation } from '../../replay-check/mutate.js';
import { exitCodeOf, type VerifyReport } from '../../replay-check/verify-report.js';
import { runVerify } from '../../replay-check/verify.js';
import { draft, reseal, writeExport } from './support.js';

const ID = <P extends string>(prefix: P, n: number): `${P}_${string}` => `${prefix}_${String(n).padStart(26, '0')}`;
export const ROOT = ID('tsk', 1);
export const LEAD = ID('agt', 1);
export const CHILD = ID('agt', 2);

export const LEAD_CEILING: PermissionCeiling = {
  maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any',
};
export const CHILD_HIGH: PermissionCeiling = {
  maxMode: 'full_access', layers: ['fs', 'browser', 'desktop'], apps: 'any', mcpServers: 'any',
};

function agentCreated(agentId: string, name: string, ceiling: PermissionCeiling, parent?: string): Record<string, unknown> {
  return {
    agentId, name, role: { title: name, duties: name },
    modelRef: { providerId: 'test', modelId: 'm' }, avatarRef: 'builtin.default', avatarPinned: false,
    origin: 'adhoc', layers: ceiling.layers, skills: 'all', mcpServers: [], providerId: 'builtin',
    permissionCeiling: ceiling, ...(parent === undefined ? {} : { parentAgentId: parent }),
  };
}

/** Good record: the head of the unit, the root mission, the limit.Agent→ Correctly pressurized.*/
export function ceilingRecord(): EventEnvelope[] {
  const specs: Array<{
    type: `${string}.${string}`; plugin: 'orchestrator' | 'policy'; data: Record<string, unknown>;
    user?: boolean; agent?: string; systemPolicy?: boolean;
  }> = [
    {
      type: 'agent.created', plugin: 'orchestrator', agent: LEAD,
      data: agentCreated(LEAD, '主管', LEAD_CEILING),
    },
    {
      type: 'task.created', plugin: 'orchestrator', user: true,
      data: {
        taskId: ROOT, parentId: null, title: '整理', request: '整理', workspace: '/w',
        team: { source: 'none' }, start: 'solo', leadAgentId: LEAD, maxParallel: 1,
      },
    },
    {
      type: 'agent.created', plugin: 'orchestrator', agent: CHILD,
      data: agentCreated(CHILD, '整理员', CHILD_HIGH, LEAD),
    },
    {
      type: 'policy.ceiling_applied', plugin: 'policy', systemPolicy: true, agent: CHILD,
      data: {
        agentId: CHILD, requested: CHILD_HIGH, effective: LEAD_CEILING, rootTaskId: ROOT,
        clipped: ['maxMode', 'layers'],
      },
    },
  ];
  const events = specs.map((spec, i) => draft(i + 1, {
    type: spec.type,
    source: { plugin: `builtin.${spec.plugin}`, version: '0.1.0' },
    provenance: 'observed',
    actor: spec.user === true
      ? { kind: 'user' }
      : spec.systemPolicy === true
        ? { kind: 'system', module: 'policy' }
        : { kind: 'system', module: 'orchestrator' },
    scope: {
      rootTaskId: ROOT,
      ...(spec.agent === undefined ? {} : { agentId: spec.agent as `agt_${string}` }),
      ...(spec.type === 'policy.ceiling_applied' ? { rootTaskId: ROOT } : {}),
    },
    data: spec.data,
  }));
  return reseal(events);
}

const SRC = new URL('../../replay-check/src/', import.meta.url);
const MAIN = fileURLToPath(new URL('../../replay-check/main.js', import.meta.url));
const checks = await discoverInvariants(fileURLToPath(new URL('invariants/', SRC)));

export async function verifyCeiling(events: readonly EventEnvelope[], ids: readonly string[]): Promise<VerifyReport> {
  return runVerify({ source: { kind: 'export', path: writeExport(events) }, mode: 'final', selection: [...ids] }, checks);
}

export async function assertCeilingPasses(ids: readonly string[]): Promise<void> {
  const report = await verifyCeiling(ceilingRecord(), ids);
  assert.deepEqual(report.invariants.map((i) => [i.id, i.status]), [...ids].sort().map((id) => [id, 'pass']));
  const run = spawnSync(process.execPath, [MAIN, 'verify', writeExport(ceilingRecord()), '--invariants', ids.join(',')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
}

export async function assertCeilingMutationsCaught(id: string, ids: readonly string[]): Promise<void> {
  const { mutations } = (await import(new URL(`mutations/${id}.js`, SRC).href)) as { mutations: readonly Mutation[] };
  assert.ok(mutations.length > 0);
  for (const mutation of mutations) {
    const bad = mutation.apply(ceilingRecord());
    const report = await verifyCeiling(bad.events, ids);
    const failing = report.invariants.filter((i) => i.status !== 'pass');
    assert.deepEqual(failing.map((i) => i.id), [id], mutation.name);
    assert.deepEqual(failing[0]?.violations.map((v) => v.seq), [bad.at], mutation.name);
    assert.equal(exitCodeOf(report), 1, mutation.name);
  }
}
