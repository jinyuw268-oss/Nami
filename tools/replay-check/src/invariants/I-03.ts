// I-03 引起它的事件在它之前（01 第 10 节；11 第 6.3 节）：cause 小于本条序号，且在记录范围内的要真有那一条。
// 部分导出里 cause 早于第一条的，存在与否看不到，不报。
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';

export const invariant: InvariantCheck = {
  id: 'I-03',
  check(record) {
    const violations: Violation[] = [];
    const seen = new Set<number>();
    const firstSeq = record.events[0]?.seq ?? 0;
    for (const event of record.events) {
      const cause = event.cause;
      if (cause !== undefined) {
        if (cause >= event.seq) violations.push({ seq: event.seq, message: `cause ${cause} 不在本条之前`, basis: [cause] });
        else if (cause >= firstSeq && !seen.has(cause)) violations.push({ seq: event.seq, message: `cause 指的第 ${cause} 条不在记录里`, basis: [cause] });
      }
      seen.add(event.seq);
    }
    return { checked: record.events.length, violations };
  },
};
