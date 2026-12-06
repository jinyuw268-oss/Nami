// 场景 1-notes（12 第 4.5 节 1-1、1-2）：默认 Agent 接脚本 1-notes，用户单独交代“新建 notes.txt”，
// 做事循环真的调 fs_write 写进工作文件夹，再 deliver；跑到根任务完成或失败为止。
import type { AgentId, EventEnvelope, TaskId } from '@product/protocol';
import { SeededIds } from '@product/testkit';
import { isEvent, USER, type Scenario } from './harness.js';

export const NOTES_REQUEST = '在工作文件夹里新建 notes.txt，写入三行今天的待办';
const ENDED = new Set(['task.completed', 'task.failed', 'task.cancelled']);

export interface SoloRun { taskId: TaskId; events: EventEnvelope[] }

const taskOf = (e: EventEnvelope): unknown => (typeof e.data === 'object' && e.data !== null ? Reflect.get(e.data, 'taskId') : undefined);

/** 交代一个单独任务给默认 Agent，不等它做完。 */
export async function startSolo(s: Scenario, request: string): Promise<TaskId> {
  const agentId = defaultAgent(await s.events());
  if (agentId === null) throw new Error('没有默认 Agent');
  const taskId = new SeededIds({ seed: s.script.ids.seed, clock: s.clock }).next('tsk');
  await s.orchestrator().createRootTask({ taskId, request, workspace: s.dirs.workspace, mode: { kind: 'solo', agentId } }, USER);
  return taskId;
}

export const taskEnded = (taskId: TaskId) => (all: readonly EventEnvelope[]): boolean => all.some((e) => ENDED.has(e.type) && taskOf(e) === taskId);

/** 交代一个单独任务给默认 Agent，推到它结束。 */
export async function soloTask(s: Scenario, request: string): Promise<SoloRun> {
  const taskId = await startSolo(s, request);
  return { taskId, events: await s.until(taskEnded(taskId)) };
}

function defaultAgent(events: readonly EventEnvelope[]): AgentId | null {
  for (const e of events) {
    if (isEvent(e, 'agent.created') && e.data.origin === 'default') return e.data.agentId;
  }
  return null;
}

export async function notes(s: Scenario): Promise<SoloRun> {
  await s.useScriptedModel('solo');
  return soloTask(s, NOTES_REQUEST);
}
