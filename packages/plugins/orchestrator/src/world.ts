// Collaborative programming calculations (01 Section 7.2)WorldState, B It's...projection: From pre-written check and execution records guard It's all in its judgement.
import type { AgentState, AssignmentState, Projected, TaskState, UsedWorkspace, WorldState } from '@product/projection';
import { isPlainObject, type AssignmentId, type TaskId } from '@product/protocol';
import { OrchestratorFailure } from './errors.js';

export type World = Projected<WorldState>;

/** ctx.slot ('journal)view () Yes unknown: I recognize these fields as WorldState (when assembled)journal It's the same rule of deduction.*/
export function isWorld(value: unknown): value is World {
  return isPlainObject(value) && isPlainObject(value['tasks']) && isPlainObject(value['assignments']) && isPlainObject(value['agents'])
    && isPlainObject(value['usedWorkspaces']);
}

export type Check = (world: World) => OrchestratorFailure | undefined;

/** Pre-check at writing: abandon the whole batch if you do not satisfy, cause it to be written JournalAppendError.message (01 Section 6.5.)*/
export function guardOf(check: Check): (state: unknown) => true | { reject: string } {
  return (state) => {
    if (!isWorld(state)) return { reject: '执行记录的推算不是 WorldState' };
    const problem = check(state);
    return problem === undefined ? true : { reject: problem.message };
  };
}

const LIVE: ReadonlySet<string> = new Set(['queued', 'running', 'waiting', 'interrupted']);
const ROOT_ENDED: ReadonlySet<string> = new Set(['completed', 'cancelled']);

export const isOpen = (asg: AssignmentState): boolean => LIVE.has(asg.status.value);
export const rootEnded = (task: TaskState): boolean => ROOT_ENDED.has(task.status.value);

export function rootOf(world: World, taskId: string): TaskState | undefined {
  const task = world.tasks[taskId];
  return task?.root === undefined ? undefined : task;
}

export function needRoot(world: World, taskId: TaskId): TaskState {
  const task = rootOf(world, taskId);
  if (task === undefined) throw new OrchestratorFailure('not_found', `没有根任务 ${taskId}`);
  return task;
}

/** The assignment of this mission, in order of assignment marks.*/
export function assignmentsOf(world: World, rootTaskId: TaskId): AssignmentState[] {
  return Object.keys(world.assignments).sort().flatMap((id) => {
    const asg = world.assignments[id];
    return asg !== undefined && asg.rootTaskId === rootTaskId ? [asg] : [];
  });
}

export function assignmentOf(world: World, id: AssignmentId): AssignmentState | undefined {
  return world.assignments[id];
}

export function agentOf(world: World, agentId: string): AgentState | undefined {
  return world.agents[agentId];
}

/** (a) The number of assignments (all mandates) that are occupied by seats and are included in the parallel ceiling; 04b Section 5.2 3 - Proposed programmes and integration not included)*/
export function seatsTaken(world: World): number {
  return Object.keys(world.agents).filter((id) => {
    const seat = world.agents[id]?.seat.value;
    if (seat === undefined || seat === null) return false;
    const asg = world.assignments[seat];
    return asg !== undefined && countsTowardParallel(world, asg);
  }).length;
}

/** Proposed programme, plan_first The combined assignments are not included in the parallel ceiling (in the case of the United States of America).04b Section 5.2; solo The assignment of work on the root mission is still included.*/
export function countsTowardParallel(world: World, asg: AssignmentState): boolean {
  if (asg.purpose === 'plan') return false;
  if (asg.purpose !== 'work') return false;
  if (asg.taskId !== asg.rootTaskId) return true;
  return world.tasks[asg.rootTaskId]?.root?.start !== 'plan_first';
}

/** 04b Section 14 listUsedWorkspaces: Press lastUsedAt New to old, same value by path Line.*/
export function usedWorkspaces(world: World): UsedWorkspace[] {
  return Object.keys(world.usedWorkspaces).sort().flatMap((path) => {
    const used = world.usedWorkspaces[path];
    return used === undefined ? [] : [used];
  }).sort((a, b) => b.lastUsedAt - a.lastUsedAt || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
