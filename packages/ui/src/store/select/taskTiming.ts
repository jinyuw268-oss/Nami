// 任务用时（07 第 6.2 节）：事件缓存里第一次 assignment.started 到任务结束；进行中算到现在。
// 展开：等批准、等别人、执行工具。已结束的工具用 tool.call_finished.durationMs。
import type { EventEnvelope } from '@product/protocol';

export interface TaskTiming {
  readonly started: boolean;
  readonly totalMs: number;
  readonly approvalMs: number;
  readonly waitingMs: number;
  readonly toolMs: number;
}

const NONE: TaskTiming = { started: false, totalMs: 0, approvalMs: 0, waitingMs: 0, toolMs: 0 };

function isType<T extends EventEnvelope['type']>(event: EventEnvelope, type: T): event is EventEnvelope<T> {
  return event.type === type;
}

function endedAt(events: readonly EventEnvelope[], taskId: string): number | undefined {
  const times: number[] = [];
  for (const event of events) {
    if (isType(event, 'task.completed') && event.data.taskId === taskId) times.push(event.ts);
    else if (isType(event, 'task.failed') && event.data.taskId === taskId) times.push(event.ts);
    else if (isType(event, 'task.cancelled') && event.data.taskId === taskId) times.push(event.ts);
    else if (isType(event, 'task.stopped') && (event.data.taskId === taskId || event.scope.taskId === taskId)) times.push(event.ts);
  }
  return times.length === 0 ? undefined : Math.max(...times);
}

function overlap(from: number, to: number, start: number, end: number): number {
  return Math.max(0, Math.min(to, end) - Math.max(from, start));
}

/** open 为真：任务还在进行，右端用 now。 */
export function taskTiming(taskId: string, events: readonly EventEnvelope[], now: number, open: boolean): TaskTiming {
  const assignments = new Set(events.flatMap((event) => isType(event, 'assignment.created') && event.data.taskId === taskId ? [event.data.assignmentId] : []));
  const starts = events.flatMap((event) => isType(event, 'assignment.started') && assignments.has(event.data.assignmentId) ? [event.ts] : []);
  if (starts.length === 0) return NONE;
  const start = Math.min(...starts);
  const finished = endedAt(events, taskId);
  const end = open || finished === undefined ? now : finished;
  let approvalMs = 0;
  let waitingMs = 0;
  let toolMs = 0;
  const approvals = new Map<string, number>();
  const waits = new Map<string, number>();
  const tools = new Map<string, number>();
  for (const event of events) {
    if (event.scope.taskId !== taskId) continue;
    if (isType(event, 'approval.requested')) approvals.set(event.data.approvalId, event.ts);
    else if (isType(event, 'approval.resolved')) {
      const from = approvals.get(event.data.approvalId);
      if (from !== undefined) approvalMs += overlap(from, event.ts, start, end);
    } else if (isType(event, 'agent.waiting_started')) waits.set(event.data.waitId, event.ts);
    else if (isType(event, 'agent.waiting_ended')) {
      const from = waits.get(event.data.waitId);
      if (from !== undefined) waitingMs += overlap(from, event.ts, start, end);
    } else if (isType(event, 'tool.call_started')) tools.set(event.data.toolCallId, event.ts);
    else if (isType(event, 'tool.call_finished')) {
      tools.delete(event.data.toolCallId);
      toolMs += overlap(event.ts - event.data.durationMs, event.ts, start, end);
    }
  }
  if (open) for (const at of tools.values()) toolMs += overlap(at, now, start, end);
  return { started: true, totalMs: Math.max(0, end - start), approvalMs, waitingMs, toolMs };
}
