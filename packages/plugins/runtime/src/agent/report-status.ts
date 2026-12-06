// report_status → agent.status_claimed (01 Section 2.2, 3.5; 04 Section 6.1; 04b Section 6.4: Operational age is self-explanatory for registration models, source nature model No change in mission status.
import type { AssignmentJob, CollabResult, Journal, SubAgentHost } from '@product/contracts';
import type { StatusClaim, TaskId } from '@product/protocol';

type TaskView = { rootTaskId: TaskId };

function tasksOf(view: unknown): Readonly<Record<string, TaskView | undefined>> | undefined {
  if (typeof view !== 'object' || view === null) return undefined;
  const tasks = Reflect.get(view, 'tasks');
  return typeof tasks === 'object' && tasks !== null ? tasks as Readonly<Record<string, TaskView | undefined>> : undefined;
}

/** Manager reports on progress: one after the Bengen mission.agent.status_claimed. */
export async function claimStatus(
  journal: Pick<Journal, 'append' | 'view'>,
  job: AssignmentJob,
  claims: readonly StatusClaim[],
  text: string,
): Promise<CollabResult> {
  if (job.purpose !== 'work' || job.role !== 'lead') {
    return { ok: false, text: '只有统筹中的主管能向用户汇报进度。' };
  }
  if (claims.length === 0) return { ok: false, text: '至少声称一项任务状态。' };
  if ([...text].length === 0) return { ok: false, text: '汇报正文不能为空。' };
  const tasks = tasksOf(journal.view());
  if (tasks === undefined) return { ok: false, text: '执行记录的推算缺少任务，没法核对汇报。' };
  for (const claim of claims) {
    const task = tasks[claim.taskId];
    if (task === undefined) return { ok: false, text: `没有任务 ${claim.taskId}` };
    if (task.rootTaskId !== job.rootTaskId) return { ok: false, text: `任务 ${claim.taskId} 不在本根任务里` };
  }
  await journal.append([{
    type: 'agent.status_claimed',
    provenance: 'model',
    actor: { kind: 'agent', agentId: job.agent.agentId },
    scope: {},
    data: { agentId: job.agent.agentId, claims: [...claims], text: { modelText: text } },
  }]);
  return { ok: true, text: '已向用户汇报进度（模型自述，未核实记录）。' };
}

/** Collaboration tool host Called by runtime Substitute status_claimed (Producer runtime). */
export function withReportStatus(
  host: SubAgentHost, journal: Pick<Journal, 'append' | 'view'>, job: AssignmentJob,
): SubAgentHost {
  return { ...host, reportStatus: (claims, text) => claimStatus(journal, job, claims, text) };
}
