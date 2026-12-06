// When you're ready to process the request that is still open from the state of the world (Section 8.2, 07). Pure function, not reading the clock.
// First request in advance (sequence of request number and time of request).
import type { TextField } from '@product/protocol';
import type { ApprovalState, WorldState } from '@product/projection';

/** The world in the snapshot is unknown (Interface core does not know the world); real world does.approvals This one, the Toy World doesn't have it.*/
export function isWorldState(world: unknown): world is WorldState {
  return typeof world === 'object' && world !== null && 'approvals' in world && 'agents' in world;
}

export function isOpen(state: ApprovalState): boolean {
  return state.status.value === 'reviewing' || state.status.value === 'pending';
}

export function openApprovals(world: WorldState): ApprovalState[] {
  return Object.values(world.approvals).filter(isOpen).sort((a, b) => a.requestedSeq - b.requestedSeq);
}

/** Same.group and the first card in the row.*/
export interface ApprovalGroup { readonly group: string; readonly items: readonly ApprovalState[] }

export function groupApprovals(list: readonly ApprovalState[]): ApprovalGroup[] {
  const groups = new Map<string, ApprovalState[]>();
  for (const item of list) {
    const key = item.request.group;
    const existing = groups.get(key);
    if (existing === undefined) groups.set(key, [item]);
    else existing.push(item);
  }
  return [...groups].map(([group, items]) => ({ group, items }));
}

export function agentNameOf(world: WorldState, agentId: string | undefined): TextField | undefined {
  if (agentId === undefined) return undefined;
  return world.agents[agentId]?.spec.value.name;
}
