// After approval: File tools write outside the work folder, do "only this time" and this time, write first and not in the next.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EventEnvelope } from '@product/protocol';
import { taskEnded } from '../../scenarios/1-notes.js';
import { AGAIN_FILE, approveOnce, ONCE_FILE, ONCE_SCRIPT, outsideOnceAsked } from '../../scenarios/1-outside-write-once.js';
import { isEvent, Scenario, USER } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const HOUR = 3_600_000;

function outside(s: Scenario, name: string): string {
  return path.join(path.dirname(s.dirs.workspace), name);
}

/** Pushing a fake clock and waiting.p Set; fail to push and fail, not hang.*/
async function settles(s: Scenario, p: Promise<unknown>, what: string): Promise<void> {
  let done = false;
  let failure: unknown;
  // Not here: stop by the clock, and the result is the past.done, failure Bring it out.
  void p.then(() => { done = true; }, (error: unknown) => { done = true; failure = error; });
  await s.until(() => done, { virtualMs: 120_000, realMs: 20_000 }).catch((error: unknown) => {
    throw new Error(`${what}在有限步内没有结束：${error instanceof Error ? error.message : String(error)}`);
  });
  if (failure !== undefined) throw failure;
}

test('[Z-504] 越界写点“只这一次·批准”：这一次写到工作文件夹外，sandbox 仍是 enforce、边界多一条 onceWritable；下一次再写又先问，一小时后仍写不进去', async () => {
  const s = await Scenario.open({ root: ROOT, script: ONCE_SCRIPT, fileWorker: true });
  try {
    const asked = await outsideOnceAsked(s);
    const decided = asked.events.find((e) => isEvent(e, 'policy.decided') && e.data.toolCallId === asked.toolCallId);
    assert.ok(decided !== undefined && isEvent(decided, 'policy.decided'));
    assert.equal(decided.data.decision, 'ask');
    const firstRequest = asked.events.find((e) => isEvent(e, 'approval.requested') && e.data.approvalId === asked.approvalId);
    assert.ok(firstRequest !== undefined && isEvent(firstRequest, 'approval.requested'));
    assert.equal(firstRequest.data.action.category, 'fs_outside');
    const agentId = firstRequest.data.agentId ?? firstRequest.scope.agentId;
    assert.ok(agentId !== undefined, '审批请求上要有 Agent');
    assert.equal(fs.existsSync(outside(s, ONCE_FILE)), false, '还没批准，工作文件夹外没有文件');

    await approveOnce(s, asked);
    const written = await s.until((all) => all.some((e) => (isEvent(e, 'tool.call_finished') || isEvent(e, 'tool.call_failed')) && e.data.toolCallId === asked.toolCallId));
    const resolved = written.find((e) => isEvent(e, 'approval.resolved') && e.data.approvalId === asked.approvalId);
    assert.ok(resolved !== undefined && isEvent(resolved, 'approval.resolved'));
    assert.equal(resolved.data.decision, 'approved');
    assert.equal(resolved.data.scope, 'once');
    assert.equal(resolved.data.by, 'user');
    assert.equal(written.some((e) => e.type === 'grant.created'), false, '只这一次不建授权');
    const started = written.find((e) => isEvent(e, 'tool.call_started') && e.data.toolCallId === asked.toolCallId);
    assert.ok(started !== undefined && isEvent(started, 'tool.call_started'));
    assert.equal(started.data.sandbox, 'enforce', '文件工具的只这一次留在沙箱里，不是整条出沙箱');
    const finished = written.find((e) => isEvent(e, 'tool.call_finished') && e.data.toolCallId === asked.toolCallId);
    assert.ok(finished !== undefined && isEvent(finished, 'tool.call_finished'), '这一次调用应当做完');
    assert.equal(finished.data.ok, true);
    const created = finished.data.effects.find((effect) => effect.op === 'create');
    assert.ok(created !== undefined);
    assert.equal(path.resolve(created.path), path.resolve(outside(s, ONCE_FILE)));
    assert.equal(fs.readFileSync(outside(s, ONCE_FILE), 'utf8'), 'once\n');
    const launches = s.fileWorkerLaunches();
    assert.equal(launches.length, 1, '这一次写入应只经过一个一次性文件工作进程');
    const launch = launches[0];
    assert.ok(launch !== undefined);
    assert.equal(launch.sandbox, 'enforce');
    assert.equal(launch.stdio, 'channel');
    assert.equal(launch.subject.kind, 'fs_worker');
    const onceRule = launch.policy?.write.find((rule) => path.resolve(rule.path) === path.resolve(outside(s, ONCE_FILE)));
    assert.ok(onceRule !== undefined, '工作进程的可写清单要有批准的那个文件');
    assert.equal(onceRule.subtree, false);
    const parent = path.dirname(outside(s, ONCE_FILE));
    const parentRelaxed = launch.policy?.write.some((rule) => {
      const rulePath = path.resolve(rule.path);
      const dir = path.resolve(parent);
      return rulePath === dir || (rule.subtree && dir.startsWith(`${rulePath}${path.sep}`));
    });
    assert.equal(parentRelaxed, false, `可写清单不能放宽到父目录：${JSON.stringify(launch.policy?.write)}`);

    const policy = s.service.kernel.slot('policy');
    assert.ok(policy !== undefined);
    const who = { agentId, rootTaskId: asked.taskId };
    const boundary = policy.boundaryFor({ ...who, toolCallId: asked.toolCallId });
    assert.equal(boundary.sandbox, 'enforce');
    assert.deepEqual(boundary.extraWritable, []);
    assert.equal(boundary.onceReadable, undefined);
    const rule = boundary.onceWritable?.[0];
    assert.ok(rule !== undefined, '这次调用的边界应有 onceWritable');
    assert.equal(boundary.onceWritable?.length, 1);
    assert.equal(rule.subtree, false);
    assert.equal(path.resolve(rule.path), path.resolve(outside(s, ONCE_FILE)));
    assert.equal(policy.boundaryFor(who).onceWritable, undefined, '不带这次调用就没有 onceWritable');

    const again = await s.until((all) => {
      const next = all.find((e) => isEvent(e, 'approval.requested') && e.data.toolCallId !== undefined && e.data.toolCallId !== asked.toolCallId);
      return next !== undefined || taskEnded(asked.taskId)(all);
    });
    const second = again.find((e) => isEvent(e, 'approval.requested') && e.data.toolCallId !== undefined && e.data.toolCallId !== asked.toolCallId);
    assert.ok(second !== undefined && isEvent(second, 'approval.requested'), `第二次越界写没有再问：${again.slice(-8).map((e) => e.type).join(', ')}`);
    const secondCall = second.data.toolCallId;
    assert.ok(secondCall !== undefined);
    assert.equal(second.data.action.category, 'fs_outside');
    assert.equal(second.data.call?.tool, 'fs_write');
    const secondDecided = again.find((e) => isEvent(e, 'policy.decided') && e.data.toolCallId === secondCall);
    assert.ok(secondDecided !== undefined && isEvent(secondDecided, 'policy.decided'));
    assert.equal(secondDecided.data.decision, 'ask');
    const secondBoundary = policy.boundaryFor({ ...who, toolCallId: secondCall });
    assert.equal(secondBoundary.sandbox, 'enforce');
    assert.equal(secondBoundary.onceWritable, undefined, '下一次调用拿不到上一次的 onceWritable');
    assert.deepEqual(policy.boundaryFor({ ...who, toolCallId: asked.toolCallId }).onceWritable, boundary.onceWritable, '上一次的 onceWritable 仍只绑在那次调用上');
    assert.equal(fs.existsSync(outside(s, AGAIN_FILE)), false);
    const startedAgain = (list: readonly EventEnvelope[]): boolean => list.some((e) => isEvent(e, 'tool.call_started') && e.data.toolCallId === secondCall);
    assert.equal(startedAgain(again), false);

    const before = s.clock.now();
    const later = await s.fastForward(HOUR);
    assert.ok(s.clock.now() - before >= HOUR, '虚拟时间真的过了一小时');
    assert.equal(later.some((e) => isEvent(e, 'approval.resolved') && e.data.approvalId === second.data.approvalId), false, '没人回答就没有第二次的 approval.resolved');
    assert.equal(later.some((e) => e.type === 'task.failed' || e.type === 'assignment.failed'), false);
    assert.equal(startedAgain(later), false, '下一次调用始终没有开始执行');
    assert.equal(fs.existsSync(outside(s, AGAIN_FILE)), false, '下一次写不进工作文件夹外');
    assert.equal(fs.readFileSync(outside(s, ONCE_FILE), 'utf8'), 'once\n');
    assert.equal(s.fileWorkerLaunches().length, 1, '下一次写不该再起文件工作进程');
    assert.deepEqual(s.scriptedViolations(), []);

    await settles(s, s.orchestrator().stop({ kind: 'root', rootTaskId: asked.taskId }, USER), '停止');
    await s.until(taskEnded(asked.taskId));
    await s.stop();
    const report = await s.verify();
    assert.equal(report.result, 'pass', JSON.stringify({ error: report.error, broken: report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked') }));
  } finally {
    await s.close();
  }
});
