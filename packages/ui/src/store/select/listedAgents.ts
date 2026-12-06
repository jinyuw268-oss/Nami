// 当前根任务团队里的 Agent（07 第 5.1、10 节）。没有根任务时列出全部在职 Agent。按标识排（还没有工位号）。
import type { AgentId, TaskId, TextField } from '@product/protocol';
import type { WorldState } from '@product/projection';

export interface ListedAgent { readonly agentId: AgentId; readonly name: TextField }

function add(world: WorldState, ids: Set<AgentId>, agentId: AgentId | null | undefined): void {
  if (agentId === null || agentId === undefined) return;
  const agent = world.agents[agentId];
  if (agent !== undefined && !agent.archived) ids.add(agentId);
}

export function listedAgents(world: WorldState, rootId: TaskId | undefined): ListedAgent[] {
  const ids = new Set<AgentId>();
  if (rootId === undefined) {
    for (const agentId of (Object.keys(world.agents) as AgentId[]).sort()) add(world, ids, agentId);
  } else {
    const root = world.tasks[rootId];
    add(world, ids, root?.root?.leadAgentId);
    add(world, ids, root?.assigneeAgentId.value);
    for (const task of Object.values(world.tasks)) {
      if (task.rootTaskId !== rootId && task.taskId !== rootId) continue;
      add(world, ids, task.assigneeAgentId.value);
      add(world, ids, task.reassignedFrom?.value);
    }
    for (const assignment of Object.values(world.assignments)) {
      if (assignment.rootTaskId === rootId) add(world, ids, assignment.assigneeAgentId);
    }
  }
  return [...ids].sort().flatMap((agentId) => {
    const name = world.agents[agentId]?.spec.value.name;
    return name === undefined ? [] : [{ agentId, name }];
  });
}
