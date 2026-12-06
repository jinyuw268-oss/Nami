// Agent 管理命令（08 agent.update；04 第 2.2 节）：只你能改在职 Agent；写 agent.updated。
// permissionCeiling 照样保存（可高于负责人）；压回由 05 在 agent.updated 后写 policy.ceiling_applied。
import type { ActorRef, AgentId, AgentUpdatedData } from '@product/protocol';
import { avatarFor, providerConfigs } from './default-agent.js';
import { draft } from './drafts.js';
import { OrchestratorFailure } from './errors.js';
import type { Ctx } from './core.js';
import type { Check } from './world.js';

export type AgentChanges = AgentUpdatedData['changes'];

const alive = (agentId: AgentId): Check => (world) => {
  const agent = world.agents[agentId];
  return agent === undefined || agent.archived
    ? new OrchestratorFailure('not_found', `没有 Agent ${agentId}`)
    : undefined;
};

/** 改 modelRef 且未钉形象、请求里没带 avatarRef 时，按 04 第 2.2 节一并换默认形象。 */
async function withAvatar(ctx: Ctx, agentId: AgentId, changes: AgentChanges): Promise<AgentChanges> {
  if (!Object.hasOwn(changes, 'modelRef') || changes.avatarRef !== undefined) return changes;
  const spec = ctx.world().agents[agentId]?.spec.value;
  if (spec === undefined) return changes;
  const pinned = changes.avatarPinned ?? spec.avatarPinned;
  if (pinned) return changes;
  return { ...changes, avatarRef: avatarFor(changes.modelRef ?? null, await providerConfigs(ctx)) };
}

export async function updateAgent(
  ctx: Ctx, input: { agentId: AgentId; changes: AgentChanges }, actor: ActorRef,
): Promise<void> {
  const { agentId, changes } = input;
  if (Object.keys(changes).length === 0) {
    throw new OrchestratorFailure('invalid', 'changes 不能为空', { problems: ['changes 不能为空'] });
  }
  const check = alive(agentId);
  const before = check(ctx.world());
  if (before !== undefined) throw before;
  const data = { agentId, changes: await withAvatar(ctx, agentId, changes) };
  await ctx.write([draft('agent.updated', data, actor, { agentId })], check);
}
