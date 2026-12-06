// 场景 2-ceiling（12 第 5.5 节 2-9；05 第 7.2 节）：updateAgent 抬高子上限 → 压回写 policy.ceiling_applied。
// UI（Agent 管理）等 P2-13/14；本场景经 Orchestrator.updateAgent 产品路径直接调。
import type { AgentId, EventEnvelope, PermissionCeiling, PlanId, TaskId } from '@product/protocol';
import { SeededIds } from '@product/testkit';
import { taskEnded } from './1-notes.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const CEILING_SCRIPT = '2-ceiling';
export const CEILING_REQUEST = '整理一下工作文件夹（只用来验权限压回）';

export const LEAD_LOW: PermissionCeiling = {
  maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any',
};
export const CHILD_HIGH: PermissionCeiling = {
  maxMode: 'full_access', layers: ['fs', 'browser', 'desktop'], apps: 'any', mcpServers: 'any',
};

export interface CeilingTeam {
  readonly rootTaskId: TaskId;
  readonly planId: PlanId;
  readonly leadId: AgentId;
  readonly childId: AgentId;
  readonly leadCeiling: PermissionCeiling;
}

function defaultAgent(events: readonly EventEnvelope[]): AgentId | null {
  for (const e of events) {
    if (isEvent(e, 'agent.created') && e.data.origin === 'default') return e.data.agentId;
  }
  return null;
}

async function startAdhoc(s: Scenario, request: string): Promise<TaskId> {
  if (defaultAgent(await s.events()) === null) throw new Error('没有默认 Agent');
  const taskId = new SeededIds({ seed: s.script.ids.seed, clock: s.clock }).next('tsk');
  await s.orchestrator().createRootTask({ taskId, request, workspace: s.dirs.workspace, mode: { kind: 'adhoc' } }, USER);
  return taskId;
}

async function waitProposed(s: Scenario): Promise<{ planId: PlanId; events: EventEnvelope[] }> {
  const events = await s.until((all) => all.some((e) => isEvent(e, 'plan.proposed')));
  const proposed = events.find((e) => isEvent(e, 'plan.proposed'));
  if (proposed === undefined || !isEvent(proposed, 'plan.proposed')) throw new Error('没有 plan.proposed');
  return { planId: proposed.data.planId, events };
}

/** 先压低主管上限，再确认方案建子 Agent；返回主管 / 子 Agent 与根任务。 */
export async function setupCeilingTeam(s: Scenario): Promise<CeilingTeam> {
  const leadId = defaultAgent(await s.events());
  if (leadId === null) throw new Error('没有默认 Agent');

  await s.orchestrator().updateAgent({ agentId: leadId, changes: { permissionCeiling: LEAD_LOW } }, USER);
  const afterLead = await s.until((all) => all.some((e) => (
    isEvent(e, 'agent.updated') && e.data.agentId === leadId && e.data.changes.permissionCeiling !== undefined
  )));
  const leadUpdated = [...afterLead].reverse().find((e) => (
    isEvent(e, 'agent.updated') && e.data.agentId === leadId
  ));
  if (leadUpdated === undefined || !isEvent(leadUpdated, 'agent.updated')) {
    throw new Error('压低主管上限没有写 agent.updated');
  }

  const rootTaskId = await startAdhoc(s, CEILING_REQUEST);
  const { planId } = await waitProposed(s);
  await s.orchestrator().confirmPlan(planId, 1, USER);
  const afterConfirm = await s.until((all) => all.some((e) => (
    isEvent(e, 'agent.created') && e.data.origin === 'adhoc' && e.data.parentAgentId === leadId
  )));
  const child = afterConfirm.find((e) => (
    isEvent(e, 'agent.created') && e.data.origin === 'adhoc' && e.data.parentAgentId === leadId
  ));
  if (child === undefined || !isEvent(child, 'agent.created')) throw new Error('确认后没有子 Agent');

  // 主管上限刚由 updateAgent 写成 LEAD_LOW；场景 journal 视图类型是 unknown，不在这里读推算。
  return { rootTaskId, planId, leadId, childId: child.data.agentId, leadCeiling: LEAD_LOW };
}

/** 抬高子上限并等到 policy.ceiling_applied。 */
export async function raiseChildAboveLead(
  s: Scenario, childId: AgentId, afterSeq: number,
): Promise<{
  updated: EventEnvelope<'agent.updated'>;
  applied: EventEnvelope<'policy.ceiling_applied'>;
}> {
  await s.orchestrator().updateAgent({ agentId: childId, changes: { permissionCeiling: CHILD_HIGH } }, USER);
  const events = await s.until((all) => {
    const updated = all.some((e) => isEvent(e, 'agent.updated') && e.seq > afterSeq && e.data.agentId === childId);
    const applied = all.some((e) => isEvent(e, 'policy.ceiling_applied') && e.seq > afterSeq && e.data.agentId === childId);
    return updated && applied;
  });
  const updated = events.find((e) => isEvent(e, 'agent.updated') && e.seq > afterSeq && e.data.agentId === childId);
  const applied = events.find((e) => isEvent(e, 'policy.ceiling_applied') && e.seq > afterSeq && e.data.agentId === childId);
  if (updated === undefined || !isEvent(updated, 'agent.updated')) throw new Error('没有 agent.updated');
  if (applied === undefined || !isEvent(applied, 'policy.ceiling_applied')) throw new Error('没有 policy.ceiling_applied');
  return { updated, applied };
}

export async function stopCeilingRoot(s: Scenario, rootTaskId: TaskId): Promise<void> {
  await s.orchestrator().stop({ kind: 'root', rootTaskId }, USER);
  await s.until(taskEnded(rootTaskId));
}
