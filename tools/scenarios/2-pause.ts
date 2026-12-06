// Scene 2-pause (12 Section 5.5 2-20; 04b Section 10;11 Section 7.2: in the context of the model call, the tool is running and the approval point is suspended;
// No new models/tools were called during the pause; the assignment was then completed (see para.I-07 I'm sorry, I'm sorry.fixtures/scripts/1-restart It's...stream / gate / approval.
// Checking at approval 04b Section 10: Authorization to be invalidated (Section 10)abortReason paused) No call started tool.call_rejected (by: paused).
// Show Activity user_decision (paused)T4 Slice later (Physical Slice later)P2-14).
import { setTimeout as realSleep } from 'node:timers/promises';
import type { EventEnvelope, TaskId } from '@product/protocol';
import type { Gates } from '@product/testkit';
import { startSolo, taskEnded } from './1-notes.js';
import { RESTART_REQUEST } from './1-restart.js';
import { isEvent, Scenario, USER } from './harness.js';

export const PAUSE_SCRIPT = '1-restart';
export const PAUSE_REQUEST = RESTART_REQUEST;
export type PausePoint = 'model' | 'tool' | 'approval';

const POINT_MODEL: Readonly<Record<PausePoint, string>> = {
  model: 'stream',
  tool: 'gate',
  approval: 'approval',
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

function atPoint(point: PausePoint): (all: readonly EventEnvelope[]) => boolean {
  if (point === 'model') return (all) => all.some((e) => e.type === 'model.output_started');
  if (point === 'approval') return (all) => all.some((e) => e.type === 'approval.requested');
  return (all) => all.some((e) => e.type === 'tool.call_started');
}

export async function reachPausePoint(s: Scenario, point: PausePoint): Promise<TaskId> {
  await s.useScriptedModel(POINT_MODEL[point]);
  const taskId = await startSolo(s, PAUSE_REQUEST);
  const reached = await s.until((all) => atPoint(point)(all) || taskEnded(taskId)(all));
  if (!atPoint(point)(reached)) {
    throw new Error(`没到要停的时点 ${point}：${reached.slice(-6).map((e) => e.type).join(', ')}`);
  }
  return taskId;
}

/** Tools time: Wait task.paused Set the wheel, release the gate. The pause is to wait until the running tools are finished.*/
export async function pauseRootNow(
  s: Scenario,
  taskId: TaskId,
  gates: Gates | undefined,
): Promise<{ pausedAt: number }> {
  const pausedAt = s.journal().head();
  const pausing = s.orchestrator().pause(taskId, USER);
  await s.until((all) => all.some((e) => isEvent(e, 'task.paused') && e.data.taskId === taskId));
  if (gates !== undefined) {
    for (const name of gates.waiting()) gates.release(name);
  }
  await settles(s, pausing, '暂停');
  await s.fastForward(60_000);
  return { pausedAt };
}

export async function resumeRootNow(s: Scenario, taskId: TaskId): Promise<EventEnvelope[]> {
  await settles(s, s.orchestrator().resume(taskId, USER), '继续');
  const events = await s.until(taskEnded(taskId));
  await s.fastForward(10 * 60_000);
  return events.length > 0 ? events : await s.events();
}

/**
 * 2-20 journal: task.paused (user Here.task.resumed Nothing new between us.model/tool started;
 * The model is here.cancelReason=pause; the tool in progress at the tool point is an end to the event;
 * Continue with the next step.resume_requested → resumed → assignment.resumed (after=paused); no change in the number of assignments; tasks done.
 */
export function judgePause(
  events: readonly EventEnvelope[],
  opts: { readonly taskId: TaskId; readonly pausedAt: number; readonly point: PausePoint },
): { notes: string[]; problems: string[] } {
  const notes: string[] = [];
  const problems: string[] = [];
  const { taskId, pausedAt, point } = opts;

  const paused = events.find((e) => isEvent(e, 'task.paused') && e.data.taskId === taskId && e.seq > pausedAt);
  if (paused === undefined || !isEvent(paused, 'task.paused')) {
    problems.push('没有 task.paused');
  } else if (paused.data.reason !== 'user') {
    problems.push(`task.paused.reason 是 ${paused.data.reason}，要 user`);
  } else notes.push('有 task.paused（user）');

  const resumed = events.find((e) => isEvent(e, 'task.resumed') && e.data.taskId === taskId);
  if (resumed === undefined) problems.push('没有 task.resumed');
  else notes.push('有 task.resumed');

  const resumeReq = events.find((e) => isEvent(e, 'intervention.resume_requested') && e.data.rootTaskId === taskId);
  if (resumeReq === undefined) problems.push('没有 intervention.resume_requested');
  else notes.push('有 intervention.resume_requested');

  const asgResumed = events.find((e) => isEvent(e, 'assignment.resumed'));
  if (asgResumed === undefined || !isEvent(asgResumed, 'assignment.resumed')) {
    problems.push('没有 assignment.resumed');
  } else if (asgResumed.data.after !== 'paused') {
    problems.push(`assignment.resumed.after 是 ${asgResumed.data.after}，要 paused`);
  } else notes.push('有 assignment.resumed（after=paused）');

  if (paused !== undefined && resumeReq !== undefined && resumed !== undefined && asgResumed !== undefined) {
    const order = `${paused.seq} ${resumeReq.seq} ${resumed.seq} ${asgResumed.seq}`;
    if (!(paused.seq < resumeReq.seq && resumeReq.seq < resumed.seq && resumed.seq < asgResumed.seq)) {
      problems.push(`继续链顺序不对：${order}（要 paused → resume_requested → resumed → assignment.resumed）`);
    } else notes.push('继续链顺序：paused → resume_requested → resumed → assignment.resumed');
  }

  const pauseSeq = paused?.seq ?? pausedAt;
  const resumeSeq = resumed?.seq ?? Number.POSITIVE_INFINITY;
  const between = events.filter((e) => (
    e.seq > pauseSeq && e.seq < resumeSeq
    && (e.type === 'model.call_started' || e.type === 'tool.call_started')
  ));
  if (between.length > 0) {
    problems.push(`暂停期间还有新调用：${between.map((e) => e.type).join(', ')}`);
  } else notes.push('暂停期间无新 model/tool started（I-14）');

  const created = events.filter((e) => e.type === 'assignment.created');
  if (created.length !== 1) problems.push(`委派数应仍是 1，实际 ${created.length}（I-07）`);
  else notes.push('委派数不变（I-07）');

  if (!events.some((e) => isEvent(e, 'task.completed') && e.data.taskId === taskId)) {
    problems.push('继续后任务没有做完');
  } else notes.push('任务做完');

  if (point === 'model') {
    const failed = events.find((e) => isEvent(e, 'model.call_failed'));
    if (failed === undefined || !isEvent(failed, 'model.call_failed')) {
      problems.push('模型调用中暂停时没有 model.call_failed');
    } else if (failed.data.kind !== 'cancelled' || failed.data.cancelReason !== 'pause') {
      problems.push(`model.call_failed 应为 cancelled/pause，实际 ${failed.data.kind}/${failed.data.cancelReason ?? '-'}`);
    } else notes.push('模型调用 cancelReason=pause');
  }

  if (point === 'tool') {
    const running = events.find((e) => isEvent(e, 'tool.call_started'));
    if (running === undefined || !isEvent(running, 'tool.call_started')) {
      problems.push('工具运行中暂停时没有 tool.call_started');
    } else {
      const done = events.some((e) => (
        (isEvent(e, 'tool.call_finished') || isEvent(e, 'tool.call_failed'))
        && e.data.toolCallId === running.data.toolCallId
      ));
      if (!done) problems.push('正在运行的工具调用没有结束事件');
      else notes.push('工具调用写了结束事件');
    }
  }

  if (point === 'approval') {
    const resolved = events.find((e) => isEvent(e, 'approval.resolved'));
    if (resolved === undefined || !isEvent(resolved, 'approval.resolved')) {
      problems.push('等批准时暂停没有 approval.resolved');
    } else if (resolved.data.decision !== 'aborted' || resolved.data.abortReason !== 'paused') {
      problems.push(`approval.resolved 应为 aborted/paused，实际 ${resolved.data.decision}/${resolved.data.abortReason ?? '-'}`);
    } else notes.push('待处理审批作废（aborted，abortReason=paused）');

    const rejected = events.find((e) => isEvent(e, 'tool.call_rejected'));
    if (rejected === undefined || !isEvent(rejected, 'tool.call_rejected')) {
      problems.push('没开始的工具调用没有 tool.call_rejected');
    } else if (rejected.data.by !== 'paused') {
      problems.push(`tool.call_rejected.by 是 ${rejected.data.by}，要 paused`);
    } else notes.push('没开始的工具调用 tool.call_rejected（by=paused）');
  }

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

  return { notes, problems };
}

export function pointNeedsGate(point: PausePoint): boolean {
  return point === 'tool';
}
