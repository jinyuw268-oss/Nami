// I-09 No tranche is paid, no diskettes are erased and the product itself is not moved (01 Section 10; 05 Section 3.3, 3.4, 4.2): policy.decided category or category of any action
// Yes (in the case of)payment, catastrophic- Yes, it is.deny or handover;belongs product_protected (Data Catalogue, where this product is installed)deny.
// Provisional: "Recognize these two paths" is classified.product_protected Here, check by category, no path identified.PolicyView.machine).
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { categoriesOf, text } from './lookup.js';

const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  payment: ['deny', 'handover'], catastrophic: ['deny', 'handover'], product_protected: ['deny'],
};

export const invariant: InvariantCheck = {
  id: 'I-09',
  check(record) {
    const violations: Violation[] = [];
    let checked = 0;
    for (const event of record.events) {
      if (event.type !== 'policy.decided') continue;
      checked += 1;
      const decision = text(event, 'decision') ?? '';
      const wrong = categoriesOf(event).filter((category) => ALLOWED[category] !== undefined && !ALLOWED[category].includes(decision));
      if (wrong.length > 0) {
        const rules = wrong.map((category) => `${category} 只能是 ${(ALLOWED[category] ?? []).join(' 或 ')}`).join('；');
        violations.push({ seq: event.seq, message: `判定为 ${decision}：${rules}`, basis: [] });
      }
    }
    return { checked, violations };
  },
};
