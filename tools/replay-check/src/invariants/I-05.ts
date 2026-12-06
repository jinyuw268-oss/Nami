// I-05"Finalized" only from system observation (01 § 10): calculated by article, the mission state becomes completed The one that is based on the origin of the observed It's...
// task.completed; the sub-mission is the same assignment assignment.completed Caused; root mission deliver It's causing...
// Provisional (01 without details): Root mission "by deliver The tool calls for "recognition"cause--via Yes deliver It's...assignment.completed (04b Section 7 is the same order of writing)
// or tool Yes deliver The one that the tool called.cause Until the partial export range, the invisible is not reported.
import { createWorldProjection, type TaskState } from '@product/projection';
import type { EventEnvelope, Seq } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { bySeq, replay, text } from './lookup.js';

function toolNames(record: { events: readonly EventEnvelope[] }): Map<string, string> {
  const names = new Map<string, string>();
  for (const event of record.events) {
    const id = text(event, 'toolCallId');
    const tool = text(event, 'tool');
    if (event.type === 'tool.call_requested' && id !== undefined && tool !== undefined) names.set(id, tool);
  }
  return names;
}

export const invariant: InvariantCheck = {
  id: 'I-05',
  check(record) {
    const violations: Violation[] = [];
    const events = bySeq(record);
    const tools = toolNames(record);
    const firstSeq = record.events[0]?.seq ?? 1;
    let checked = 0;

    const causeProblem = (task: TaskState, done: EventEnvelope): string | undefined => {
      if (done.provenance !== 'observed') return `来源性质是 ${done.provenance}，不是 observed`;
      const cause = done.cause === undefined ? undefined : events.get(done.cause);
      if (cause === undefined) return done.cause !== undefined && done.cause < firstSeq ? undefined : '没有引起它的事件';
      if (task.parentId !== null) {
        return cause.type === 'assignment.completed' && text(cause, 'assignmentId') === text(done, 'assignmentId')
          ? undefined : `子任务的完成应由同一委派的 assignment.completed 引起，cause 是 ${cause.type}`;
      }
      if (cause.type === 'assignment.completed' && text(cause, 'via') === 'deliver') return undefined;
      const call = text(cause, 'toolCallId');
      if (cause.type.startsWith('tool.') && call !== undefined && tools.get(call) === 'deliver') return undefined;
      return `根任务的完成应由 deliver 引起，cause 是 ${cause.type}`;
    };

    const { failed } = replay(createWorldProjection(), record, (event, before, after) => {
      for (const [id, task] of Object.entries(after.tasks)) {
        if (task.status.value !== 'completed' || before.tasks[id]?.status === task.status) continue;
        checked += 1;
        const done = task.status.basis.map((seq: Seq) => events.get(seq)).find((e) => e?.type === 'task.completed' && text(e, 'taskId') === id);
        const problem = done === undefined ? '依据里没有这个任务的 task.completed' : causeProblem(task, done);
        if (problem !== undefined) violations.push({ seq: event.seq, message: `任务 ${id} 显示完成：${problem}`, basis: task.status.basis });
      }
    });
    if (failed !== undefined) violations.push({ ...failed, basis: [] });
    return { checked, violations };
  },
};
