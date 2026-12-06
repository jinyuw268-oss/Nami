// I-01 只追加（01 第 10 节；11 第 6.3 节）：逐条核序号连续与哈希链（01 第 6.3 节），数据目录核三个触发器在。
// 导出按清单的 runs 逐段核（01 第 9.3 节）：段内序号连续，从该段的 prevHash 接着核链，最后一条的 hash 等于 lastHash
// （尾部被截掉只有这里看得出）；各段按序号递增、不重叠。不按根任务筛选的导出只该有一段；筛选的，段与段之间不核。
// 不从第 1 条开始、prevHash 却是空串的段报清单问题，再从该段第二条起核。段本身乱序或重叠时事件对不上段，只报清单。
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
