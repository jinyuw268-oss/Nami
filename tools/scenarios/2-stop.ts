// Scene 2-stop (12 Section 5.5 2-14; 04b Section 10.3;11 Section 7.2: Approval is pending, tools are running, complete Checking the midpoint stops,
// No new models/tools were subsequently called (I-14)...reused at the first two points fixtures/scripts/1-restart It's...approval / gate;
// complete Checking in MemoryJournal.hold (2-stop-complete.ts) without changing the production interface for the execution of records.
import { setTimeout as realSleep } from 'node:timers/promises';
import type { AssignmentId, EventEnvelope, TaskId } from '@product/protocol';
import { startSolo, taskEnded } from './1-notes.js';
import { RESTART_REQUEST } from './1-restart.js';
import { isEvent, Scenario, USER } from './harness.js';

export const STOP_SCRIPT = '1-restart';
export const STOP_REQUEST = RESTART_REQUEST;
export type StopPoint = 'approval' | 'tool' | 'complete';

type ScenarioPoint = Exclude<StopPoint, 'complete'>;

const POINT_MODEL: Readonly<Record<ScenarioPoint, string>> = {
  approval: 'approval',
  tool: 'gate',
};

/** Pushing a fake clock and waiting.p Set; fail if you don't move, avoid hanging up.*/
export async function settles(s: Scenario, p: Promise<unknown>, what: string): Promise<void> {
  let done = false;
  let failure: unknown;
  // Not applicable: p It's only a time-out. It's a time-out.done, failure Bring it out.
  void p.then(() => { done = true; }, (error: unknown) => { done = true; failure = error; });
  await s.until(() => done, { virtualMs: 120_000, realMs: 20_000 }).catch((error: unknown) => {
    throw new Error(`${what}在有限步内没有结束：${error instanceof Error ? error.message : String(error)}`);
  });
  if (failure !== undefined) throw failure;
}

export async function closes(s: Scenario): Promise<void> {
  const stop = s.stop();
  const timer = realSleep(10_000).then(() => 'timeout' as const);
  if (await Promise.race([stop.then(() => 'ok' as const), timer]) === 'timeout') {
    throw new Error('停完以后本机服务关不掉');
  }
}

function atPoint(point: StopPoint): (all: readonly EventEnvelope[]) => boolean {
  if (point === 'approval') return (all) => all.some((e) => e.type === 'approval.requested');
  return (all) => all.some((e) => e.type === 'tool.call_started');
}

export async function reachStopPoint(s: Scenario, point: ScenarioPoint): Promise<TaskId> {
  await s.useScriptedModel(POINT_MODEL[point]);
  const taskId = await startSolo(s, STOP_REQUEST);
  const reached = await s.until((all) => atPoint(point)(all) || taskEnded(taskId)(all));
  if (!atPoint(point)(reached)) {
    throw new Error(`没到要停的时点 ${point}：${reached.slice(-6).map((e) => e.type).join(', ')}`);
  }
  return taskId;
}

export async function stopRootNow(
  s: Scenario,
  taskId: TaskId,
): Promise<{ stoppedAt: number; events: EventEnvelope[] }> {
  const stoppedAt = s.journal().head();
  await settles(s, s.orchestrator().stop({ kind: 'root', rootTaskId: taskId }, USER), '停止');
  await s.until(taskEnded(taskId));
  await s.fastForward(10 * 60_000);
  return { stoppedAt, events: await s.events() };
}

/**
 * 2-14 journal: After stopping stop_requested / cancelled; cancelled Nothing new after that.model/tool started;
 * All calls initiated are closed; approval pending aborted + tool.call_rejected.
 */
export function judgeStop(
  events: readonly EventEnvelope[],
  opts: { readonly taskId: TaskId; readonly stoppedAt: number; readonly point: StopPoint; readonly assignmentId?: AssignmentId },
): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const { taskId, stoppedAt, point } = opts;

  if (!events.some((e) => isEvent(e, 'intervention.stop_requested'))) {
    problems.push('没有 intervention.stop_requested');
  } else notes.push('有 intervention.stop_requested');

  const cancelled = events.find((e) => e.type === 'assignment.cancelled');
  if (cancelled === undefined) problems.push('没有 assignment.cancelled');
  else if (cancelled.seq <= stoppedAt) problems.push('assignment.cancelled 不在停止之后');
  else notes.push('有 assignment.cancelled');

  if (!events.some((e) => isEvent(e, 'task.cancelled') && e.data.taskId === taskId)) {
    problems.push('根任务没有 task.cancelled');
  } else notes.push('根任务 task.cancelled');

  const cancelledAt = cancelled?.seq ?? 0;
  const later = events.filter((e) => e.seq > cancelledAt && (e.type === 'model.call_started' || e.type === 'tool.call_started'));
  if (later.length > 0) {
    problems.push(`停了以后还有新调用：${later.map((e) => e.type).join(', ')}`);
  } else notes.push('停后无新 model/tool started（I-14）');

  const started = new Set(
    events
      .filter((e) => e.type === 'model.call_started' || e.type === 'tool.call_started')
      .map((e) => Reflect.get(Object(e.data), 'callId') ?? Reflect.get(Object(e.data), 'toolCallId')),
  );
  const ended = new Set(
    events
      .filter((e) => /^(model|tool)\.call_(finished|failed|rejected)$/.test(e.type))
      .map((e) => Reflect.get(Object(e.data), 'callId') ?? Reflect.get(Object(e.data), 'toolCallId')),
  );
  const open = [...started].filter((id) => !ended.has(id));
  if (open.length > 0) problems.push(`有开始了却没结束的调用：${open.join(', ')}`);
  else notes.push('每个开始了的调用都写了结束事件');

  if (point === 'approval') {
    const resolved = events.find((e) => isEvent(e, 'approval.resolved'));
    if (resolved === undefined || !isEvent(resolved, 'approval.resolved') || resolved.data.decision !== 'aborted') {
      problems.push('等批准停下时没有 approval.resolved aborted');
    } else notes.push('审批 aborted');
    if (!events.some((e) => isEvent(e, 'tool.call_rejected'))) problems.push('等批准停下时没有 tool.call_rejected');
    else notes.push('有 tool.call_rejected');
  }

  if (point === 'tool') {
    const running = events.find((e) => isEvent(e, 'tool.call_started'));
    if (running === undefined || !isEvent(running, 'tool.call_started')) {
      problems.push('工具运行中停下时没有 tool.call_started');
    } else {
      const done = events.some((e) => (
        (isEvent(e, 'tool.call_finished') || isEvent(e, 'tool.call_failed'))
        && e.data.toolCallId === running.data.toolCallId
      ));
      if (!done) problems.push('正在运行的工具调用没有结束事件');
      else notes.push('工具调用写了结束事件');
    }
  }

  if (point === 'complete') {
    const id = opts.assignmentId;
    if (id === undefined) problems.push('没有交出正在核对的委派');
    else {
      const done = events.filter((e) => isEvent(e, 'assignment.completed') && e.data.assignmentId === id);
      const stopped = events.filter((e) => isEvent(e, 'assignment.cancelled') && e.data.assignmentId === id && e.data.reason === 'stopped');
      if (done.length > 0 && stopped.length > 0) problems.push('同一委派既完成又取消');
      else if (done.length === 0 && stopped.length === 1) notes.push('不会既完成又取消：停止先提交，完成写入被守卫拒绝');
      else problems.push(`complete 核对中的结局不对：完成 ${done.length} 条，停止取消 ${stopped.length} 条`);
    }
  }

  return { notes, problems };
}

/** The tool points need a gate; the approval points don't need a gate.*/
export function pointNeedsGate(point: StopPoint): boolean {
  return point === 'tool';
}

