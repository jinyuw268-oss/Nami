// Stop (04b Section 10.3; 01 Section 4: Wait for approval, wait for answer, the model is being exported, the tool is running the user point "stop" at these four times,
// We're gonna stop at a limited pace: de-commission, end of root, end of the process.aborted End of story, question aborted, ongoing call written to end incident, no new call.
// Pause (04b The same applies to approvals within a limited range of two steps: aborted (paused End of the mission.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as realSleep } from 'node:timers/promises';
import type { EventEnvelope, TaskId } from '@product/protocol';
import { FakeToolProvider, Gates } from '@product/testkit';
import { ASK_REQUEST } from '../../scenarios/1-ask.js';
import { startSolo, taskEnded } from '../../scenarios/1-notes.js';
import { readRecord, replayWorld, RESTART_REQUEST } from '../../scenarios/1-restart.js';
import { isEvent, Scenario, USER } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

/** Pushing a fake clock and waiting.p Set; push (in a limited step) and let the test fail, not hang.*/
async function settles(s: Scenario, p: Promise<unknown>, what: string): Promise<void> {
  let done = false;
  let failure: unknown;
  // Not here to wait: p It's only a time-out. It's a time-out.done, failure Bring it out.
  void p.then(() => { done = true; }, (error: unknown) => { done = true; failure = error; });
  await s.until(() => done, { virtualMs: 120_000, realMs: 20_000 }).catch((error: unknown) => {
    throw new Error(`${what}在有限步内没有结束：${error instanceof Error ? error.message : String(error)}`);
  });
  if (failure !== undefined) throw failure;
}

/** This service can be shut down.*/
async function closes(s: Scenario): Promise<void> {
  const stop = s.stop();
  const timer = realSleep(10_000).then(() => 'timeout' as const);
  assert.notEqual(await Promise.race([stop.then(() => 'ok' as const), timer]), 'timeout', '停完以后本机服务关不掉');
}

async function stopNow(s: Scenario, taskId: TaskId): Promise<{ stoppedAt: number; events: EventEnvelope[] }> {
  const stoppedAt = s.journal().head();
  await settles(s, s.orchestrator().stop({ kind: 'root', rootTaskId: taskId }, USER), '停止');
  await s.until(taskEnded(taskId));
  await s.fastForward(10 * 60_000);
  return { stoppedAt, events: await s.events() };
}

function afterStop(events: readonly EventEnvelope[], stoppedAt: number, taskId: TaskId): void {
  const types = events.map((e) => e.type);
  assert.ok(types.includes('assignment.cancelled'), `没有 assignment.cancelled：${types.slice(-10).join(', ')}`);
  assert.ok(events.some((e) => isEvent(e, 'task.cancelled') && e.data.taskId === taskId));
  const cancelledAt = events.find((e) => e.type === 'assignment.cancelled')?.seq ?? 0;
  assert.ok(cancelledAt > stoppedAt);
  const later = events.filter((e) => e.seq > cancelledAt && (e.type === 'model.call_started' || e.type === 'tool.call_started'));
  assert.deepEqual(later.map((e) => e.type), [], '停了以后不再有新的模型调用、工具调用');
  const started = new Set(events.filter((e) => e.type === 'model.call_started' || e.type === 'tool.call_started').map((e) => Reflect.get(Object(e.data), 'callId') ?? Reflect.get(Object(e.data), 'toolCallId')));
  const ended = new Set(events.filter((e) => /^(model|tool)\.call_(finished|failed|rejected)$/.test(e.type)).map((e) => Reflect.get(Object(e.data), 'callId') ?? Reflect.get(Object(e.data), 'toolCallId')));
  assert.deepEqual([...started].filter((id) => !ended.has(id)), [], '每个开始了的调用都写了结束事件');
}

async function run(script: string, model: string, point: (all: readonly EventEnvelope[]) => boolean, opts: { gates?: Gates } = {}): Promise<{ s: Scenario; taskId: TaskId }> {
  const s = await Scenario.open({ root: ROOT, script, providers: opts.gates === undefined ? [] : [new FakeToolProvider({ gates: opts.gates })] });
  await s.useScriptedModel(model);
  const taskId = await startSolo(s, script === '1-ask' ? ASK_REQUEST : RESTART_REQUEST);
  const reached = await s.until((all) => point(all) || taskEnded(taskId)(all));
  assert.ok(point(reached), `没到要停的那个时点：${reached.slice(-6).map((e) => e.type).join(', ')}`);
  return { s, taskId };
}

test('停止·等批准时：审批以 aborted 结束、调用被拒，委派取消，之后没有新调用', async () => {
  const { s, taskId } = await run('1-restart', 'approval', (all) => all.some((e) => e.type === 'approval.requested'));
  try {
    const { stoppedAt, events } = await stopNow(s, taskId);
    afterStop(events, stoppedAt, taskId);
    const resolved = events.find((e) => isEvent(e, 'approval.resolved'));
    assert.ok(resolved !== undefined && isEvent(resolved, 'approval.resolved'));
    assert.equal(resolved.data.decision, 'aborted');
    assert.ok(events.some((e) => isEvent(e, 'tool.call_rejected')));
    await closes(s);
  } finally {
    await s.close();
  }
});

test('暂停·等批准时：审批以 aborted（paused）结束、调用被拒，暂停在有限步内返回，任务不结束、之后没有新调用', async () => {
  const { s, taskId } = await run('1-restart', 'approval', (all) => all.some((e) => e.type === 'approval.requested'));
  try {
    const pausedAt = s.journal().head();
    await settles(s, s.orchestrator().pause(taskId, USER), '暂停');
    const events = await s.fastForward(10 * 60_000);
    assert.ok(events.some((e) => isEvent(e, 'task.paused') && e.data.taskId === taskId));
    const resolved = events.find((e) => isEvent(e, 'approval.resolved'));
    assert.ok(resolved !== undefined && isEvent(resolved, 'approval.resolved'));
    assert.equal(resolved.data.decision, 'aborted');
    assert.equal(resolved.data.abortReason, 'paused');
    assert.ok(events.some((e) => isEvent(e, 'tool.call_rejected')));
    const later = events.filter((e) => e.seq > pausedAt && (e.type === 'model.call_started' || e.type === 'tool.call_started'));
    assert.deepEqual(later.map((e) => e.type), [], '暂停以后不再有新的模型调用、工具调用');
    assert.equal(taskEnded(taskId)(events), false, '暂停不结束任务');
    await closes(s);
  } finally {
    await s.close();
  }
});

test('关服务·等批准时：本机服务在有限时间内关掉，那次调用不补写，审批留着等重启补写（Z-309、Z-496）', async () => {
  const { s } = await run('1-restart', 'approval', (all) => all.some((e) => e.type === 'approval.requested'));
  try {
    const asked = (await s.events()).find((e) => isEvent(e, 'approval.requested'));
    assert.ok(asked !== undefined && isEvent(asked, 'approval.requested'));
    await closes(s);
    const after = readRecord(s.dirs.data).filter((e) => e.seq > asked.seq);
    assert.ok(after.some((e) => e.type === 'service.stopping'), after.map((e) => e.type).join(', '));
    const ended = after.filter((e) => (e.type.startsWith('tool.call_') && e.corr === asked.data.toolCallId) || (isEvent(e, 'approval.resolved') && e.data.approvalId === asked.data.approvalId));
    assert.deepEqual(ended.map((e) => e.type), []);
  } finally {
    await s.close();
  }
});

test('停止·等回答时：提问作废，委派取消，之后没有新调用', async () => {
  const { s, taskId } = await run('1-ask', 'solo', (all) => all.some((e) => e.type === 'agent.waiting_started'));
  try {
    const { stoppedAt, events } = await stopNow(s, taskId);
    afterStop(events, stoppedAt, taskId);
    const asked = events.find((e) => isEvent(e, 'message.sent') && e.data.kind === 'question');
    assert.ok(asked !== undefined && isEvent(asked, 'message.sent'));
    assert.equal(replayWorld(events).messages[asked.data.messageId]?.status.value, 'voided');
    await closes(s);
  } finally {
    await s.close();
  }
});

test('停止·模型正在输出时：这次调用写了结束事件，委派取消，之后没有新调用', async () => {
  const { s, taskId } = await run('1-restart', 'stream', (all) => all.some((e) => e.type === 'model.output_started'));
  try {
    const { stoppedAt, events } = await stopNow(s, taskId);
    afterStop(events, stoppedAt, taskId);
    const streaming = events.find((e) => isEvent(e, 'model.output_started'));
    assert.ok(streaming !== undefined && isEvent(streaming, 'model.output_started'));
    assert.ok(events.some((e) => (isEvent(e, 'model.call_finished') || isEvent(e, 'model.call_failed')) && e.data.callId === streaming.data.callId),
      '正在输出的那次模型调用写了结束事件');
    await closes(s);
  } finally {
    await s.close();
  }
});

test('停止·工具正在运行时：这次调用写了结束事件，委派取消，之后没有新调用', async () => {
  const gates = new Gates();
  const { s, taskId } = await run('1-restart', 'gate', (all) => all.some((e) => e.type === 'tool.call_started'), { gates });
  try {
    const { stoppedAt, events } = await stopNow(s, taskId);
    afterStop(events, stoppedAt, taskId);
    const running = events.find((e) => isEvent(e, 'tool.call_started'));
    assert.ok(running !== undefined && isEvent(running, 'tool.call_started'));
    assert.ok(events.some((e) => (isEvent(e, 'tool.call_finished') || isEvent(e, 'tool.call_failed')) && e.data.toolCallId === running.data.toolCallId),
      '正在运行的那次工具调用写了结束事件');
    await closes(s);
  } finally {
    await s.close();
  }
});
