// I-20 模型输入可追溯（01 第 10 节；04 第 4.2、4.3 节；11 第 6.2 节）：每条 model.call_started 的 input.includes 列出这次调用纳入的指示、消息、结果回传，
// 纳入的都要列。离线按 includes 核对，三层：
// ① 列的都真有：includes.instructions 的序号在本条之前，指向 intervention.instruction_added，或带附言（answer.note 非空）的 approval.resolved
//    includes.messages 里的每个标识有更早的 message.sent；includes.reports 里的每个委派标识有更早的 assignment.reported；
// ② 纳入的指示都列了：你的指示进入目标委派的下一次调用（04 第 4.3 节）。指示到了之后，目标委派（目标是任务时按任务）的调用里至少有一次列了它，
//    没有就报在它之后的第一次调用上。暂定：晚一次才列不报——写清单和写指示可能前后脚，指示恰好落在清单组好之后、call_started 写入之前（01、04 没写这个时序）；
// ③ 上下文清单本身（input.manifest）带不带、列没列进 blobs，由事件目录（I-02）和 I-18 管，这里不重复。
// 部分导出、按根任务筛选的导出里，范围之外的事件看不到：序号早于第一条的不报，范围里缺的消息和回传也不报（只在从第 1 条起、不筛选的记录里报缺）。
// 只读 includes 和各类型要用的几个字段，不整段按目录校验：数据格式不对是 I-02 的事，A6 第二轮还在改的字段（审批的期限等）不碰。
import { isPlainObject, type EventEnvelope } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { VerifyRecord } from '../../record.js';
import type { Violation } from '../../verify-report.js';

interface CallInfo { seq: number; agentId: string | undefined; taskId: string | undefined; assignmentId: string | undefined; instructions: number[]; messages: string[]; reports: string[] }
interface Instruction { seq: number; agentId: string; assignmentId?: string; taskId?: string }

const field = (value: unknown, key: string): unknown => (isPlainObject(value) ? value[key] : undefined);
const strings = (value: unknown): string[] | undefined => (Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : undefined);
const numbers = (value: unknown): number[] | undefined => (Array.isArray(value) && value.every((item) => typeof item === 'number') ? value : undefined);

function callOf(event: EventEnvelope): CallInfo | undefined {
  const includes = field(field(event.data, 'input'), 'includes');
  const instructions = numbers(field(includes, 'instructions'));
  const messages = strings(field(includes, 'messages'));
  const reports = strings(field(includes, 'reports'));
  if (instructions === undefined || messages === undefined || reports === undefined) return undefined;   // 数据不合格式是 I-02 的事
  return { seq: event.seq, agentId: event.scope.agentId, taskId: event.scope.taskId, assignmentId: event.scope.assignmentId, instructions, messages, reports };
}

/** 带附言的审批回答：answer.note 是非空字符串。 */
function hasNote(event: EventEnvelope): boolean {
  const note = field(field(event.data, 'answer'), 'note');
  return event.type === 'approval.resolved' && typeof note === 'string' && note !== '';
}

const isInstruction = (event: EventEnvelope): boolean => event.type === 'intervention.instruction_added' || hasNote(event);

function isComplete(record: VerifyRecord): boolean {
  const manifest = record.manifest;
  return record.events[0]?.seq === 1 && (manifest === undefined || (manifest.rootTaskIds.length === 0 && manifest.runs.length <= 1));
}

export const invariant: InvariantCheck = {
  id: 'I-20',
  check(record) {
    const events = record.events;
    const complete = isComplete(record);
    const bySeq = new Map(events.map((event) => [event.seq, event]));
    const messageSeq = new Map<string, number>();
    const reportSeq = new Map<string, number>();
    const requestedAgent = new Map<string, string>();
    const calls: CallInfo[] = [];
    const instructions: Instruction[] = [];
    for (const event of events) {
      if (event.type === 'model.call_started') {
        const call = callOf(event);
        if (call !== undefined) calls.push(call);
      } else if (event.type === 'message.sent') {
        const id = field(event.data, 'messageId');
        if (typeof id === 'string' && !messageSeq.has(id)) messageSeq.set(id, event.seq);
      } else if (event.type === 'assignment.reported') {
        const id = field(event.data, 'assignmentId');
        if (typeof id === 'string' && !reportSeq.has(id)) reportSeq.set(id, event.seq);
      } else if (event.type === 'approval.requested' && event.corr !== undefined && event.scope.agentId !== undefined) {
        requestedAgent.set(event.corr, event.scope.agentId);
      }
    }
    for (const event of events) {
      if (event.type === 'intervention.instruction_added') {
        const agentId = field(event.data, 'agentId');
        const target = field(event.data, 'target');
        const assignmentId = field(target, 'assignmentId');
        const taskId = field(target, 'taskId');
        if (typeof agentId === 'string') {
          instructions.push({ seq: event.seq, agentId, ...(typeof assignmentId === 'string' ? { assignmentId } : {}), ...(typeof taskId === 'string' ? { taskId } : {}) });
        }
      } else if (hasNote(event)) {
        // 审批附言归提出这次审批的 Agent：看这条自己的 scope，没有就看同一关联号的 approval.requested 的 scope。
        const agentId = event.scope.agentId ?? (event.corr === undefined ? undefined : requestedAgent.get(event.corr));
        if (agentId !== undefined) instructions.push({ seq: event.seq, agentId, ...(event.scope.assignmentId === undefined ? {} : { assignmentId: event.scope.assignmentId }) });
      }
    }

    const violations: Violation[] = [];
    const add = (seq: number, message: string, basis: number[] = []): void => {
      violations.push({ seq, message, basis });
    };
    for (const call of calls) {
      for (const seq of call.instructions) {
        const target = bySeq.get(seq);
        if (seq >= call.seq) add(call.seq, `includes.instructions 的第 ${seq} 条不在本条之前`, [seq]);
        else if (target === undefined) {
          if (complete) add(call.seq, `includes.instructions 的第 ${seq} 条不在记录里`);
        } else if (!isInstruction(target)) {
          add(call.seq, `includes.instructions 的第 ${seq} 条是 ${target.type}，不是指示（intervention.instruction_added 或带附言的 approval.resolved）`, [seq]);
        }
      }
      for (const [list, seqs, what] of [[call.messages, messageSeq, 'message.sent'], [call.reports, reportSeq, 'assignment.reported']] as const) {
        for (const id of list) {
          const seq = seqs.get(id);
          if (seq === undefined) {
            if (complete) add(call.seq, `includes 列的 ${id} 在本条之前没有 ${what}`);
          } else if (seq >= call.seq) add(call.seq, `includes 列的 ${id} 的 ${what} 在第 ${seq} 条，不在本条之前`, [seq]);
        }
      }
    }
    for (const instruction of instructions) {
      const later = calls.filter((call) => call.seq > instruction.seq && call.agentId === instruction.agentId
        && (instruction.assignmentId === undefined || call.assignmentId === instruction.assignmentId)
        && (instruction.taskId === undefined || call.taskId === instruction.taskId));
      const first = later[0];
      if (first !== undefined && !later.some((call) => call.instructions.includes(instruction.seq))) {
        add(first.seq, `第 ${instruction.seq} 条指示到了以后，这个委派的调用都没有把它列进 includes.instructions`, [instruction.seq]);
      }
    }
    return { checked: calls.length, violations };
  },
};
