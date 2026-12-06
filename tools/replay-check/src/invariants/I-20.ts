// I-20 Model input is retroactive (01 Section 10;04 Section 4.2, 4.3;11 Section 6.2): Each Article model.call_started It's...input.includes The call was sent back to the authorities, and the results were sent back.
// All entries are in line. Offline.includes Check, three floors:
// All of the 1 column really has: includes.instructions The serial number of the article is directed at intervention.instruction_added, or with an accompanying statement (answer.note It's not empty.approval.resolved
//    includes.messages Every sign in it has a much earlier one.message.sent; includes.reports Every assignment sign in it has a much earlier one.assignment.reported;
// 2 The instructions are all listed: your instructions to enter the next call for the target assignment (04 Section 4.3). When the instructions are received, the target assignment (target is mission by mission) is listed at least once in the call for the target assignment,
//    Not reported on the first call after it. Quite a while later - writing lists and instructions may be back and forth, and the instructions happen to be after the list is assembled.call_started Before writing (01,04 without this time series);
// 3 Context list itself (in thousands of United States dollars)input.manifest♪ Take it or leave it, it's not in the column ♪blobs by the event directory (I-02 and I-18 No, no, no, no.
// Partly exported, filtered by root, events outside the scope of the list are not visible: the serial number is earlier than the first, and missing messages and returns are not reported (only in non-screened records starting with article 1).
// Read-only includes Number of fields to be used for each type, not whole fields verified by directory: data format is not correct I-02 The thing is, A6 The second round of the modified fields (the deadline for approval, etc.) will not be touched.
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
  if (instructions === undefined || messages === undefined || reports === undefined) return undefined;   // Data is not formatted I-02 About what?
  return { seq: event.seq, agentId: event.scope.agentId, taskId: event.scope.taskId, assignmentId: event.scope.assignmentId, instructions, messages, reports };
}

/** The approval reply with the accompanying statement: answer.note It's a non-empty string.*/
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
        // The approval is attached to the approval.Agent: Look at this one.scope No, just read the same connection number.approval.requested It's...scope.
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
