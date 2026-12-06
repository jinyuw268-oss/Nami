// I-25 证据可重算（01 第 10 节；04b 第 6.3 节；11 第 6.2 节）：assignment.reported.evidence 等于 projection 的 buildEvidence
// 对这个委派范围内事件（scope.assignmentId 是它的）的重算。
// 暂定（01、04b 没写重算截到哪一条）：截到证据窗口的末条（window.toSeq）。协作编排在写回传那一批之前算证据，同一批里的 artifact.recorded、
// assignment.completed 不在其内；停止时进行中的调用也可能在算完之后、那一批之前落盘。所以末条之后、回传之前的事件不核。
// 部分导出：窗口起点在范围之前的回传看不全，不查。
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

/** 重算与记录不一样的顶层栏目，按名字排好。 */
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
        // 预期失败：坏记录让 buildEvidence 读到缺的字段（数据合不合格是 I-02 的事）。报成这条回传的违规，接着查别的。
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
