// Scene 2-ceiling (12 Section 5.5 2-9; 05 Section 7.2): updateAgent Lift the upper limit of the tally.policy.ceiling_applied.
// UI (Agent Management)P2-13/14;the scene Orchestrator.updateAgent Directly adjust the product path.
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

/** First, you push down the supervisor's ceiling and then you confirm the program's builder.Agent;returning manager/ sub Agent With the root mission.*/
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

  // The supervisor's ceiling just passed.updateAgent Written LEAD_LOW;scenario journal View Type unknown Not here to read the calculations.
  return { rootTaskId, planId, leadId, childId: child.data.agentId, leadCeiling: LEAD_LOW };
}

/** Lift the top of the top and wait until policy.ceiling_applied. */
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
