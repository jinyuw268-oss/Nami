// 等你处理的审批：从世界状态里挑出还开着的请求（07 第 8.2 节）。纯函数，不读时钟。
// 先请求的在前（请求序号和请求时间同序）。
import type { TextField } from '@product/protocol';
import type { ApprovalState, WorldState } from '@product/projection';

/** 快照里的世界是 unknown（界面核心不认识具体世界）；真实世界有 approvals 这一块，玩具世界没有。 */
export function isWorldState(world: unknown): world is WorldState {
  return typeof world === 'object' && world !== null && 'approvals' in world && 'agents' in world;
}

export function isOpen(state: ApprovalState): boolean {
  return state.status.value === 'reviewing' || state.status.value === 'pending';
}

export function openApprovals(world: WorldState): ApprovalState[] {
  return Object.values(world.approvals).filter(isOpen).sort((a, b) => a.requestedSeq - b.requestedSeq);
}

/** 同一 group 的合成一张卡片（05 第 5.4 节第 3 条）；组按各自最早那条的先后排。 */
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
