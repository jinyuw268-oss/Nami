// I-03 The events that gave rise to it preceded it (01 § 10; 11 § 6.3): cause Less than the serial number of this article, and within the limits of the record, there is one.
// Partially Exported cause Pre-Article 1, non-existent, non-reporting.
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
