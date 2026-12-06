// I-26 交接字段一致（01 第 10 节；04b 第 6.7 节；11 第 6.2 节）：handoff.delivered.fromStillBusy 等于按写入前状态（推到前一条事件）重算的值，
// 重算用 projection 的 handoffFromStillBusy，与写入时的前提检查同一个函数。
// 部分导出：看不到范围之前建的委派，写入前的状态不全，不查。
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
