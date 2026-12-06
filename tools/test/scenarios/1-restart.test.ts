// Circumstances 1-restart (1-8 in half): This machine service runs to the hour in the subprocess by process number SIGKILL, restarts the same data directory,
// Check 01 The closing event in Section 9.1, "Closed," you choose "continue" without a new call, restarting the status to reset from the top and then continuing to go through delivery.
// The timing of the killing is shaking, asserting only its nature, not as much as the gold file. Five minutes of killing, one more time (and answers, etc.); the other point, not killing, and the orderly customs service when approved.
// The shell was killed and the product entrance was taken: the standard input was cut off on the gate, the service was withdrawn and the walk was restarted.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EventEnvelope, TaskId } from '@product/protocol';
import { judgeShellPoint } from '../../accept/judge/restart.js';
import type { VerifyReport } from '../../replay-check/verify-report.js';
import {
  continueTask, lastStart, replayWorld, restart, restartBase, rootTask, runUntilKilled, sameAsRecompute, stopWhileAsking, type KilledRun, type RestartPoint,
} from '../../scenarios/1-restart.js';
import { runShellPoint } from '../../accept/support/restart-run.js';
import { isEvent, type Scenario } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const NOTES = '1. 回复邮件\n2. 整理发票\n3. 写周报\n';
/** The upper limit of orderly customs (real time): normal one or two seconds; test failure when stuck.*/
const STOP_LIMIT_MS = 60_000;

/** Reset to look: started This time.service.started Serial number, recovered It's after him.*/
interface Resumed { s: Scenario; started: number; all: EventEnvelope[]; recovered: EventEnvelope[]; taskId: TaskId }
interface Restarted extends Resumed { killed: KilledRun }

function restartPoint(point: RestartPoint): () => Restarted {
  let r: Restarted | undefined;
  before(async () => {
    const killed = await runUntilKilled(ROOT, point, restartBase(point));
    const s = await restart(ROOT, point, killed);
    const all = await s.until((evs) => evs.some((e) => e.type === 'service.recovered' && e.seq > lastStart(evs)));
    const started = lastStart(all);
    r = { s, killed, started, all, recovered: all.filter((e) => e.seq > started), taskId: rootTask(all) };
  });
  after(async () => { await r?.s.close(); });
  return () => {
    if (r === undefined) throw new Error('重启没做成');
    return r;
  };
}

/** Recreate and write after this type of event;script cause It's all supposed to point to this time.service.started (otherwise)*/
const backfilled = (r: Resumed, type: string): EventEnvelope[] => r.recovered.filter((e) => e.type === type);
const causes = (r: Resumed): number[] => [...new Set(r.recovered.filter((e) => e.type !== 'service.started').map((e) => e.cause ?? -1))];

const CALL_ENDS: ReadonlySet<string> = new Set(['tool.call_started', 'tool.call_finished', 'tool.call_failed', 'tool.call_rejected', 'tool.call_interrupted']);
const callOf = (e: EventEnvelope): unknown => (typeof e.data === 'object' && e.data !== null ? Reflect.get(e.data, 'toolCallId') : undefined);

/**
 * When the approval is stopped, the previous conclusion is not to be read after the re-start or before the re-start: what happened to the approval and what happened to the approved call (see annex II).cause The blogger says:
 * The status of the mission and assignment, whether there were any new calls before they were continued... to be killed (see para.c) and orderly customs services (d I think so.
*/
function settledFacts(r: Resumed, asked: EventEnvelope): unknown {
  assert.ok(isEvent(asked, 'approval.requested'));
  const { approvalId, toolCallId } = asked.data;
  const view = replayWorld(r.all);
  const task = view.tasks[r.taskId];
  return {
    approval: r.all.flatMap((e) => (isEvent(e, 'approval.resolved') && e.data.approvalId === approvalId ? [[e.data.decision, e.data.by, e.cause === r.started]] : [])),
    call: r.all.filter((e) => CALL_ENDS.has(e.type) && callOf(e) === toolCallId).map((e) => [e.type, isEvent(e, 'tool.call_rejected') ? e.data.by : '-', e.cause === r.started]),
    task: task?.status.value, why: task?.root?.paused.value, assignments: Object.values(view.assignments).map((a) => a.status.value),
    early: r.recovered.map((e) => e.type).filter((t) => t === 'model.call_started' || t === 'tool.call_requested' || t === 'tool.call_started'),
  };
}
const SETTLED = {
  approval: [['aborted', 'service_restart', true]], call: [['tool.call_rejected', 'interrupted', true]],
  task: 'paused', why: 'interrupted', assignments: ['interrupted'], early: [],
};

/** "Closed" and "still moving": same part of every time.*/
function pausedFacts(r: Resumed): unknown {
  const view = replayWorld(r.all);
  const task = view.tasks[r.taskId];
  const paused = backfilled(r, 'task.paused').map((e) => (isEvent(e, 'task.paused') ? [e.data.taskId, e.data.reason] : []));
  const types = r.recovered.map((e) => e.type);
  return {
    paused, interrupted: backfilled(r, 'assignment.interrupted').length, causes: causes(r),
    task: task?.status.value, why: task?.root?.paused.value, assignments: Object.values(view.assignments).map((a) => a.status.value),
    last: types.at(-1), early: types.filter((t) => t === 'model.call_started' || t === 'tool.call_requested' || t === 'tool.call_started'),
  };
}
const PAUSED = (r: Resumed): unknown => ({
  paused: [[r.taskId, 'interrupted']], interrupted: 1, causes: [r.started],
  task: 'paused', why: 'interrupted', assignments: ['interrupted'], last: 'service.recovered', early: [],
});

async function deliveredFacts(r: Resumed): Promise<unknown> {
  const events = await continueTask(r.s, r.taskId);
  const resumed = events.filter((e) => e.seq > r.started).map((e) => e.type);
  return {
    resumeFirst: resumed.indexOf('intervention.resume_requested') < resumed.indexOf('model.call_started'),
    completed: resumed.includes('task.completed'),
    notes: fs.readFileSync(path.join(r.s.dirs.workspace, 'notes.txt'), 'utf8'),
    violations: r.s.scriptedViolations(),
  };
}
const DELIVERED = { resumeFirst: true, completed: true, notes: NOTES, violations: [] };

async function broken(r: Resumed): Promise<VerifyReport['invariants']> {
  await r.s.stop();
  const report = await r.s.verify();
  assert.equal(report.error, undefined);
  return report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked');
}

describe('1-restart (a) 模型流式输出中被杀', () => {
  const at = restartPoint('stream');
  it('子进程是在模型调用开着的时候被杀的；重启补了恰好一条 model.call_failed（interrupted），cause 指向这次的 service.started', () => {
    const r = at();
    assert.equal(r.killed.killedAt.type, 'model.output_started');
    const open = r.all.filter((e) => isEvent(e, 'model.call_started') && e.seq < r.started).at(-1);
    assert.ok(open !== undefined && isEvent(open, 'model.call_started'));
    const failed = backfilled(r, 'model.call_failed').map((e) => (isEvent(e, 'model.call_failed') ? [e.data.callId, e.data.kind, e.cause] : []));
    assert.deepEqual(failed, [[open.data.callId, 'interrupted', r.started]]);
  });
  it('根任务暂停（interrupted）、委派中断；继续之前没有新的调用', () => { assert.deepEqual(pausedFacts(at()), PAUSED(at())); });
  it('重启后的推算状态与从头重放一致', async () => { await assert.doesNotReject(sameAsRecompute(at().s)); });
  it('选“继续”以后脚本后半段走完、交付', async () => { assert.deepEqual(await deliveredFacts(at()), DELIVERED); });
  it('记录过全部不变量', async () => { assert.deepEqual(await broken(at()), []); });
});

describe('1-restart (b) 工具运行中被杀（停在闸门）', () => {
  const at = restartPoint('gate');
  it('补 tool.call_interrupted（outcome=unknown），推算里那次调用是 interrupted', () => {
    const r = at();
    const started = r.killed.killedAt;
    assert.ok(isEvent(started, 'tool.call_started'));
    const cut = backfilled(r, 'tool.call_interrupted').map((e) => (isEvent(e, 'tool.call_interrupted') ? [e.data.toolCallId, e.data.outcome] : []));
    assert.deepEqual(cut, [[started.data.toolCallId, 'unknown']]);
    assert.equal(replayWorld(r.all).toolCalls[started.data.toolCallId]?.status.value, 'interrupted');
  });
  it('根任务暂停（interrupted）、委派中断；继续之前没有新的调用', () => { assert.deepEqual(pausedFacts(at()), PAUSED(at())); });
  it('重启后的推算状态与从头重放一致', async () => { await assert.doesNotReject(sameAsRecompute(at().s)); });
  it('选“继续”以后脚本后半段走完、交付', async () => { assert.deepEqual(await deliveredFacts(at()), DELIVERED); });
  it('记录过全部不变量', async () => { assert.deepEqual(await broken(at()), []); });
});

describe('1-restart (c) 审批等待中被杀', () => {
  const at = restartPoint('approval');
  it('审批按作废补（aborted，service_restart），等批准的调用补 tool.call_rejected（by=interrupted）', () => {
    const r = at();
    const asked = r.killed.killedAt;
    assert.ok(isEvent(asked, 'approval.requested'));
    const resolved = backfilled(r, 'approval.resolved').map((e) => (isEvent(e, 'approval.resolved') ? [e.data.approvalId, e.data.decision, e.data.by] : []));
    assert.deepEqual(resolved, [[asked.data.approvalId, 'aborted', 'service_restart']]);
    const rejected = backfilled(r, 'tool.call_rejected').map((e) => (isEvent(e, 'tool.call_rejected') ? e.data.by : undefined));
    assert.deepEqual(rejected, ['interrupted']);
  });
  it('审批、等批准的调用、任务和委派的结论（和 (d) 有序关服务的一样）', () => { assert.deepEqual(settledFacts(at(), at().killed.killedAt), SETTLED); });
  it('根任务暂停（interrupted）、委派中断；继续之前没有新的调用', () => { assert.deepEqual(pausedFacts(at()), PAUSED(at())); });
  it('重启后的推算状态与从头重放一致', async () => { await assert.doesNotReject(sameAsRecompute(at().s)); });
  it('选“继续”以后脚本后半段走完、交付', async () => { assert.deepEqual(await deliveredFacts(at()), DELIVERED); });
  it('记录过全部不变量', async () => { assert.deepEqual(await broken(at()), []); });
});

describe('1-restart (d) 有审批挂着时有序关服务（Z-496）', () => {
  let r: (Resumed & { asked: EventEnvelope }) | undefined;
  before(async () => {
    const { s, asked } = await stopWhileAsking(ROOT, STOP_LIMIT_MS);
    const all = await s.until((evs) => evs.some((e) => e.type === 'service.recovered' && e.seq > lastStart(evs)));
    const started = lastStart(all);
    r = { s, asked, started, all, recovered: all.filter((e) => e.seq > started), taskId: rootTask(all) };
  });
  after(async () => { await r?.s.close(); });
  const at = (): Resumed & { asked: EventEnvelope } => {
    if (r === undefined) throw new Error('有序关服务、重启没做成');
    return r;
  };
  it('关服务在时限内返回；关的时候那次调用什么都没补写，审批原样留着，下次启动才补', () => {
    const { all, asked, started } = at();
    assert.ok(isEvent(asked, 'approval.requested'));
    const { approvalId, toolCallId } = asked.data;
    const before = all.filter((e) => e.seq > asked.seq && e.seq < started);
    assert.ok(before.some((e) => e.type === 'service.stopping'), `关服务前后：${before.map((e) => e.type).join(', ')}`);
    assert.deepEqual(before.filter((e) => (CALL_ENDS.has(e.type) && callOf(e) === toolCallId) || (isEvent(e, 'approval.resolved') && e.data.approvalId === approvalId)), []);
  });
  it('审批、等批准的调用、任务和委派的结论和 (c) 被强杀的一样', () => { assert.deepEqual(settledFacts(at(), at().asked), SETTLED); });
  it('重启后的推算状态与从头重放一致', async () => { await assert.doesNotReject(sameAsRecompute(at().s)); });
  it('选“继续”以后脚本后半段走完、交付', async () => { assert.deepEqual(await deliveredFacts(at()), DELIVERED); });
  it('记录过全部不变量', async () => { assert.deepEqual(await broken(at()), []); });
});

describe('1-restart (e) Agent 问了用户、等回答时被杀（Z-482）', () => {
  const at = restartPoint('ask');
  it('补 agent.waiting_ended（interrupted），那个提问推算成作废', () => {
    const r = at();
    const waiting = r.killed.killedAt;
    assert.ok(isEvent(waiting, 'agent.waiting_started') && waiting.data.on.kind === 'reply');
    const ended = backfilled(r, 'agent.waiting_ended').map((e) => (isEvent(e, 'agent.waiting_ended') ? [e.data.waitId, e.data.outcome] : []));
    assert.deepEqual(ended, [[waiting.data.waitId, 'interrupted']]);
    assert.equal(replayWorld(r.all).messages[waiting.data.on.messageId]?.status.value, 'voided');
  });
  it('根任务暂停（interrupted）、委派中断；继续之前没有新的调用', () => { assert.deepEqual(pausedFacts(at()), PAUSED(at())); });
  it('重启后的推算状态与从头重放一致', async () => { await assert.doesNotReject(sameAsRecompute(at().s)); });
  it('选“继续”以后脚本后半段走完、交付', async () => { assert.deepEqual(await deliveredFacts(at()), DELIVERED); });
  it('记录过全部不变量', async () => { assert.deepEqual(await broken(at()), []); });
});

describe('1-restart 外壳被杀：工具卡在闸门上时关掉标准输入（08 第 9.3 节）', () => {
  it('本机服务以 shell 为由自己退出，重启后那次调用已结束、任务已中断，继续走完', async () => {
    const run = await runShellPoint(ROOT);
    assert.deepEqual(judgeShellPoint(run), []);
  });
});

describe('1-restart (f) 模型调用失败、等着重试时被杀（Z-482）', () => {
  const at = restartPoint('retry');
  it('补恰好一条 model.retry_abandoned（service_restart），失败的那次调用不另补', () => {
    const r = at();
    const scheduled = r.killed.killedAt;
    assert.ok(isEvent(scheduled, 'model.retry_scheduled'));
    const abandoned = backfilled(r, 'model.retry_abandoned').map((e) => (isEvent(e, 'model.retry_abandoned') ? [e.data.callId, e.data.reason] : []));
    assert.deepEqual(abandoned, [[scheduled.data.callId, 'service_restart']]);
    assert.deepEqual(backfilled(r, 'model.call_failed'), []);
  });
  it('根任务暂停（interrupted）、委派中断；继续之前没有新的调用', () => { assert.deepEqual(pausedFacts(at()), PAUSED(at())); });
  it('重启后的推算状态与从头重放一致', async () => { await assert.doesNotReject(sameAsRecompute(at().s)); });
  it('选“继续”以后脚本后半段走完、交付', async () => { assert.deepEqual(await deliveredFacts(at()), DELIVERED); });
  it('记录过全部不变量', async () => { assert.deepEqual(await broken(at()), []); });
});
