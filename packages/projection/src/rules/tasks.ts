// 任务的推算规则（04b 第 3.2 节的表和根任务的图；形状照 04b 第 15 节 TaskState）。
// 根任务“拟方案中”的出入照图上的事件：plan.confirmed 进入进行中并记下 planId，plan.discarded 取消；前提与方案规则同一条（confirmable）。
// 拟方案中被重启中断（已暂停）时确认，只记下 planId，同一批的 task.resumed 再让它进入进行中（04b 第 13 节）。
import   type {
  AgentId, ArtifactId, AssignmentId, EpochMs, EventEnvelope, ExpectedOutput, PlanId, Seq, TaskId, TeamRef, TextField, UserAttachment,
} from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import { asCore, patch, sortedValues } from './core.js';
import type { AssignmentState } from './assignments.js';
import { confirmable, type PlanState } from './plans.js';

export type TaskStatus = 'pending' | 'ready' | 'running' | 'completed' | 'failed' | 'stopped' | 'cancelled';
export type RootStatus = 'planning' | 'running' | 'paused' | 'completed' | 'failed' | 'stopped' | 'cancelled';
export type PauseReason = 'budget' | 'interrupted' | 'user';

export interface RootInfo {
  request: string; workspace: string; team: TeamRef; start: 'plan_first' | 'workflow' | 'solo'; leadAgentId: AgentId;
  maxParallel: number; planId?: PlanId; paused: Tracked<PauseReason | null>;
  /** 这个根任务里你给过的全部附件，按 ref 查（04b 第 2.6 节）。 */
  userAttachments?: Record<string, UserAttachment>;
  /** 发起时那一条上的附件。后面汇进来的不放这里，对话里的原话气泡只用这份（07 第 5.6 节）。 */
  openedWith?: UserAttachment[];
}

export interface TaskState {
  taskId: TaskId; parentId: TaskId | null; rootTaskId: TaskId; title: TextField; planItemId?: string;
  /** 创建它的 task.created 的序号和时间（像 MessageState 的 seq、ts）：界面的对话行按它排，不随状态变化跳动。 */
  seq: Seq; ts: EpochMs;
  /** task.created、task.updated 的 set.assigneeAgentId、intervention.reassigned 的 toAgentId；依据是进入这个值的那条事件。 */
  assigneeAgentId: Tracked<AgentId | null>;
  /** 最近一次改派的上一任（intervention.reassigned 的 fromAgentId）；没改派过就没有。 */
  reassignedFrom?: Tracked<AgentId>; dependsOn: Tracked<TaskId[]>; expectedOutputs: Tracked<ExpectedOutput[]>;
  status: Tracked<TaskStatus | RootStatus>;
  /** 子任务从方案项解出来的附件全文（04b 第 2.6 节）。根任务的全表在 root.userAttachments。 */
  userAttachments?: UserAttachment[];
  openWork: Tracked<AssignmentId | null>; workCount: number; returnCount: number;
  artifacts: Tracked<ArtifactId[]>; blockedBy: Tracked<TaskId[]>;
  root?: RootInfo;
}

export type Tasks = Record<string, TaskState>;
interface Before { assignments: Record<string, AssignmentState>; plans: Record<string, PlanState> }

const BLOCKING: ReadonlySet<string> = new Set(['failed', 'stopped', 'cancelled']);

function setStatus(task: TaskState | undefined, value: TaskStatus | RootStatus, e: EventEnvelope): TaskState | undefined {
  if (task === undefined || task.status.value === value) return task;
  return { ...task, status: track(value, e) };
}

function workOf(before: Before, assignmentId: AssignmentId): AssignmentState | undefined {
  const asg = before.assignments[assignmentId];
  return asg?.purpose === 'work' ? asg : undefined;
}

function applyEvent(tasks: Tasks, event: EventEnvelope, before: Before): Tasks {
  const e = asCore(event);
  switch (e.type) {
    case 'task.created': {
      const d = e.data;
      const none = track(null, e);
      const base = {
        taskId: d.taskId, seq: e.seq, ts: e.ts, workCount: 0, returnCount: 0, openWork: none, artifacts: track([], e), blockedBy: track([], e),
      };
      if (d.parentId === null) {
        return patch(tasks, d.taskId, {
          ...base, parentId: null, rootTaskId: d.taskId, title: d.title, assigneeAgentId: track(d.leadAgentId, e),
          dependsOn: track([], e), expectedOutputs: track([], e), status: track(d.start === 'plan_first' ? 'planning' : 'running', e),
          root: {
            request: d.request, workspace: d.workspace, team: d.team, start: d.start, leadAgentId: d.leadAgentId,
            maxParallel: d.maxParallel, paused: none,
            ...(d.userAttachments === undefined ? {} : { userAttachments: byRef(d.userAttachments), openedWith: [...d.userAttachments] }),
          },
        });
      }
      return patch(tasks, d.taskId, {
        ...base, parentId: d.parentId, rootTaskId: tasks[d.parentId]?.rootTaskId ?? d.parentId, title: d.title,
        planItemId: d.planItemId, assigneeAgentId: track(d.assigneeAgentId, e), dependsOn: track(d.dependsOn, e),
        expectedOutputs: track(d.expectedOutputs, e), status: track('pending', e),
        ...(d.userAttachments === undefined ? {} : { userAttachments: [...d.userAttachments] }),
      });
    }
    case 'task.ready': return patch(tasks, e.data.taskId, setStatus(tasks[e.data.taskId], 'ready', e));
    case 'task.completed': {
      const task = setStatus(tasks[e.data.taskId], 'completed', e);
      return patch(tasks, e.data.taskId, task && { ...task, artifacts: track(e.data.artifacts, e) });
    }
    case 'task.failed': return patch(tasks, e.data.taskId, setStatus(tasks[e.data.taskId], 'failed', e));
    case 'task.stopped': return patch(tasks, e.data.taskId, setStatus(tasks[e.data.taskId], 'stopped', e));
    case 'task.cancelled': return patch(tasks, e.data.taskId, setStatus(tasks[e.data.taskId], 'cancelled', e));
    case 'task.reopened': {
      const reopened = setStatus(tasks[e.data.taskId], 'ready', e);
      let next = patch(tasks, e.data.taskId, reopened && { ...reopened, returnCount: e.data.returnCount });
      for (const task of sortedValues(next)) {
        if (task.status.value === 'ready' && task.dependsOn.value.includes(e.data.taskId)) next = patch(next, task.taskId, setStatus(task, 'pending', e));
      }
      return next;
    }
    case 'task.paused':
    case 'task.resumed': {
      const task = tasks[e.data.taskId];
      if (task?.root === undefined) return tasks;
      const paused = e.type === 'task.paused';
      const status = paused ? 'paused' : task.root.planId === undefined && task.root.start === 'plan_first' ? 'planning' : 'running';
      if (!paused && task.status.value !== 'paused') return tasks;
      const moved = setStatus(task, status, e) ?? task;
      return patch(tasks, task.taskId, { ...moved, root: { ...task.root, paused: track(paused ? e.data.reason : null, e) } });
    }
    case 'task.updated': {
      const task = tasks[e.data.taskId];
      if (task === undefined) return tasks;
      const { title, dependsOn, expectedOutputs, assigneeAgentId } = e.data.set;
      return patch(tasks, task.taskId, {
        ...task,
        ...(title === undefined ? {} : { title }),
        ...(dependsOn === undefined ? {} : { dependsOn: track(dependsOn, e) }),
        ...(expectedOutputs === undefined ? {} : { expectedOutputs: track(expectedOutputs, e) }),
        ...(assigneeAgentId === undefined ? {} : { assigneeAgentId: track(assigneeAgentId, e) }),
      });
    }
    case 'intervention.reassigned': {
      const task = tasks[e.data.taskId];
      if (task === undefined) return tasks;
      return patch(tasks, task.taskId, {
        ...task,
        assigneeAgentId: track(e.data.toAgentId, e),
        reassignedFrom: track(e.data.fromAgentId, e),
      });
    }
    case 'assignment.created': {
      const task = tasks[e.data.taskId];
      if (task === undefined || e.data.purpose !== 'work') return tasks;
      let status = task.status.value;
      if (task.root === undefined && (status === 'failed' || status === 'stopped')) {
        status = task.dependsOn.value.every((dep) => tasks[dep]?.status.value === 'completed') ? 'ready' : 'pending';
      }
      const moved = setStatus(task, status, e) ?? task;
      return patch(tasks, task.taskId, { ...moved, openWork: track(e.data.assignmentId, e), workCount: task.workCount + 1 });
    }
    case 'assignment.started':
    case 'assignment.resumed': {
      const asg = workOf(before, e.data.assignmentId);
      const task = asg && tasks[asg.taskId];
      if (task === undefined) return tasks;
      const value = task.status.value;
      const resumable = task.root === undefined ? value === 'ready' || value === 'pending' : value === 'failed' || value === 'stopped';
      return resumable ? patch(tasks, task.taskId, setStatus(task, 'running', e)) : tasks;
    }
    case 'assignment.completed':
    case 'assignment.failed':
    case 'assignment.cancelled': {
      const asg = workOf(before, e.data.assignmentId);
      const task = asg && tasks[asg.taskId];
      if (task?.openWork.value !== e.data.assignmentId) return tasks;
      return patch(tasks, task.taskId, { ...task, openWork: track(null, e) });
    }
    case 'plan.confirmed': {
      const plan = before.plans[e.data.planId];
      const task = confirmable(plan, e.data.revision) ? tasks[plan.rootTaskId] : undefined;
      if (task?.root === undefined) return tasks;
      const planning = task.status.value === 'planning';
      if (!planning && task.root.planId === e.data.planId) return tasks;
      const moved = planning ? setStatus(task, 'running', e) ?? task : task;
      return patch(tasks, task.taskId, { ...moved, root: { ...task.root, planId: e.data.planId } });
    }
    case 'plan.discarded': {
      const plan = before.plans[e.data.planId];
      const task = plan?.status.value === 'awaiting_confirmation' ? tasks[plan.rootTaskId] : undefined;
      if (task?.status.value !== 'planning') return tasks;
      return patch(tasks, task.taskId, setStatus(task, 'cancelled', e));
    }
    case 'intervention.instruction_added':
      return mergeAttachments(tasks, e.scope.rootTaskId, e.data.userAttachments);
    case 'message.sent':
      return e.data.from.kind === 'user' && e.data.kind === 'answer'
        ? mergeAttachments(tasks, e.scope.rootTaskId, e.data.userAttachments)
        : tasks;
    default: return tasks;
  }
}

function byRef(list: readonly UserAttachment[]): Record<string, UserAttachment> {
  const out: Record<string, UserAttachment> = {};
  for (const att of list) out[att.ref] = att;
  return out;
}

/** 指示和回答里的附件汇进根任务，按 ref 查。已经有的同一份不换对象。 */
function mergeAttachments(tasks: Tasks, rootTaskId: TaskId | undefined, list: readonly UserAttachment[] | undefined): Tasks {
  if (rootTaskId === undefined || list === undefined || list.length === 0) return tasks;
  const task = tasks[rootTaskId];
  if (task?.root === undefined) return tasks;
  const prev = task.root.userAttachments ?? {};
  const next: Record<string, UserAttachment> = { ...prev };
  let changed = false;
  for (const att of list) {
    const had = next[att.ref];
    if (had !== undefined && had.name === att.name && had.kind === att.kind && had.blob.hash === att.blob.hash && had.blob.size === att.blob.size && had.blob.mime === att.blob.mime) continue;
    next[att.ref] = att;
    changed = true;
  }
  if (!changed) return tasks;
  return patch(tasks, rootTaskId, { ...task, root: { ...task.root, userAttachments: next } });
}

/** blockedBy：上游处于失败、停下、取消时列出（04b 第 3.2 节）；依据是那些上游当前状态的依据。 */
function refreshBlocked(tasks: Tasks, e: EventEnvelope): Tasks {
  let next = tasks;
  for (const task of sortedValues(tasks)) {
    const upstream = task.dependsOn.value
      .map((dep) => tasks[dep])
      .filter((dep): dep is TaskState => dep !== undefined && BLOCKING.has(dep.status.value));
    const ids = upstream.map((dep) => dep.taskId);
    const current = task.blockedBy.value;
    if (ids.length === current.length && ids.every((id, i) => id === current[i])) continue;
    next = patch(next, task.taskId, { ...task, blockedBy: track(ids, e, ...upstream.map((dep) => dep.status)) });
  }
  return next;
}

export const tasks: Projector<Tasks, Before> = {
  name: 'tasks', version: 4,
  initial: () => ({}),
  apply(state, event, before) {
    const next = applyEvent(state, event, before);
    return next === state ? state : refreshBlocked(next, event);
  },
};
