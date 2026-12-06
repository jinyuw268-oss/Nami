// Permission to return writing (05 § 7.2): In plan.confirmed, agent.created, agent.updated,
// intervention.reassigned"and then recalculate the impact."Agent X root mission. Write when you have pressure.policy.ceiling_applied
// (Same combination, one-time only)effectiveCeiling, does not depend on the event (I-15 Only for the record.
import type {
  AgentCreatedData, AgentId, AgentUpdatedData, EventEnvelope, InterventionReassignedData,
  PermissionCeiling, PlanConfirmedData, TaskId,
} from '@product/protocol';
import { clippedFields, effectiveCeiling } from './pure/ceiling.js';
import { draft, isGuardRejection, SYSTEM, type Core } from './core.js';

const TRIGGERS: ReadonlySet<string> = new Set([
  'plan.confirmed', 'agent.created', 'agent.updated', 'intervention.reassigned',
]);

type Pair = { agentId: AgentId; rootTaskId: TaskId };

function fingerprint(requested: PermissionCeiling, effective: PermissionCeiling): string {
  return JSON.stringify({ requested, effective });
}

function rootIds(core: Core): TaskId[] {
  const tasks = core.world().tasks ?? {};
  return Object.entries(tasks)
    .filter(([, t]) => t.parentId === null && t.root !== undefined)
    .map(([id]) => id as TaskId);
}

function rootsForChild(core: Core, parentId: AgentId | undefined): TaskId[] {
  if (parentId === undefined) return [];
  return rootIds(core).filter((root) => core.deps.agents.lead(root) === parentId);
}

function pairsFor(core: Core, event: EventEnvelope): Pair[] {
  switch (event.type) {
    case 'agent.created': {
      const data = event.data as AgentCreatedData;
      const parent = data.parentAgentId ?? core.deps.agents.parentOf?.(data.agentId);
      return rootsForChild(core, parent).map((rootTaskId) => ({ agentId: data.agentId, rootTaskId }));
    }
    case 'agent.updated': {
      const data = event.data as AgentUpdatedData;
      const agentId = data.agentId;
      const out: Pair[] = [];
      const parent = core.deps.agents.parentOf?.(agentId);
      for (const rootTaskId of rootsForChild(core, parent)) out.push({ agentId, rootTaskId });
      // The top limit for the head changed: Agent We're all gonna have to recost it.
      const children = core.deps.agents.childrenOf?.(agentId) ?? [];
      for (const rootTaskId of rootIds(core)) {
        if (core.deps.agents.lead(rootTaskId) !== agentId) continue;
        for (const child of children) out.push({ agentId: child, rootTaskId });
      }
      return out;
    }
    case 'plan.confirmed': {
      const data = event.data as PlanConfirmedData;
      const plan = core.deps.planRoot?.(data.planId);
      if (plan === undefined) return [];
      const children = core.deps.agents.childrenOf?.(plan.leadAgentId) ?? [];
      return children.map((agentId) => ({ agentId, rootTaskId: plan.rootTaskId }));
    }
    case 'intervention.reassigned': {
      const data = event.data as InterventionReassignedData;
      const task = core.world().tasks?.[data.taskId];
      const rootTaskId = task?.rootTaskId ?? (task?.parentId === null ? data.taskId : undefined);
      if (rootTaskId === undefined) return [];
      return [{ agentId: data.toAgentId, rootTaskId }];
    }
    default:
      return [];
  }
}

function alreadyApplied(seen: Map<string, string>, pair: Pair, mark: string): boolean {
  return seen.get(`${pair.agentId}\0${pair.rootTaskId}`) === mark;
}

function remember(seen: Map<string, string>, pair: Pair, mark: string): void {
  seen.set(`${pair.agentId}\0${pair.rootTaskId}`, mark);
}

async function writeClipped(core: Core, seen: Map<string, string>, pair: Pair): Promise<void> {
  const lead = core.deps.agents.lead(pair.rootTaskId);
  if (lead === undefined || lead === pair.agentId) return;
  const requested = core.deps.agents.ceiling(pair.agentId);
  const effective = effectiveCeiling(requested, core.deps.agents.ceiling(lead));
  const clipped = clippedFields(requested, effective);
  if (clipped.length === 0) return;
  const mark = fingerprint(requested, effective);
  if (alreadyApplied(seen, pair, mark)) return;
  await core.append([draft(
    'policy.ceiling_applied',
    { agentId: pair.agentId, requested, effective, rootTaskId: pair.rootTaskId, clipped },
    SYSTEM,
    { agentId: pair.agentId, rootTaskId: pair.rootTaskId },
  )]);
  remember(seen, pair, mark);
}

/** subscription trigger;keeping written combinations in seen Lee, avoid repeating the same result.*/
export function watchCeiling(core: Core): void {
  const seen = new Map<string, string>();

  core.watchers.push((event: EventEnvelope) => {
    if (event.type === 'policy.ceiling_applied') {
      const data = event.data as {
        agentId: AgentId; rootTaskId: TaskId; requested: PermissionCeiling; effective: PermissionCeiling;
      };
      remember(seen, { agentId: data.agentId, rootTaskId: data.rootTaskId }, fingerprint(data.requested, data.effective));
      return;
    }
    if (!TRIGGERS.has(event.type)) return;
    const pairs = pairsFor(core, event);
    if (pairs.length === 0) return;
    // Different: The trigger event extrapolation is set and then re-written into the line line; failure to write may be the result written elsewhere first
    void core.serial(async () => {
      for (const pair of pairs) await writeClipped(core, seen, pair);
    }).catch((error: unknown) => {
      if (!isGuardRejection(error)) throw error;
    });
  });
}
