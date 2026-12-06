// I-21 时间不倒退（01 第 2.1、10 节）：按序号往后 ts 不减。时钟回拨期间 ts 停在原值，相等不算违规。
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';

export const invariant: InvariantCheck = {
  id: 'I-21',
  check(record) {
    const violations: Violation[] = [];
    let prev: { seq: number; ts: number } | undefined;
    for (const event of record.events) {
      if (prev !== undefined && event.ts < prev.ts) violations.push({ seq: event.seq, message: `ts ${event.ts} 早于第 ${prev.seq} 条的 ${prev.ts}`, basis: [prev.seq] });
      if (prev === undefined || event.ts >= prev.ts) prev = { seq: event.seq, ts: event.ts };
    }
    return { checked: record.events.length, violations };
  },
};
