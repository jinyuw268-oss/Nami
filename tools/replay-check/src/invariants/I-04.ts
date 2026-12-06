// I-04 Each change in status is justified (01 Section 7.4.10): the record is extrapolated by extrapolation rule, and both states are either newly present or have changed values Tracked fields,
// It's a matter of necessity. It's only a matter of time.Tracked The value, not the value, not the basis, not the basis: the comparative value.projection Export basisViolations (with checkBasis I'm not going to be able to do that.
import { basisViolations, createWorldProjection, type Projection } from '@product/projection';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { replay } from './lookup.js';

export function basisInvariant<S>(make: () => Projection<S>): InvariantCheck {
  return {
    id: 'I-04',
    check(record) {
      const violations: Violation[] = [];
      const { applied, failed } = replay(make(), record, (event, before, after) => {
        const found = basisViolations(before, after, event.seq);
        if (found.length > 0) violations.push({ seq: event.seq, message: `${event.type} 改了 ${found.join('、')} 的值，依据里没有这条`, basis: [event.seq] });
      });
      if (failed !== undefined) violations.push({ ...failed, basis: [] });
      return { checked: applied, violations };
    },
  };
}

export const invariant: InvariantCheck = basisInvariant(() => createWorldProjection());
