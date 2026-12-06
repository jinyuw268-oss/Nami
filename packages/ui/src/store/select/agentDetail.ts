// Agent 详情（07 第 7 节；验收 2-18）：岗位、模型、当前状态、本根任务里经手的任务。模型写法同 07 第 5.4 节。
import type { AgentId, EpochMs, ModelSummary, TaskId, TextField } from '@product/protocol';
import { deriveDisplay, type ConnectionView, type WorldState } from '@product/projection';
import type { ConnectionState } from '@product/client';
import { modelDisplayName, modelText, readDefaultModel, type AgentModelView } from './newTaskAgents.js';
import { rootPhase } from './rootTask.js';
import { activityStatusText } from '../../text/activity.js';
import { CARD_STATUS, phaseText } from '../../text/task.js';

export interface HandledTask {
  readonly taskId: TaskId;
  readonly title: TextField;
  readonly status: string;
}

export interface AgentDetailModel {
  readonly agentId: AgentId;
  readonly name: TextField;
  readonly role: TextField;
  readonly model: string;
  readonly status: string;
  /** 正在忙的是别的根任务时，那个任务的标题。 */
  readonly elsewhere?: TextField;
  /** 选中的 Agent 不在当前根任务的团队里（07 第 10 节）。 */
  readonly absent: boolean;
  readonly tasks: readonly HandledTask[];
}

const CHILD_STATUS: ReadonlySet<string> = new Set(['pending', 'ready', 'running', 'completed', 'failed', 'stopped', 'cancelled']);

function connectionOf(connection: ConnectionState): ConnectionView {
  return connection.kind === 'disconnected'
    ? { state: 'disconnected', lastUpdateAt: connection.lastFrameAt ?? connection.since }
    : { state: 'connected' };
}

function modelOf(world: WorldState, agentId: AgentId, models: readonly ModelSummary[]): string {
  const ref = world.agents[agentId]?.spec.value.modelRef ?? null;
  const view: AgentModelView = ref === null
    ? { kind: 'follow', current: readDefaultModel(world, models) }
    : { kind: 'own', text: modelDisplayName(ref, models) };
  return modelText(view);
}

function taskStatus(world: WorldState, taskId: TaskId): string {
  const task = world.tasks[taskId];
  if (task === undefined) return '';
  const value = task.status.value;
  if (CHILD_STATUS.has(value) && task.parentId !== null) return CARD_STATUS[value as keyof typeof CARD_STATUS];
  return phaseText(rootPhase(task), '');
}

function inTeam(world: WorldState, agentId: AgentId, rootId: TaskId): boolean {
  const root = world.tasks[rootId];
  if (root?.root?.leadAgentId === agentId || root?.assigneeAgentId.value === agentId) return true;
  for (const task of Object.values(world.tasks)) {
    if (task.rootTaskId !== rootId && task.taskId !== rootId) continue;
    if (task.assigneeAgentId.value === agentId || task.reassignedFrom?.value === agentId) return true;
  }
  for (const assignment of Object.values(world.assignments)) {
    if (assignment.rootTaskId === rootId && assignment.assigneeAgentId === agentId) return true;
  }
  return false;
}

function handled(world: WorldState, agentId: AgentId, rootId: TaskId): HandledTask[] {
  const ids = new Set<TaskId>();
  for (const task of Object.values(world.tasks)) {
    if (task.rootTaskId !== rootId && task.taskId !== rootId) continue;
    if (task.assigneeAgentId.value === agentId || task.reassignedFrom?.value === agentId || task.root?.leadAgentId === agentId) ids.add(task.taskId);
  }
  for (const assignment of Object.values(world.assignments)) {
    if (assignment.rootTaskId === rootId && assignment.assigneeAgentId === agentId) ids.add(assignment.taskId);
  }
  return [...ids].sort().flatMap((taskId) => {
    const task = world.tasks[taskId];
    return task === undefined ? [] : [{ taskId, title: task.title, status: taskStatus(world, taskId) }];
  }).sort((a, b) => (world.tasks[a.taskId]?.seq ?? 0) - (world.tasks[b.taskId]?.seq ?? 0));
}

/** 没有这个 Agent、或已归档，返回 undefined。没有根任务时不算“不在团队里”，经手的任务为空。 */
export function selectAgentDetail(
  world: WorldState, agentId: AgentId, rootId: TaskId | undefined, now: EpochMs, models: readonly ModelSummary[], connection: ConnectionState,
): AgentDetailModel | undefined {
  const agent = world.agents[agentId];
  if (agent === undefined || agent.archived) return undefined;
  const shown = deriveDisplay(world, now, connectionOf(connection)).agents[agentId];
  const activity = shown?.activity.value;
  const status = connection.kind === 'disconnected' || activity === undefined
    ? '（未知）'
    : activityStatusText(activity, now, shown?.timerSince);
  const seat = agent.seat.value;
  const busy = seat === null ? undefined : world.assignments[seat];
  const elsewhere = busy !== undefined && rootId !== undefined && busy.rootTaskId !== rootId ? world.tasks[busy.rootTaskId]?.title : undefined;
  const absent = rootId !== undefined && !inTeam(world, agentId, rootId);
  return {
    agentId, name: agent.spec.value.name, role: agent.spec.value.role.title, model: modelOf(world, agentId, models), status,
    ...(elsewhere === undefined ? {} : { elsewhere }), absent, tasks: absent || rootId === undefined ? [] : handled(world, agentId, rootId),
  };
}
