// Task timeline (07 Section 6.4): Each Agent Line, from event cache.now.
// Models, tools are solid; approvals, waiting for others to be empty; errors are red; hand-overs, messages, interventions are points.
import type { EventEnvelope } from '@product/protocol';

export interface TimelineMark {
  readonly agentId: string;
  readonly kind: 'model' | 'tool' | 'wait' | 'error' | 'handoff' | 'message' | 'intervention';
  readonly shape: 'bar' | 'hollow' | 'error' | 'point';
  readonly start: number;
  readonly end?: number;
  readonly seq: number;
  readonly label: string;
}

export interface TimelineRow { readonly agentId: string; readonly marks: readonly TimelineMark[] }

function isType<T extends EventEnvelope['type']>(event: EventEnvelope, type: T): event is EventEnvelope<T> {
  return event.type === type;
}

function agentOf(event: EventEnvelope): string | undefined {
  return event.scope.agentId;
}

interface OpenBar { agentId: string; start: number; seq: number }

/** Place order: the first time it appears, the same time it is marked.*/
export function taskTimeline(events: readonly EventEnvelope[], now: number): TimelineRow[] {
  const marks: TimelineMark[] = [];
  const models = new Map<string, OpenBar>();
  const tools = new Map<string, OpenBar>();
  const approvals = new Map<string, OpenBar>();
  const waits = new Map<string, OpenBar>();
  for (const event of events) {
    const agentId = agentOf(event);
    if (isType(event, 'model.call_started') && agentId !== undefined) models.set(event.data.callId, { agentId, start: event.ts, seq: event.seq });
    else if (isType(event, 'model.call_finished') || isType(event, 'model.call_failed')) {
      const open = models.get(event.data.callId);
      if (open !== undefined) {
        models.delete(event.data.callId);
        marks.push({ ...open, agentId: open.agentId, kind: event.type === 'model.call_failed' ? 'error' : 'model', shape: event.type === 'model.call_failed' ? 'error' : 'bar', end: event.ts, label: event.type === 'model.call_failed' ? '模型出错' : '模型调用' });
      }
    } else if (isType(event, 'tool.call_started') && agentId !== undefined) tools.set(event.data.toolCallId, { agentId, start: event.ts, seq: event.seq });
    else if (isType(event, 'tool.call_finished') || isType(event, 'tool.call_failed')) {
      const id = event.data.toolCallId;
      const open = tools.get(id);
      if (open !== undefined) {
        tools.delete(id);
        const failed = event.type === 'tool.call_failed' || (isType(event, 'tool.call_finished') && !event.data.ok);
        marks.push({ ...open, kind: failed ? 'error' : 'tool', shape: failed ? 'error' : 'bar', end: event.ts, label: failed ? '工具出错' : '工具' });
      }
    } else if (isType(event, 'approval.requested') && agentId !== undefined) approvals.set(event.data.approvalId, { agentId, start: event.ts, seq: event.seq });
    else if (isType(event, 'approval.resolved')) {
      const open = approvals.get(event.data.approvalId);
      if (open !== undefined) {
        approvals.delete(event.data.approvalId);
        marks.push({ ...open, kind: 'wait', shape: 'hollow', end: event.ts, label: '等批准' });
      }
    } else if (isType(event, 'agent.waiting_started') && agentId !== undefined) waits.set(event.data.waitId, { agentId, start: event.ts, seq: event.seq });
    else if (isType(event, 'agent.waiting_ended')) {
      const open = waits.get(event.data.waitId);
      if (open !== undefined) {
        waits.delete(event.data.waitId);
        marks.push({ ...open, kind: 'wait', shape: 'hollow', end: event.ts, label: '等别人' });
      }
    } else if (isType(event, 'handoff.delivered')) {
      marks.push({ agentId: event.data.fromAgentId, kind: 'handoff', shape: 'point', start: event.ts, seq: event.seq, label: '交接' });
    } else if (isType(event, 'message.sent') && event.data.from.kind === 'agent') {
      marks.push({ agentId: event.data.from.agentId, kind: 'message', shape: 'point', start: event.ts, seq: event.seq, label: '消息' });
    } else if (event.type.startsWith('intervention.') && agentId !== undefined) {
      marks.push({ agentId, kind: 'intervention', shape: 'point', start: event.ts, seq: event.seq, label: '介入' });
    }
  }
  for (const open of models.values()) marks.push({ ...open, kind: 'model', shape: 'bar', end: now, label: '模型调用' });
  for (const open of tools.values()) marks.push({ ...open, kind: 'tool', shape: 'bar', end: now, label: '工具' });
  for (const open of approvals.values()) marks.push({ ...open, kind: 'wait', shape: 'hollow', end: now, label: '等批准' });
  for (const open of waits.values()) marks.push({ ...open, kind: 'wait', shape: 'hollow', end: now, label: '等别人' });
  const order = new Map<string, number>();
  for (const mark of [...marks].sort((a, b) => a.start - b.start || a.seq - b.seq)) {
    if (!order.has(mark.agentId)) order.set(mark.agentId, order.size);
  }
  const rows = new Map<string, TimelineMark[]>();
  for (const mark of marks) {
    const list = rows.get(mark.agentId) ?? [];
    list.push(mark);
    rows.set(mark.agentId, list);
  }
  return [...rows.entries()]
    .sort((a, b) => (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0))
    .map(([agentId, row]) => ({ agentId, marks: row.sort((a, b) => a.start - b.start || a.seq - b.seq) }));
}
