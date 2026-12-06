// I-01 Only add (01 §10;11 §6.3) the serial number by article and the Hash chain (01 § 6.3) and the three triggers for the data catalogue are in.
// Export to List runs Paragraph by paragraph (01 Section 9.3): the numbering in the paragraph continues from the paragraph prevHash Then the nuclear chain, the last one.hash Equal lastHash
// (The tail is cut off only here); the paragraphs are multiplied by serial number, without overlap.... Only one paragraph should be exported without the root task; the filter, the paragraph is unnullable between the paragraph and the paragraph.
// Not starting with Article 1, prevHash It is a question of empty paragraph listings, and starting with article II of the paragraph, the paragraph itself is not consistent with events when it is inherently obfuscated or overlapping, and only a list is submitted.
import type { EventEnvelope } from '@product/protocol';
import { eventHash } from '@product/journal';
import type { InvariantCheck } from '../../invariant.js';
import type { RecordRun } from '../../record.js';
import type { Violation } from '../../verify-report.js';

function manifestViolations(runs: readonly { seqRange: number[]; prevHash: string }[], filtered: boolean): Violation[] {
  const violations: Violation[] = [];
  let previousEnd = 0;
  for (const [k, run] of runs.entries()) {
    const [from = 0, to = 0] = run.seqRange;
    if (from > to || from <= previousEnd) violations.push({ seq: from, message: `清单 runs 第 ${k + 1} 段 ${from}..${to} 与前一段乱序或重叠`, basis: [] });
    previousEnd = Math.max(previousEnd, to);
  }
  if (violations.length > 0) return violations;
  for (const run of runs) {
    const from = run.seqRange[0] ?? 0;
    if ((from === 1) !== (run.prevHash === '')) {
      violations.push({ seq: from, message: from === 1 ? '从第 1 条开始的一段 prevHash 应为空串' : `从第 ${from} 条开始的一段缺 prevHash，第一条的 hash 核不了`, basis: [] });
    }
  }
  const second = runs[1];
  if (!filtered && second !== undefined) {
    violations.push({ seq: second.seqRange[0] ?? 0, message: '不按根任务筛选的导出应只有一段：段与段之间缺了记录', basis: [] });
  }
  return violations;
}

function runViolations(run: RecordRun, events: readonly EventEnvelope[]): Violation[] {
  const violations: Violation[] = [];
  const [from, to] = run.seqRange;
  let tail = run.start;
  let last: EventEnvelope | undefined;
  for (const event of events) {
    if (tail !== undefined) {
      if (event.seq !== tail.seq + 1) {
        violations.push({ seq: event.seq, message: `序号不连续：前一条是 ${tail.seq}`, basis: [tail.seq] });
      } else {
        const expected = eventHash(tail.hash, event);
        if (!expected.ok || expected.value !== event.hash) violations.push({ seq: event.seq, message: '哈希链断开：hash 与前一条和本条内容对不上', basis: [tail.seq] });
      }
    } else if (event.seq !== from) {
      violations.push({ seq: event.seq, message: `这一段应从第 ${from} 条开始`, basis: [] });
    }
    tail = { seq: event.seq, hash: event.hash };
    last = event;
  }
  if (last?.seq !== to) {
    violations.push({ seq: last?.seq ?? from, message: `清单的这一段 ${from}..${to} 与 events.jsonl 里的 ${events[0]?.seq ?? '无'}..${last?.seq ?? '无'} 不符`, basis: [] });
  } else if (run.lastHash !== undefined && run.lastHash !== last.hash) {
    violations.push({ seq: last.seq, message: '清单这一段的 lastHash 与最后一条的 hash 不符', basis: [] });
  }
  return violations;
}

export const invariant: InvariantCheck = {
  id: 'I-01',
  check(record) {
    const violations: Violation[] = [];
    for (const missing of record.missingTriggers ?? []) {
      violations.push({ seq: 0, message: `${missing.segment} 缺触发器：${missing.triggers.join('、')}`, basis: [] });
    }
    const manifest = record.manifest;
    if (manifest !== undefined) {
      const problems = manifestViolations(manifest.runs, manifest.rootTaskIds.length > 0);
      violations.push(...problems);
      if (problems.some((problem) => problem.message.includes('乱序或重叠'))) return { checked: record.events.length, violations };
    }
    let i = 0;
    for (const run of record.runs) {
      const inRun: EventEnvelope[] = [];
      for (; i < record.events.length; i += 1) {
        const event = record.events[i];
        if (event === undefined || event.seq > run.seqRange[1]) break;
        if (event.seq < run.seqRange[0]) violations.push({ seq: event.seq, message: '不在清单的任何一段里', basis: [] });
        else inRun.push(event);
      }
      violations.push(...runViolations(run, inRun));
    }
    const leftover = record.events[i];
    if (leftover !== undefined) violations.push({ seq: leftover.seq, message: `第 ${leftover.seq} 条及以后不在清单的任何一段里`, basis: [] });
    return { checked: record.events.length, violations };
  },
};
