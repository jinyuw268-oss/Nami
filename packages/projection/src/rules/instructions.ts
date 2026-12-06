// 你的指示的推算规则（04 第 4.3 节；04b 第 15 节 InstructionState）：和消息一样进推算状态，键是那条事件的序号。
// 两种来源：intervention.instruction_added（kind=instruction），带附言的 approval.resolved（kind=approval_note，附言当指示，04 第 4.3 节）。
// 第一次被列进 model.call_started 的 input.includes.instructions 的那次模型调用记在 includedIn；没有就是 Agent 还没看到。
// 做事循环两步之间取“发给这个 Agent、还没看到的”（unseenInstructions）；新分派（重试、改派、退回）取这个任务的全部（instructionsForTask）；
// 界面按任务显示，并显示“看到了没有”。
// TODO(P1-09-B4-1): 根任务结束以后要不要把它的指示从状态里清掉（状态会随历史越长越大）：先不清。
// 与 I-20 是同一件事的两面：I-20 核 includes.instructions 里每个序号都指向一条存在的指示（intervention.instruction_added 或带附言的 approval.resolved），这里把同一份序号记成 includedIn。
import { isPlainObject, type AgentId, type AssignmentId, type EpochMs, type EventEnvelope, type ModelCallId, type Seq, type TaskId, type UserAttachment } from '@product/protocol';
import type { Projector } from '../projection.js';
import type { ApprovalState, ApprovalStatus } from './approvals.js';
import type { AssignmentState } from './assignments.js';
import { asCore, sortedValues } from './core.js';
import type { TaskState } from './tasks.js';

export type InstructionKind = 'instruction' | 'approval_note';

export interface InstructionState {
  seq: Seq; ts: EpochMs; kind: InstructionKind;
  agentId: AgentId;
  /** 取事件的 scope；scope 没写时从目标补（目标是任务就取它，是委派就取它所属的任务和根任务）。 */
  taskId?: TaskId; rootTaskId?: TaskId;
  /** 你写的原话（审批附言时是附言）：不是模型文字。带附件时可以是空的（04b 第 2.6 节）。 */
  text: string;
  /** “立即”：取 instruction_added 的 urgent；没写或不是布尔当 false，审批附言是 false（01 第 7.2 节）。 */
  urgent: boolean;
  userAttachments?: UserAttachment[];
  /** 第一次把它列进 includes.instructions 的那次模型调用：callId 和 model.call_started 的序号。 */
  includedIn?: { callId: ModelCallId; seq: Seq };
}

export type Instructions = Record<Seq, InstructionState>;
interface Before { tasks: Record<string, TaskState>; assignments: Record<string, AssignmentState>; approvals: Record<string, ApprovalState> }

const OPEN: ReadonlySet<ApprovalStatus> = new Set(['reviewing', 'pending']);

/** 任务和根任务：事件的 scope 优先，其次是目标或审批请求带的，最后从委派、任务查。 */
function placement(
  before: Before, scope: EventEnvelope['scope'], hint: { taskId?: TaskId; rootTaskId?: TaskId; assignmentId?: AssignmentId },
): Pick<InstructionState, 'taskId' | 'rootTaskId'> {
  const assignment = hint.assignmentId === undefined ? undefined : before.assignments[hint.assignmentId];
  const taskId = scope.taskId ?? hint.taskId ?? assignment?.taskId;
  const rootTaskId = scope.rootTaskId ?? hint.rootTaskId ?? (taskId === undefined ? undefined : before.tasks[taskId]?.rootTaskId) ?? assignment?.rootTaskId;
  return { ...(taskId === undefined ? {} : { taskId }), ...(rootTaskId === undefined ? {} : { rootTaskId }) };
}

/** includes.instructions；数据缺了这一块（格式不对是 I-02 的事）就当没列，推算不因此出错（I-04 要能推完整份记录）。 */
function listedInstructions(data: unknown): Seq[] {
  const input = isPlainObject(data) ? data['input'] : undefined;
  const includes = isPlainObject(input) ? input['includes'] : undefined;
  const list = isPlainObject(includes) ? includes['instructions'] : undefined;
  return Array.isArray(list) ? list.filter((seq): seq is Seq => typeof seq === 'number') : [];
}

function add(state: Instructions, item: InstructionState): Instructions {
  return { ...state, [item.seq]: item };
}

function applyEvent(state: Instructions, event: EventEnvelope, before: Before): Instructions {
  const e = asCore(event);
  switch (e.type) {
    case 'intervention.instruction_added': {
      const d = e.data;
      const target = d.target;
      const hint = !isPlainObject(target) ? {} : 'taskId' in target ? { taskId: target.taskId } : { assignmentId: target.assignmentId };
      return add(state, {
        seq: e.seq, ts: e.ts, kind: 'instruction', agentId: d.agentId, ...placement(before, e.scope, hint), text: d.text,
        urgent: d.urgent === true,
        ...(d.userAttachments === undefined ? {} : { userAttachments: d.userAttachments }),
      });
    }
    case 'approval.resolved': {
      const answer = e.data.answer;
      const note = answer !== undefined && (answer.kind === 'approve' || answer.kind === 'deny') ? answer.note : undefined;
      const approval = before.approvals[e.data.approvalId];
      if (note === undefined || note === '' || approval === undefined || !OPEN.has(approval.status.value)) return state;
      const request = approval.request;
      const agentId = request.agentId ?? e.scope.agentId;
      if (agentId === undefined) return state;
      const hint = { ...(request.rootTaskId === undefined ? {} : { rootTaskId: request.rootTaskId }), ...(request.call?.assignmentId === undefined ? {} : { assignmentId: request.call.assignmentId }) };
      return add(state, { seq: e.seq, ts: e.ts, kind: 'approval_note', agentId, ...placement(before, e.scope, hint), text: note, urgent: false });
    }
    case 'model.call_started': {
      let next = state;
      for (const seq of listedInstructions(e.data)) {
        const item = next[seq];
        if (item !== undefined && item.includedIn === undefined) next = { ...next, [seq]: { ...item, includedIn: { callId: e.data.callId, seq: e.seq } } };
      }
      return next;
    }
    default: return state;
  }
}

export const instructions: Projector<Instructions, Before> = {
  name: 'instructions', version: 2,
  initial: () => ({}),
  apply: applyEvent,
};

// ---- 读法：做事循环（E）和界面（G2）用 ----

interface HasInstructions { readonly instructions: Instructions }

function inOrder(state: HasInstructions, keep: (item: InstructionState) => boolean): InstructionState[] {
  return sortedValues(state.instructions).filter(keep).sort((a, b) => a.seq - b.seq);
}

/** 发给这个 Agent、Agent 还没看到的（没有 includedIn）：做事循环两步之间放进 inbox 的就是它们，按序号排。 */
export function unseenInstructions(state: HasInstructions, agentId: AgentId): InstructionState[] {
  return inOrder(state, (item) => item.agentId === agentId && item.includedIn === undefined);
}

/** 发给这个 Agent 的全部，看到没看到的都在。 */
export function instructionsForAgent(state: HasInstructions, agentId: AgentId): InstructionState[] {
  return inOrder(state, (item) => item.agentId === agentId);
}

/** 对这个任务说过的全部：新分派（重试、改派、退回）带上它们（04 第 4.3 节）；界面按任务显示。 */
export function instructionsForTask(state: HasInstructions, taskId: TaskId): InstructionState[] {
  return inOrder(state, (item) => item.taskId === taskId);
}

/** 这个根任务下的全部（含各子任务）。 */
export function instructionsForRoot(state: HasInstructions, rootTaskId: TaskId): InstructionState[] {
  return inOrder(state, (item) => item.rootTaskId === rootTaskId);
}
