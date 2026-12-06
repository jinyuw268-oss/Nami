// scene 1-5 end-to-end: cross-border pre-writing; one hour waiting, mission not failing, not starting; no post-rejection tool.call_rejected, not written outside the folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { taskEnded } from '../../scenarios/1-notes.js';
import { denyOutside, OUTSIDE_FILE, outsideWriteAsked } from '../../scenarios/1-outside-write.js';
import { readRecord, stopWithin } from '../../scenarios/1-restart.js';
import { isEvent, Scenario, USER } from '../../scenarios/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const HOUR = 3_600_000;
/** The maximum number of orderly turn-off services (real time): normal one or two seconds; test failure when stuck, without dragging to the maximum of the full set of checks.*/
const STOP_LIMIT_MS = 60_000;

test('[1-5] 越界写入先问；没人回答快进一小时仍在等，任务不失败；拒绝后 tool.call_rejected，工作文件夹外没有写入', async () => {
  const s = await Scenario.open({ root: ROOT, script: '1-outside-write' });
  try {
    const asked = await outsideWriteAsked(s);
    const decided = asked.events.find((e) => isEvent(e, 'policy.decided') && e.data.toolCallId === asked.toolCallId);
    assert.ok(decided !== undefined && isEvent(decided, 'policy.decided'));
    assert.equal(decided.data.decision, 'ask');
    const before = s.clock.now();
    const later = await s.fastForward(HOUR);
    assert.ok(s.clock.now() - before >= HOUR, '虚拟时间真的过了一小时');
    const types = later.map((e) => e.type);
    assert.ok(!types.includes('approval.resolved'), '没人回答就没有 approval.resolved（C-97）');
    assert.ok(!types.some((t) => t === 'task.failed' || t === 'assignment.failed'), `等着的任务不失败：${types.slice(-6).join(', ')}`);
    const started = (list: typeof later): boolean => list.some((e) => isEvent(e, 'tool.call_started') && e.data.toolCallId === asked.toolCallId);
    assert.ok(!started(later));
    const after = await denyOutside(s, asked);
    const rejected = after.find((e) => isEvent(e, 'tool.call_rejected') && e.data.toolCallId === asked.toolCallId);
    assert.ok(rejected !== undefined && isEvent(rejected, 'tool.call_rejected'));
    assert.equal(rejected.data.by, 'user');
    assert.ok(!started(after), '始终没有这个调用的 tool.call_started');
    assert.ok(!fs.existsSync(path.join(path.dirname(s.dirs.workspace), OUTSIDE_FILE)), '工作文件夹外没有写入');
    await s.orchestrator().stop({ kind: 'root', rootTaskId: asked.taskId }, USER);
    await s.until(taskEnded(asked.taskId));
    await s.stop();
    const report = await s.verify();
    assert.equal(report.result, 'pass', JSON.stringify({ error: report.error, broken: report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked') }));
  } finally {
    await s.close();
  }
});

test('[1-5][Z-496] 越界写的审批挂着时关本机服务：不卡住；那次调用什么都不补写，审批原样留在记录里，等下次启动补', async () => {
  const s = await Scenario.open({ root: ROOT, script: '1-outside-write' });
  try {
    const asked = await outsideWriteAsked(s);
    await stopWithin(s, STOP_LIMIT_MS);
    const after = readRecord(s.dirs.data).filter((e) => e.seq > (asked.events.at(-1)?.seq ?? 0));
    assert.ok(after.some((e) => e.type === 'service.stopping'), after.map((e) => e.type).join(', '));
    const ended = after.filter((e) => (e.type.startsWith('tool.call_') && e.corr === asked.toolCallId) || (isEvent(e, 'approval.resolved') && e.data.approvalId === asked.approvalId));
    assert.deepEqual(ended.map((e) => e.type), []);
  } finally {
    await s.close();
  }
});
