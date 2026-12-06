// 委派的推算规则（04b 第 3.3 节的图；形状照 04b 第 15 节 AssignmentState）。
import type {
  AgentId, AssignmentCreatedData, AssignmentError, AssignmentId, AssignmentPurpose, EpochMs, EventEnvelope, Seq, TaskId,
} from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import { asCore, patch, sortedValues } from './core.js';
import type { TaskState } from './tasks.js';

export type AssignmentStatus = 'queued' | 'running' | 'waiting' | 'interrupted' | 'completed' | 'failed' | 'cancelled';

export interface AssignmentState {
  assignmentId: AssignmentId; taskId: TaskId; rootTaskId: TaskId; assigneeAgentId: AgentId;
  requester: AssignmentCreatedData['requester']; purpose: AssignmentPurpose; attempt: number;
  reason: AssignmentCreatedData['reason']; provider: string;
  /** 创建它的 assignment.created 的序号和时间。 */
  seq: Seq; ts: EpochMs;
  /** paused：根任务暂停时进行中、等待中的委派带的推算标记，不另写事件（04b 第 3.3 节）。takenOver：接管在阶段 4、5。 */
  status: Tracked<AssignmentStatus>; paused: boolean; takenOver: boolean;
  error?: AssignmentError; reportedSeq?: Seq;
  /** assignment.reported 的 to：结果交给谁（07 第 6.2 节的“回给”）。 */
  reportedTo?: AssignmentCreatedData['requester'];
}

export type Assignments = Record<string, AssignmentState>;
interface Before { tasks: Record<string, TaskState> }

const FINAL: ReadonlySet<AssignmentStatus> = new Set(['completed', 'failed', 'cancelled']);
/** 图上每个状态允许的来路；不在其中的事件不改状态（写入方的前提检查已拦，这里不替它报错）。 */
const FROM: Readonly<Record<AssignmentStatus, readonly AssignmentStatus[]>> = {
  queued: [],
  running: ['queued', 'waiting', 'interrupted'],
  waiting: ['running'],
  interrupted: ['running', 'waiting'],
  completed: ['running'],
  failed: ['running'],
  cancelled: ['queued', 'running', 'waiting', 'interrupted'],
};

function move(asg: AssignmentState | undefined, to: AssignmentStatus, e: EventEnvelope): AssignmentState | undefined {
  if (asg === undefined || !FROM[to].includes(asg.status.value)) return undefined;
  return { ...asg, status: track(to, e), paused: FINAL.has(to) || to === 'running' ? false : asg.paused };
}

function applyEvent(state: Assignments, event: EventEnvelope, before: Before): Assignments {
  const e = asCore(event);
  switch (e.type) {
    case 'assignment.created': {
      const d = e.data;
      return patch(state, d.assignmentId, {
        assignmentId: d.assignmentId, taskId: d.taskId, rootTaskId: before.tasks[d.taskId]?.rootTaskId ?? d.taskId,
        assigneeAgentId: d.assigneeAgentId, requester: d.requester, purpose: d.purpose, attempt: d.attempt, reason: d.reason,
        provider: d.provider, seq: e.seq, ts: e.ts, status: track('queued', e), paused: false, takenOver: false,
      });
    }
    case 'assignment.started': return patch(state, e.data.assignmentId, move(state[e.data.assignmentId], 'running', e));
    case 'assignment.resumed': {
      const asg = state[e.data.assignmentId];
      if (asg?.paused === true && asg.status.value !== 'interrupted') return patch(state, asg.assignmentId, { ...asg, paused: false });
      return patch(state, e.data.assignmentId, move(asg, 'running', e));
    }
    case 'assignment.interrupted': return patch(state, e.data.assignmentId, move(state[e.data.assignmentId], 'interrupted', e));
    case 'assignment.completed': return patch(state, e.data.assignmentId, move(state[e.data.assignmentId], 'completed', e));
    case 'assignment.cancelled': return patch(state, e.data.assignmentId, move(state[e.data.assignmentId], 'cancelled', e));
    case 'assignment.failed': {
      const moved = move(state[e.data.assignmentId], 'failed', e);
      return patch(state, e.data.assignmentId, moved && { ...moved, error: e.data.error });
    }
    case 'assignment.reported': {
      const asg = state[e.data.assignmentId];
      return patch(state, e.data.assignmentId, asg && { ...asg, reportedSeq: e.seq, reportedTo: e.data.to });
    }
    case 'agent.waiting_started':
    case 'agent.waiting_ended': {
      const id = e.scope.assignmentId;
      const asg = id === undefined ? undefined : state[id];
      if (asg === undefined) return state;
      if (e.type === 'agent.waiting_started') return patch(state, asg.assignmentId, move(asg, 'waiting', e));
      return asg.status.value === 'waiting' ? patch(state, asg.assignmentId, move(asg, 'running', e)) : state;
    }
    case 'task.paused': {
      let next = state;
      for (const asg of sortedValues(state)) {
        const live = asg.status.value === 'running' || asg.status.value === 'waiting';
        if (live && !asg.paused && asg.rootTaskId === e.data.taskId) next = patch(next, asg.assignmentId, { ...asg, paused: true });
      }
      return next;
    }
    default: return state;
  }
}

export const assignments: Projector<Assignments, Before> = {
  name: 'assignments', version: 2,
  initial: () => ({}),
  apply: applyEvent,
};
