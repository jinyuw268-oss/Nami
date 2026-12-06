import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STDIN_CLOSED_EXIT_MS } from '@product/protocol';
import { decideRestartItem, judgeRestartDisplay, judgeRestartPoint, judgeShellPoint, type RestartEvent, type RestartPointRun, type ShellPointRun } from '../../accept/judge/restart.js';

const ev = (seq: number, type: string, data: unknown, cause: number | null = 10): RestartEvent => ({ seq, type, data, cause });
const TASK = 'tsk_1';
const tail = [
  ev(16, 'intervention.resume_requested', { taskId: TASK }, null),
  ev(17, 'model.call_started', { modelCallId: 'mc_2' }, 16),
  ev(18, 'task.completed', { taskId: TASK }, 17),
];
const common = [ev(13, 'assignment.interrupted', { assignmentId: 'asg_1' }), ev(14, 'task.paused', { taskId: TASK, reason: 'interrupted' }), ev(15, 'service.recovered', {})];

function run(point: RestartPointRun['point'], killedAt: RestartEvent, backfill: RestartEvent[], over: Partial<RestartPointRun> = {}): RestartPointRun {
  return {
    point, killedAt, lastSeq: 9, before: { ok: true, text: '{"a":1}' }, after: { ok: true, text: '{"a":1}' }, startedSeq: 10,
    afterRestart: [...backfill, ...common, ...tail], rootTaskId: TASK, invariantsFailed: [], ...over,
  };
}
const STREAM = run('stream', ev(8, 'model.output_started', { modelCallId: 'mc_1' }, 7), [ev(12, 'model.call_failed', { modelCallId: 'mc_1', kind: 'interrupted' })]);
const GATE = run('gate', ev(8, 'tool.call_started', { toolCallId: 'tcl_1' }, 7), [ev(12, 'tool.call_interrupted', { toolCallId: 'tcl_1', outcome: 'unknown' })]);
const APPROVAL = run('approval', ev(8, 'approval.requested', { approvalId: 'apr_1', toolCallId: 'tcl_1' }, 7), [
  ev(11, 'approval.resolved', { approvalId: 'apr_1', decision: 'aborted', by: 'service_restart' }), ev(12, 'tool.call_rejected', { toolCallId: 'tcl_1', by: 'interrupted' }),
]);
const ASK = run('ask', ev(8, 'agent.waiting_started', { waitId: 'wai_1', on: { kind: 'reply', messageId: 'msg_1' } }, 7), [
  ev(12, 'agent.waiting_ended', { waitId: 'wai_1', outcome: 'interrupted' }),
]);
const RETRY = run('retry', ev(8, 'model.retry_scheduled', { callId: 'mdl_1' }, 7), [
  ev(12, 'model.retry_abandoned', { callId: 'mdl_1', reason: 'service_restart' }),
]);

test('[1-8] 五个时点：重启前后推算相同、补写照 01 第 9.1 节、已中断、继续之前没有新调用、继续后走完，没有问题', () => {
  for (const one of [STREAM, GATE, APPROVAL, ASK, RETRY]) assert.deepEqual(judgeRestartPoint(one), [], one.point);
});

test('[1-8] 重启前后在被杀前最后一条上推出的状态不同、推不出来，都报出来', () => {
  assert.match(judgeRestartPoint({ ...GATE, after: { ok: true, text: '{"a":2}' } }).join('；'), /第 9 条上推出来的状态不同/);
  assert.match(judgeRestartPoint({ ...GATE, before: { ok: false, message: '推不到第 9 条' } }).join('；'), /重启前推不出第 9 条的状态：推不到第 9 条/);
});

test('[1-8] 模型流式输出中被杀而没补 model.call_failed（interrupted）：报出来并指向 D 的 Z-467', () => {
  const missing = run('stream', STREAM.killedAt, []);
  assert.match(judgeRestartPoint(missing).join('；'), /时点“stream”.*model\.call_failed（kind=interrupted），补了 0 条.*Z-467/);
});

test('[1-8] 工具运行中、审批等待中、等回答、等重试的补写不对，各自报出来', () => {
  assert.match(judgeRestartPoint(run('gate', GATE.killedAt, [ev(12, 'tool.call_interrupted', { toolCallId: 'tcl_1', outcome: 'ok' })])).join('；'), /tool\.call_interrupted（outcome=unknown）/);
  assert.match(judgeRestartPoint(run('approval', APPROVAL.killedAt, [ev(12, 'tool.call_rejected', { toolCallId: 'tcl_1', by: 'interrupted' })])).join('；'), /补成作废/);
  assert.match(judgeRestartPoint(run('approval', APPROVAL.killedAt, [ev(11, 'approval.resolved', { approvalId: 'apr_1', decision: 'aborted', by: 'service_restart' })])).join('；'), /tool\.call_rejected（by=interrupted）/);
  assert.match(judgeRestartPoint(run('ask', ASK.killedAt, [])).join('；'), /agent\.waiting_ended（outcome=interrupted）/);
  assert.match(judgeRestartPoint(run('retry', RETRY.killedAt, [])).join('；'), /model\.retry_abandoned（reason=service_restart）/);
});

test('[1-8] 补写的 cause 不对、没有“已中断”、继续之前就有新调用、没能继续、继续后没走完、最终检查没过，各自报出来', () => {
  const wrongCause = run('gate', GATE.killedAt, [ev(12, 'tool.call_interrupted', { toolCallId: 'tcl_1', outcome: 'unknown' }, 3)]);
  assert.match(judgeRestartPoint(wrongCause).join('；'), /tool\.call_interrupted#12 的 cause 不是重启那次 service\.started（第 10 条）/);
  const noPause = { ...GATE, afterRestart: GATE.afterRestart.filter((e) => e.type !== 'task.paused') };
  assert.match(judgeRestartPoint(noPause).join('；'), /没有恰好一条 task\.paused/);
  const early = { ...GATE, afterRestart: [ev(11, 'model.call_started', { modelCallId: 'mc_9' }), ...GATE.afterRestart] };
  assert.match(judgeRestartPoint(early).join('；'), /之前就有新的调用：model\.call_started#11/);
  const noResume = { ...GATE, afterRestart: GATE.afterRestart.filter((e) => e.type !== 'intervention.resume_requested') };
  assert.match(judgeRestartPoint(noResume).join('；'), /没能选“继续”/);
  const notDone = { ...GATE, afterRestart: GATE.afterRestart.filter((e) => e.type !== 'task.completed') };
  assert.match(judgeRestartPoint(notDone).join('；'), /任务没有完成/);
  assert.match(judgeRestartPoint({ ...GATE, invariantsFailed: ['I-11 fail'] }).join('；'), /replay-check 没过：I-11 fail/);
});

const RESTART_UI_PASS = [
  '✔ [1-8] 关掉本机服务再用同一个目录重开：对话条目与关闭前一致 (1ms)',
  '✔ [1-8] 有 Agent 在工作时强杀、同一个目录重开，点“停止”再确认：任务停下，显示“已取消”，不再做下去 (1ms)',
  'TEST-UI PASS files=1 tests=2 pass=2 fail=0 report=out/reports/ui-1.ndjson',
].join('\n');

test('[1-8] 界面用例 restart：恰好两条，且是对话一致和点停止，才没有问题', () => {
  assert.deepEqual(judgeRestartDisplay({ code: 0, output: RESTART_UI_PASS }), []);
});

test('[1-8] 界面用例 restart：只跑了一条、缺“已取消”、退出码非 0，各自报出来', () => {
  const one = RESTART_UI_PASS.replace('tests=2 pass=2', 'tests=1 pass=1');
  assert.match(judgeRestartDisplay({ code: 0, output: one }).join('；'), /跑了 1 条，要恰好两条/);
  const noCancel = RESTART_UI_PASS.replace('显示“已取消”', '显示别的');
  assert.match(judgeRestartDisplay({ code: 0, output: noCancel }).join('；'), /输出里没有“显示“已取消””/);
  assert.match(judgeRestartDisplay({ code: 1, output: '失败：点停止\nTEST-UI FAIL files=1 tests=2 pass=1 fail=1 report=r\n' }).join('；'), /退出码 1/);
});

const SHELL_OK: ShellPointRun = {
  exitCode: 0, signal: null, elapsedMs: STDIN_CLOSED_EXIT_MS + 400, pipeReason: 'shell', stoppingReason: 'shell',
  toolFailed: { started: true, outcome: 'not_done', errorKind: 'cancelled', beforeRestart: true },
  pausedReason: 'interrupted', assignmentInterrupted: true, sameBeforeAfter: true, earlyCalls: [], resumedAndCompleted: true, invariantsFailed: [],
};

test('[1-8] 外壳被杀：自己退出、退出前结束调用、重启后继续走完，没有问题；退出太快、调用没结束，各自报出来', () => {
  assert.deepEqual(judgeShellPoint(SHELL_OK), []);
  assert.match(judgeShellPoint({ ...SHELL_OK, elapsedMs: 200 }).join('；'), /用了 200 毫秒/);
  assert.match(judgeShellPoint({ ...SHELL_OK, exitCode: 1, signal: 'SIGKILL' }).join('；'), /信号 SIGKILL/);
  assert.match(judgeShellPoint({ ...SHELL_OK, toolFailed: undefined }).join('；'), /tool\.call_failed/);
});

test('[1-8] 记录、点继续、对话一致、点停止、外壳被杀都没问题：整条通过', () => {
  const decided = decideRestartItem([], [], []);
  assert.equal(decided.status, 'pass');
  const notes = decided.notes.join('；');
  assert.match(notes, /记录那一半通过：五个时点（stream、gate、approval、ask、retry）/);
  assert.match(notes, /点“继续”那一半通过：界面用例 resume/);
  assert.match(notes, /task\.resume/);
  assert.match(notes, /参数只有 \{ rootTaskId \}/);
  assert.match(notes, /关闭重开后对话一致那一半通过：界面用例 restart/);
  assert.match(notes, /对话条目与关闭前一致/);
  assert.match(notes, /点“停止”再确认那一半通过：界面用例 restart/);
  assert.match(notes, /显示“已取消”/);
  assert.match(notes, /task\.cancelled/);
  assert.match(notes, /外壳被杀这一时点通过/);
  assert.match(notes, /tool\.call_failed（started、outcome=not_done、error\.kind=cancelled）/);
  assert.match(notes, /整条通过：五半都跑过/);
});

test('[1-8] 记录、点继续或对话一致、点停止有问题就报不通过，不拿另一半把整条留在没运行', () => {
  const journal = decideRestartItem(['时点“gate”：重启改了前面的东西'], [], []);
  assert.equal(journal.status, 'fail');
  assert.deepEqual(journal.notes, ['时点“gate”：重启改了前面的东西']);
  const resume = decideRestartItem([], ['界面用例 resume：退出码 1'], []);
  assert.equal(resume.status, 'fail');
  assert.deepEqual(resume.notes, ['界面用例 resume：退出码 1']);
  const display = decideRestartItem([], [], ['界面用例 restart：退出码 1']);
  assert.equal(display.status, 'fail');
  assert.deepEqual(display.notes, ['界面用例 restart：退出码 1']);
  const all = decideRestartItem(['记录有问题'], ['界面有问题'], ['对话不一致']);
  assert.equal(all.status, 'fail');
  assert.deepEqual(all.notes, ['记录有问题', '界面有问题', '对话不一致']);
});
