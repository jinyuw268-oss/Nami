// I-04 每次状态变化都有依据（01 第 7.4、10 节）：用推算规则把记录逐条推一遍，前后两份状态里新出现或值变了的 Tracked 字段，
// 依据里必须有这条事件。只比 Tracked 的值、不往值里找，值没变只换依据不算：比较用 projection 导出的 basisViolations（与 checkBasis 同一份）。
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
