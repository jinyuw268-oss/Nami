// I-11 End in pair (01 Section 10): the following table identifies each start event as exactly one end event; each model.retry_scheduled From the rear retryOf Point it at it.
// model.call_started Or the same.callId It's...model.retry_abandoned Finish. The end report is on the second end, the uncompleted report is on the start.
// live (Running) Allows not yet finished, but the latest one service.recovered The previous start must be completed (9.1 Step 4); final It's all over.
// Provisional (01 undetailed): no end of the beginning (some of the export starts may be before scope); no sign of the taking over, press computerSessionId Matching;
// tool.call_failed Only when it starts (started Yes false It's a failure before it starts.
import type { EventEnvelope, Seq } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { text } from './lookup.js';

interface Pair { start: string; ends: readonly string[]; key: string }

const PAIRS: readonly Pair[] = [
  { start: 'model.call_started', ends: ['model.call_finished', 'model.call_failed'], key: 'callId' },
  { start: 'tool.call_started', ends: ['tool.call_finished', 'tool.call_failed', 'tool.call_interrupted'], key: 'toolCallId' },
  { start: 'approval.requested', ends: ['approval.resolved'], key: 'approvalId' },
  { start: 'computer.session_started', ends: ['computer.session_ended'], key: 'computerSessionId' },
  { start: 'desktop.lease_granted', ends: ['desktop.lease_released'], key: 'leaseId' },
  { start: 'intervention.takeover_started', ends: ['intervention.takeover_released'], key: 'computerSessionId' },
  { start: 'agent.waiting_started', ends: ['agent.waiting_ended'], key: 'waitId' },
  { start: 'model.retry_scheduled', ends: ['model.retry_abandoned'], key: 'callId' },
];
const BY_START = new Map(PAIRS.map((pair) => [pair.start, pair]));
const BY_END = new Map(PAIRS.flatMap((pair) => pair.ends.map((end) => [end, pair] as const)));

interface Open { start: EventEnvelope; ended: Seq | undefined }

export const invariant: InvariantCheck = {
  id: 'I-11',
  check(record) {
    const violations: Violation[] = [];
    const open = new Map<string, Open>();
    const close = (slot: string, end: EventEnvelope): void => {
      const entry = open.get(slot);
      if (entry === undefined) return;
      if (entry.ended === undefined) entry.ended = end.seq;
      else violations.push({ seq: end.seq, message: `${entry.start.type}（第 ${entry.start.seq} 条）在第 ${entry.ended} 条已经结束，${end.type} 是第二个结束`, basis: [entry.start.seq, entry.ended] });
    };
    let recoveredAt = 0;
    for (const event of record.events) {
      if (event.type === 'service.recovered') recoveredAt = event.seq;
      if (event.type === 'model.call_started') {
        const retryOf = text(event, 'retryOf');
        if (retryOf !== undefined) close(`model.retry_scheduled:${retryOf}`, event);
      }
      const started = BY_START.get(event.type);
      const startKey = started === undefined ? undefined : text(event, started.key);
      if (started !== undefined && startKey !== undefined) open.set(`${started.start}:${startKey}`, { start: event, ended: undefined });
      const ended = BY_END.get(event.type);
      const endKey = ended === undefined ? undefined : text(event, ended.key);
      if (ended === undefined || endKey === undefined) continue;
      if (event.type === 'tool.call_failed' && open.get(`${ended.start}:${endKey}`) === undefined) continue;
      close(`${ended.start}:${endKey}`, event);
    }
    for (const { start, ended } of open.values()) {
      if (ended !== undefined) continue;
      if (record.mode === 'live' && start.seq > recoveredAt) continue;
      const why = record.mode === 'live' ? '重启恢复（第 ' + String(recoveredAt) + ' 条）时没有补上结束' : '没有结束事件';
      violations.push({ seq: start.seq, message: `${start.type}（${text(start, BY_START.get(start.type)?.key ?? '') ?? ''}）${why}`, basis: [] });
    }
    return { checked: open.size, violations };
  },
};
