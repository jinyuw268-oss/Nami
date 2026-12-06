// When will the proxy port be withdrawn (06 Section 4.3): Recover all ports under its name at the end of the root job; this Agent The last assignment in this mission is over, take back its own port.
// The assembly area presses note () The result is to move to the port pool. The root mission is just to stop.task.stopped No: The mission may continue.
import type { AgentId, AssignmentId, TaskId } from '@product/protocol';

export interface PortEvent {
  readonly type: string;
  readonly scope: { readonly rootTaskId?: TaskId; readonly taskId?: TaskId; readonly agentId?: AgentId; readonly assignmentId?: AssignmentId };
}

export interface PortRelease {
  readonly releaseTask?: TaskId;
  readonly releaseAgent?: { readonly agentId: AgentId; readonly rootTaskId: TaskId };
}

const ROOT_END = new Set(['task.completed', 'task.failed', 'task.cancelled']);
const OPEN = new Set(['assignment.created', 'assignment.started', 'assignment.resumed']);
const CLOSE = new Set(['assignment.completed', 'assignment.failed', 'assignment.cancelled', 'assignment.interrupted']);
const keyOf = (agentId: AgentId, rootTaskId: TaskId): string => `${agentId}\0${rootTaskId}`;

export class ProxyPortWatch {
  readonly #open = new Map<string, Set<string>>();

  note(event: PortEvent): PortRelease {
    const { type, scope } = event;
    if (ROOT_END.has(type) && scope.rootTaskId !== undefined && scope.taskId === scope.rootTaskId) {
      for (const key of [...this.#open.keys()]) {
        if (key.endsWith(`\0${scope.rootTaskId}`)) this.#open.delete(key);
      }
      return { releaseTask: scope.rootTaskId };
    }
    const { agentId, rootTaskId, assignmentId } = scope;
    if (agentId === undefined || rootTaskId === undefined || assignmentId === undefined) return {};
    const key = keyOf(agentId, rootTaskId);
    if (OPEN.has(type)) {
      const held = this.#open.get(key) ?? new Set<string>();
      held.add(assignmentId);
      this.#open.set(key, held);
      return {};
    }
    if (!CLOSE.has(type)) return {};
    const held = this.#open.get(key);
    if (held === undefined || !held.delete(assignmentId)) return {};
    if (held.size > 0) return {};
    this.#open.delete(key);
    return { releaseAgent: { agentId, rootTaskId } };
  }
}
