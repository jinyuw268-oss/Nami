// I-14 停止后不再动（01 第 10 节；04b 第 10.3 节；11 第 6.2 节）：intervention.stop_requested 或 assignment.cancelled 之后，
// 这个委派下没有新的 model.call_started、tool.call_started。
// 委派从哪一条起算停：它自己的 assignment.cancelled；或更早一条 intervention.stop_requested 的目标盖住了它。
// 暂定（照 04b 第 10 节的表）：停一个任务盖住这个任务未结束的干活委派；停一个 Agent 盖住它未结束的委派（目标带根任务时只算这个根任务里的）；
// 停整个任务盖住这个根任务未结束的委派。未结束按写入前的推算。
// 调用属于哪个委派：事件 scope 的 assignmentId；工具调用没带时取推算里这个调用的委派（提出时它占着的席位）。
// 部分导出：停止在范围之前的看不到，不报。
import { createWorldProjection, type Projected, type WorldState } from '@product/projection';
import { isPlainObject, type Seq } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { field, replay, text } from './lookup.js';

const ENDED: ReadonlySet<string> = new Set(['completed', 'failed', 'cancelled']);

/** stop_requested 的目标盖住的、写入前还没结束的委派。 */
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
