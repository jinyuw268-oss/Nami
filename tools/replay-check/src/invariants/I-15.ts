// I-15 The powers do not exceed those of superiors (01 § 10; 05 § 7.2; 11 § 6.2):
// For each "s"Agent x Root Job effectiveCeiling Recalculation; entry into force limit shall be the sub-set of the person in charge.
// Save Disk permissionCeiling More than responsible (sustained); when pressure is returned policy.ceiling_applied It must exist and be recalculated.
// Partial Export: Not visible agent.created/ Root Job Creation Not Checked.
import { clippedFields, effectiveCeiling } from '@product/policy';
import { createWorldProjection, sameValue, type WorldState } from '@product/projection';
import {
  isPlainObject, type AgentId, type AppIdentity, type EventEnvelope, type Layer, type McpServerId,
  type PermissionCeiling, type Seq, type TaskId,
} from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { field, fromFirst, text } from './lookup.js';

function readLayers(value: unknown): Layer[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: Layer[] = [];
  for (const item of value) {
    if (item !== 'fs' && item !== 'browser' && item !== 'desktop') return undefined;
    out.push(item);
  }
  return out;
}

function readApps(value: unknown): PermissionCeiling['apps'] | undefined {
  if (value === 'any') return 'any';
  if (!Array.isArray(value)) return undefined;
  const out: AppIdentity[] = [];
  for (const item of value) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || typeof item.name !== 'string') return undefined;
    const app: AppIdentity = { id: item.id, name: item.name };
    if (typeof item.path === 'string') app.path = item.path;
    if (typeof item.signer === 'string') app.signer = item.signer;
    out.push(app);
  }
  return out;
}

function isMcpId(value: string): value is McpServerId {
  return /^mcp_[0-9A-Za-z]+$/.test(value);
}

function readMcp(value: unknown): PermissionCeiling['mcpServers'] | undefined {
  if (value === 'any') return 'any';
  if (!Array.isArray(value)) return undefined;
  const out: McpServerId[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !isMcpId(item)) return undefined;
    out.push(item);
  }
  return out;
}

function asCeiling(value: unknown): PermissionCeiling | undefined {
  if (!isPlainObject(value)) return undefined;
  const { maxMode, layers: rawLayers, apps: rawApps, mcpServers: rawMcp } = value;
  if (maxMode !== 'read_only' && maxMode !== 'workspace_auto' && maxMode !== 'full_access') return undefined;
  const layers = readLayers(rawLayers);
  const apps = readApps(rawApps);
  const mcpServers = readMcp(rawMcp);
  if (layers === undefined || apps === undefined || mcpServers === undefined) return undefined;
  return { maxMode, layers, apps, mcpServers };
}

function pairKey(agentId: string, rootTaskId: string): string {
  return `${agentId}\0${rootTaskId}`;
}

function appliedOf(event: EventEnvelope): {
  agentId?: string; rootTaskId?: string; requested?: PermissionCeiling; effective?: PermissionCeiling; clipped?: string[];
} {
  const agentId = text(event, 'agentId');
  const rootTaskId = text(event, 'rootTaskId');
  const requested = asCeiling(field(event, 'requested'));
  const effective = asCeiling(field(event, 'effective'));
  const rawClipped = field(event, 'clipped');
  const clipped = Array.isArray(rawClipped)
    ? rawClipped.filter((x): x is string => typeof x === 'string')
    : undefined;
  return {
    ...(agentId === undefined ? {} : { agentId }),
    ...(rootTaskId === undefined ? {} : { rootTaskId }),
    ...(requested === undefined ? {} : { requested }),
    ...(effective === undefined ? {} : { effective }),
    ...(clipped === undefined ? {} : { clipped }),
  };
}

function project(recordEvents: readonly EventEnvelope[]): WorldState | { failed: Violation } {
  const projection = createWorldProjection();
  let state = projection.initial();
  for (const event of recordEvents) {
    if (event.seq <= state.headSeq) continue;
    try {
      state = projection.apply(state, event);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return { failed: { seq: event.seq, message: `推算到第 ${event.seq} 条出错：${error.message}`, basis: [] } };
    }
  }
  return state;
}

export const invariant: InvariantCheck = {
  id: 'I-15',
  check(record) {
    const violations: Violation[] = [];
    let checked = 0;
    if (!fromFirst(record)) return { checked, violations };

    const world = project(record.events);
    if ('failed' in world) return { checked, violations: [world.failed] };

    const appliedByPair = new Map<string, { seq: Seq; requested: PermissionCeiling; effective: PermissionCeiling; clipped: string[] }>();
    for (const event of record.events) {
      if (event.type !== 'policy.ceiling_applied') continue;
      const row = appliedOf(event);
      if (row.agentId === undefined || row.rootTaskId === undefined || row.requested === undefined
        || row.effective === undefined || row.clipped === undefined) continue;
      appliedByPair.set(pairKey(row.agentId, row.rootTaskId), {
        seq: event.seq, requested: row.requested, effective: row.effective, clipped: row.clipped,
      });
    }

    const roots = Object.values(world.tasks)
      .filter((t) => t.parentId === null && t.root !== undefined)
      .sort((a, b) => a.taskId.localeCompare(b.taskId));

    for (const root of roots) {
      const leadId = root.root?.leadAgentId as AgentId | undefined;
      if (leadId === undefined) continue;
      const leadAgent = world.agents[leadId];
      const leadCeiling = leadAgent === undefined ? undefined : asCeiling(leadAgent.spec.value.permissionCeiling);
      if (leadCeiling === undefined) continue;

      const agentIds = Object.keys(world.agents).sort() as AgentId[];
      for (const agentId of agentIds) {
        if (agentId === leadId) continue;
        const agent: WorldState['agents'][string] | undefined = world.agents[agentId];
        if (agent === undefined) continue;
        const parent: AgentId | undefined = agent.spec.value.parentAgentId;
        if (parent !== leadId) continue;
        const requested = asCeiling(agent.spec.value.permissionCeiling);
        if (requested === undefined) continue;

        checked += 1;
        const expected = effectiveCeiling(requested, leadCeiling);
        const expectedClipped = clippedFields(requested, expected);
        const rootTaskId = root.taskId as TaskId;
        const agentSeq = agent.spec.basis[0] ?? 0;

        if (!sameValue(effectiveCeiling(expected, leadCeiling), expected)) {
          violations.push({
            seq: agentSeq,
            message: `Agent ${agentId} 在根任务 ${rootTaskId} 的生效上限高于负责人 ${leadId}`,
            basis: agent.spec.basis,
          });
          continue;
        }

        const applied = appliedByPair.get(pairKey(agentId, rootTaskId));
        if (expectedClipped.length > 0) {
          if (applied === undefined) {
            violations.push({
              seq: agentSeq,
              message: `Agent ${agentId} 在根任务 ${rootTaskId} 的存盘上限被压回，却没有 policy.ceiling_applied`,
              basis: agent.spec.basis,
            });
            continue;
          }
          const mismatch =
            !sameValue(applied.requested, requested)
            || !sameValue(applied.effective, expected)
            || !sameValue([...applied.clipped].sort(), [...expectedClipped].sort());
          if (mismatch || !sameValue(effectiveCeiling(applied.effective, leadCeiling), applied.effective)) {
            violations.push({
              seq: applied.seq,
              message: `Agent ${agentId} 在根任务 ${rootTaskId} 的 policy.ceiling_applied 与重算不一致或生效上限高于负责人`,
              basis: [...agent.spec.basis, applied.seq],
            });
          }
        } else if (applied !== undefined) {
          const mismatch =
            !sameValue(applied.requested, requested)
            || !sameValue(applied.effective, expected)
            || applied.clipped.length > 0;
          if (mismatch) {
            violations.push({
              seq: applied.seq,
              message: `Agent ${agentId} 在根任务 ${rootTaskId} 无需压回，但 policy.ceiling_applied 与重算不符`,
              basis: [...agent.spec.basis, applied.seq],
            });
          }
        }
      }
    }

    return { checked, violations };
  },
};
