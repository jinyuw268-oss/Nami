// I-09 任何档位都不代付款、不抹盘、不动本产品自己（01 第 10 节；05 第 3.3、3.4、4.2 节）：policy.decided 的类别或任一动作的类别
// 属于 （payment、catastrophic）的，判定只能是 deny 或 handover；属于 product_protected（数据目录、本产品安装位置）的只能是 deny。
// 暂定：“认得出的这两处路径”由归类落成 product_protected，这里按类别查，不另认路径（离线拿不到 PolicyView.machine）。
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
