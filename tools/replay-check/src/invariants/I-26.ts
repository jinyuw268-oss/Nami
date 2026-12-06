// I-26 (i) Consistency of the transposition fields (01 § 10; 04b Section 6.7;11 Section 6.2: handoff.delivered.fromStillBusy The value is equal to the value recalculated by pre-writing status (to the previous event),
// Recosting projection It's...handoffFromStillBusy, check the same function as the prefix at writing.
// Partially exported: pre-scope-invisible assignments, pre-writing incomplete, unchecked.
import { createWorldProjection, handoffFromStillBusy } from '@product/projection';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { field, fromFirst, replay, text } from './lookup.js';

export const invariant: InvariantCheck = {
  id: 'I-26',
  check(record) {
    if (!fromFirst(record)) return { checked: 0, violations: [] };
    const violations: Violation[] = [];
    let checked = 0;
    const { failed } = replay(createWorldProjection(), record, (event, before) => {
      if (event.type !== 'handoff.delivered') return;
      const from = text(event, 'fromAgentId');
      const task = text(event, 'fromTaskId');
      const recorded = field(event, 'fromStillBusy');
      if (from === undefined || task === undefined) return;
      checked += 1;
      const expected = handoffFromStillBusy(before.assignments, from, task);
      if (recorded !== expected) {
        violations.push({ seq: event.seq, message: `交接 ${text(event, 'handoffId') ?? ''}：fromStillBusy 记的是 ${String(recorded)}，按写入前的委派重算是 ${String(expected)}`, basis: [] });
      }
    });
    if (failed !== undefined) violations.push({ ...failed, basis: [] });
    return { checked, violations };
  },
};
