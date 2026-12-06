// I-14 Do not move after stopping (01 § 10; 04b Section 10.3;11 Section 6.2: intervention.stop_requested or assignment.cancelled The blogger says:
// There's no new assignment.model.call_started, tool.call_started.
// From which date does the assignment stop: its own assignment.cancelled;or earlier intervention.stop_requested The target covers it.
// Provisional (suppleted)04b Table for section 10: discontinuation of one assignment to cover the uncompleted assignment of work; discontinuation of one Agent Covering its uncompleted assignment (the target is only included in this root mission);
// Stop the entire mission and cover the assignment that has not ended.
// Call for which assignment: event scope It's...assignmentId; the call assignment is taken from the extrapolation when the tool is called without the tape (the seat it occupied at the time of the presentation).
// Partially exported: stop seeing things before range, not reporting.
import { createWorldProjection, type Projected, type WorldState } from '@product/projection';
import { isPlainObject, type Seq } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { field, replay, text } from './lookup.js';

const ENDED: ReadonlySet<string> = new Set(['completed', 'failed', 'cancelled']);

/** stop_requested The target is covered, and it's on the assignment.*/
function covered(target: unknown, world: Projected<WorldState>): string[] {
  if (!isPlainObject(target)) return [];
  const { kind, taskId, agentId, rootTaskId } = target;
  return Object.keys(world.assignments).sort().filter((id) => {
    const asg = world.assignments[id];
    if (asg === undefined || ENDED.has(asg.status.value)) return false;
    if (kind === 'task') return asg.taskId === taskId && asg.purpose === 'work';
    if (kind === 'agent') return asg.assigneeAgentId === agentId && (rootTaskId === undefined || asg.rootTaskId === rootTaskId);
    return kind === 'root' && asg.rootTaskId === rootTaskId;
  });
}

export const invariant: InvariantCheck = {
  id: 'I-14',
  check(record) {
    const stoppedAt = new Map<string, Seq>();
    const violations: Violation[] = [];
    let checked = 0;
    const stop = (id: string, seq: Seq): void => {
      if (!stoppedAt.has(id)) stoppedAt.set(id, seq);
    };
    const { failed } = replay(createWorldProjection(), record, (event, before) => {
      if (event.type === 'assignment.cancelled') {
        const id = text(event, 'assignmentId');
        if (id !== undefined) stop(id, event.seq);
      } else if (event.type === 'intervention.stop_requested') {
        for (const id of covered(field(event, 'target'), before)) stop(id, event.seq);
      } else if (event.type === 'model.call_started' || event.type === 'tool.call_started') {
        checked += 1;
        const toolCallId = text(event, 'toolCallId');
        const id = event.scope.assignmentId ?? (toolCallId === undefined ? undefined : before.toolCalls[toolCallId]?.assignmentId);
        const at = id === undefined ? undefined : stoppedAt.get(id);
        if (at !== undefined) violations.push({ seq: event.seq, message: `委派 ${id ?? ''} 在第 ${at} 条已经停下，之后又有 ${event.type}`, basis: [at] });
      }
    });
    if (failed !== undefined) violations.push({ ...failed, basis: [] });
    return { checked, violations };
  },
};
