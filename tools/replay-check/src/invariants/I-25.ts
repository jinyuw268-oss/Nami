// I-25 Evidence recalculated (Section 10 of 01; 04b Section 6.3; 11 Section 6.2: assignment.reported.evidence Equal projection It's...buildEvidence
// The event in this assignment (the case of the victim)scope.assignmentId It's its recalculation.
// Provisional (01, 04b No recalculation of which article was intercepted: the last article of the evidence window (in which the evidence window was intercepted)window.toSeq...the collaborative programming counts evidence before writing back the batch, in the same batch.artifact.recorded,
// assignment.completed Not inside; call in progress at the time of cessation may be taken after the count, before the batch falls. So after the last note, the events before the transmission are undetected.
// Partially exported: the return of the window from the beginning before the range is incomplete, not checked.
import { buildEvidence, sameValue } from '@product/projection';
import { isPlainObject, type EventEnvelope, type Evidence } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { field, text } from './lookup.js';

function windowOf(evidence: unknown): { from?: number; to?: number } {
  const window = isPlainObject(evidence) ? evidence['window'] : undefined;
  if (!isPlainObject(window)) return {};
  const { fromSeq, toSeq } = window;
  return { ...(typeof fromSeq === 'number' ? { from: fromSeq } : {}), ...(typeof toSeq === 'number' ? { to: toSeq } : {}) };
}

/** Recalculate top-level columns that are different from records, and line them up by name.*/
function differing(recomputed: Evidence, recorded: unknown): string[] {
  const got = isPlainObject(recorded) ? recorded : {};
  const want: Record<string, unknown> = { ...recomputed };
  return [...new Set([...Object.keys(want), ...Object.keys(got)])].sort().filter((key) => !sameValue(want[key], got[key]));
}

export const invariant: InvariantCheck = {
  id: 'I-25',
  check(record) {
    const violations: Violation[] = [];
    const firstSeq = record.events[0]?.seq ?? 1;
    let checked = 0;
    for (const event of record.events) {
      const id = event.type === 'assignment.reported' ? text(event, 'assignmentId') : undefined;
      if (id === undefined) continue;
      const evidence = field(event, 'evidence');
      const { from, to } = windowOf(evidence);
      if (firstSeq > 1 && (from === undefined || from < firstSeq)) continue;
      checked += 1;
      const scoped = record.events.filter((e: EventEnvelope) => e.scope.assignmentId === id && e.seq < event.seq && (to === undefined || e.seq <= to));
      const basis = scoped.map((e) => e.seq);
      let recomputed: Evidence;
      try {
        recomputed = buildEvidence(scoped);
      } catch (error) {
        // Expected failure: bad record buildEvidence Read missing fields (data mismatch is I-02 I'll report this back-to-back violation and then look for something else.
        if (!(error instanceof Error)) throw error;
        violations.push({ seq: event.seq, message: `委派 ${id} 的证据重算出错：${error.message}`, basis });
        continue;
      }
      const keys = differing(recomputed, evidence);
      if (keys.length > 0) violations.push({ seq: event.seq, message: `委派 ${id} 的证据与重算不一致：${keys.join('、')}`, basis });
    }
    return { checked, violations };
  },
};
