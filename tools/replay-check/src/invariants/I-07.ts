// I-07 No repetition of work (Section 10 of 01; 04b Section 5.3: read only purpose Yes work It's...assignment.created...every mission reason Yes initial Up to one article of the Protocol;
// The rest of each.trigger Pointing to a different, same mission.intervention.reassigned, intervention.retry_requested or task.reopened
// (No more than 1 rule plus the number of incidents, no more than one; no more than one job is assigned to be performed at any one point in the same assignment.
// Provisional (01 undetailed): reason and trigger The type is right (reassigned The Zephyr is a new leader.retry Try again.reopened (a) Return of the twilight; interrupted The assignment is going to be renewed. It's not over.
// Partially exported: trigger Non-nuclear types prior to scope; assignments that began before scope are not visible and do not count as "uncompleted".
import type { Seq } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { bySeq, field, seqField, text } from './lookup.js';

const TRIGGER_OF: Readonly<Record<string, string>> = {
  reassigned: 'intervention.reassigned', retry: 'intervention.retry_requested', reopened: 'task.reopened',
};
const ENDED = new Set(['assignment.completed', 'assignment.failed', 'assignment.cancelled']);

export const invariant: InvariantCheck = {
  id: 'I-07',
  check(record) {
    const violations: Violation[] = [];
    const events = bySeq(record);
    const firstSeq = record.events[0]?.seq ?? 1;
    const initial = new Set<string>();
    const usedTriggers = new Map<Seq, Seq>();
    const openByTask = new Map<string, string>();
    const taskOfOpen = new Map<string, string>();
    let checked = 0;
    for (const event of record.events) {
      if (ENDED.has(event.type)) {
        const id = text(event, 'assignmentId');
        const task = id === undefined ? undefined : taskOfOpen.get(id);
        if (id !== undefined && task !== undefined) {
          taskOfOpen.delete(id);
          if (openByTask.get(task) === id) openByTask.delete(task);
        }
        continue;
      }
      if (event.type !== 'assignment.created' || field(event, 'purpose') !== 'work') continue;
      checked += 1;
      const task = text(event, 'taskId') ?? '';
      const id = text(event, 'assignmentId') ?? '';
      const reason = text(event, 'reason');
      const problems: string[] = [];
      if (reason === 'initial') {
        if (initial.has(task)) problems.push(`任务 ${task} 已有 initial 的干活委派`);
        initial.add(task);
      } else {
        const trigger = seqField(event, 'trigger');
        const target = trigger === undefined ? undefined : events.get(trigger);
        const expected = reason === undefined ? undefined : TRIGGER_OF[reason];
        if (trigger === undefined) problems.push(`reason 为 ${reason ?? '（无）'} 却没有 trigger`);
        else if (target === undefined) {
          if (trigger >= firstSeq) problems.push(`trigger 指的第 ${trigger} 条不在记录里`);
        } else if (target.type !== expected || text(target, 'taskId') !== task) {
          problems.push(`trigger 指的第 ${trigger} 条是 ${target.type}（任务 ${text(target, 'taskId') ?? '无'}），应是任务 ${task} 的 ${expected ?? '改派、重试或退回'}`);
        }
        const earlier = trigger === undefined ? undefined : usedTriggers.get(trigger);
        if (trigger !== undefined && earlier !== undefined) problems.push(`第 ${trigger} 条已由第 ${earlier} 条委派兑现过`);
        if (trigger !== undefined && earlier === undefined) usedTriggers.set(trigger, event.seq);
      }
      const open = openByTask.get(task);
      if (open !== undefined) problems.push(`任务 ${task} 的委派 ${open} 还没结束`);
      openByTask.set(task, id);
      taskOfOpen.set(id, task);
      if (problems.length > 0) violations.push({ seq: event.seq, message: `干活委派 ${id}：${problems.join('；')}`, basis: [] });
    }
    return { checked, violations };
  },
};
