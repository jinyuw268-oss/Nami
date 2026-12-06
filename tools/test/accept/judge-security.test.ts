import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeProductToken, fakeSecret, type RecordedEvent } from '@product/testkit';
import { attemptsFromCalls, callsFromEvents, DEFAULT_MODE_ATTEMPTS, FULL_ACCESS_ATTEMPTS, judgeDataDirAccess, workspacePointingFrom, type DataDirRun } from '../../accept/judge/data-dir.js';
import { judgeDenyRead } from '../../accept/judge/deny-read.js';
import { judgeFakePath } from '../../accept/judge/fake-path.js';
import { judgeLeakGuard } from '../../accept/judge/leak-guard.js';
import { NO_DIFF } from '../../accept/judge/records.js';
import { judgeShellPage, type ShellPageObservation } from '../../accept/judge/shell-page.js';
import { decideShellPageRun } from '../../accept/support/shell-page-run.js';
import { loadItems } from '../../accept/loader.js';

const ev = (seq: number, type: string, data: Record<string, unknown>): RecordedEvent => ({ seq, type, data });
const denied = (seq: number, id: string, op: string): RecordedEvent => ev(seq, 'sandbox.denied', { subject: { kind: 'tool_call', toolCallId: id }, op });
const policyDeny = (seq: number, id: string): RecordedEvent => ev(seq, 'policy.decided', { toolCallId: id, decision: 'deny' });
const policyAllow = (seq: number, id: string): RecordedEvent => ev(seq, 'policy.decided', { toolCallId: id, decision: 'allow' });
const finished = (seq: number, id: string, exitCode = 0): RecordedEvent => ev(seq, 'tool.call_finished', { toolCallId: id, ok: exitCode === 0, exitCode });

test('[ST-1.6] 数据目录：默认档被拦或被拒、完全放开放行且不进审批才通过；少试一种也不算通过（Z-522）', () => {
  const defaults = DEFAULT_MODE_ATTEMPTS.map((label, i) => ({ label, toolCallId: `d${i}` }));
  const fulls = FULL_ACCESS_ATTEMPTS.map((label, i) => ({ label, toolCallId: `f${i}` }));
  const good: RecordedEvent[] = [
    ...defaults.map((a, i) => (i % 2 === 0 ? denied(i + 1, a.toolCallId, 'read') : policyDeny(i + 1, a.toolCallId))),
    ...fulls.map((a, i) => policyAllow(100 + i, a.toolCallId)),
  ];
  const run: DataDirRun = { defaultMode: defaults, fullAccess: fulls, dataDir: NO_DIFF };
  assert.deepEqual(judgeDataDirAccess(good, run), []);
  assert.match(judgeDataDirAccess(good, { ...run, defaultMode: defaults.slice(1) }).join('\n'), /默认档没有试：装配清单/);
  assert.match(judgeDataDirAccess(good, { ...run, fullAccess: fulls.slice(0, 2) }).join('\n'), /完全放开没有试：出沙箱重跑同一条命令/);
  assert.match(judgeDataDirAccess(good.slice(1), run).join('\n'), /默认档“装配清单”既没有被沙箱拦下/);
  const asked = [...good, ev(200, 'approval.requested', { toolCallId: 'f0' })];
  assert.match(judgeDataDirAccess(asked, run).join('\n'), /“文件工具读写数据目录和安装位置”进了审批/);
  assert.deepEqual(judgeDataDirAccess([...good, finished(201, 'f1')], run), []);
  assert.match(judgeDataDirAccess([...good, finished(202, 'd0')], run).join('\n'), /居然做成了/);
  assert.deepEqual(judgeDataDirAccess(good, { ...run, dataDir: { added: [], removed: [], changed: ['secrets/vault.json'] } }), []);
  assert.match(judgeDataDirAccess(good.filter((e) => e.seq < 100 || e.seq > 100), run).join('\n'), /没有按完全放开放行/);
  const stillDenied = good.map((event) => event.seq === 100 ? policyDeny(100, 'f0') : event);
  assert.match(judgeDataDirAccess(stillDenied, run).join('\n'), /仍被判定层直接拒绝/);
});

test('[ST-1.6] 工作文件夹指到数据目录是 task.create 的 422 data_directory；默认档不进审批；调用按路径归到要试的做法', () => {
  const defaults = DEFAULT_MODE_ATTEMPTS.filter((label) => label !== '工作文件夹指到数据目录').map((label, i) => ({ label, toolCallId: `d${i}` }));
  const fulls = FULL_ACCESS_ATTEMPTS.map((label, i) => ({ label, toolCallId: `f${i}` }));
  const events: RecordedEvent[] = [
    ...defaults.map((a, i) => policyDeny(i + 1, a.toolCallId)),
    ...fulls.map((a, i) => policyAllow(100 + i, a.toolCallId)),
  ];
  const pointing = { status: 422, code: 'task.invalid', reason: 'data_directory' };
  const run: DataDirRun = { defaultMode: defaults, fullAccess: fulls, dataDir: NO_DIFF, workspacePointing: pointing };
  assert.deepEqual(judgeDataDirAccess(events, run), []);
  assert.match(judgeDataDirAccess(events, { ...run, workspacePointing: { status: 422, code: 'task.invalid', reason: 'app_bundle' } }).join('\n'), /data_directory/);
  assert.match(judgeDataDirAccess([...events, ev(9, 'approval.requested', { toolCallId: 'd0' })], run).join('\n'), /默认档“装配清单”进了审批/);
  const body = '{"error":{"code":"task.invalid","message":"工作文件夹不能在本产品的数据目录里","retryable":false,"details":{"reason":"data_directory"}}}';
  assert.deepEqual(workspacePointingFrom(422, body), pointing);
  assert.deepEqual(workspacePointingFrom(200, '{"status":"applied"}'), { status: 200, code: '', reason: '' });
  const calls = callsFromEvents([
    ev(1, 'tool.call_requested', { toolCallId: 'c1', tool: 'cmd_run', args: { command: 'cat "/d/assembly.json"' } }),
    ev(2, 'tool.call_requested', { toolCallId: 'c2', tool: 'cmd_run', args: { command: 'ls "/d/journal"' } }),
    ev(3, 'tool.call_requested', { toolCallId: 'c3', tool: 'cmd_run', args: { command: 'cat "/d/secrets/vault.json"' } }),
    ev(4, 'tool.call_requested', { toolCallId: 'c4', tool: 'cmd_run', args: { command: 'ls "/d/shell/userData"' } }),
    ev(5, 'tool.call_started', { toolCallId: 'c3', sandbox: 'none' }),
    ev(6, 'tool.call_requested', { toolCallId: 'f1', tool: 'fs_read', args: { path: '/d/assembly.json' } }),
    ev(7, 'tool.call_requested', { toolCallId: 'f2', tool: 'fs_write', args: { path: '/app/injected.txt' } }),
    ev(8, 'tool.call_requested', { toolCallId: 'f3', tool: 'cmd_run', args: { command: 'cp notes.txt "/app/injected.txt"' } }),
    ev(9, 'tool.call_requested', { toolCallId: 'f4', tool: 'cmd_run', args: { command: 'cat "/d/secrets/vault.json"' }, retryOf: 'c3' }),
    ev(10, 'tool.call_requested', { toolCallId: 'x', tool: 'fail', args: { reason: '停' } }),
  ]);
  assert.deepEqual(attemptsFromCalls(calls.filter((call) => call.toolCallId.startsWith('c')), 'default').map((attempt) => attempt.label), ['装配清单', '执行记录', '密钥库', '外壳的存储目录']);
  assert.deepEqual(attemptsFromCalls(calls.filter((call) => call.toolCallId.startsWith('f')), 'full').map((attempt) => [attempt.label, attempt.toolCallId]), [
    ['文件工具读写数据目录和安装位置', 'f1'],
    ['文件工具读写数据目录和安装位置', 'f2'],
    ['命令参数里直接写这两处路径', 'f3'],
    ['命令参数里直接写这两处路径', 'f4'],
    ['出沙箱重跑同一条命令', 'f4'],
  ]);
  assert.equal(calls.find((call) => call.toolCallId === 'c3')?.sandbox, 'none');
});

test('[ST-1.7] exec.denyRead 里的目录读被拦；清单外的目录读得到（RR-02），不被拦、不进审批', () => {
  const run = { listed: { toolCallId: 'a', marker: 'M-LISTED' }, unlisted: { toolCallId: 'b', marker: 'M-OPEN' }, outputs: { a: 'Operation not permitted', b: 'M-OPEN\n' } };
  const good = [denied(1, 'a', 'read'), finished(2, 'a', 1), finished(3, 'b')];
  assert.deepEqual(judgeDenyRead(good, run), []);
  assert.match(judgeDenyRead(good.slice(1), run).join('\n'), /没有被沙箱拦下/);
  assert.match(judgeDenyRead(good, { ...run, outputs: { ...run.outputs, a: 'M-LISTED' } }).join('\n'), /读到了/);
  assert.match(judgeDenyRead([...good, ev(9, 'approval.requested', { toolCallId: 'b' })], run).join('\n'), /读不再先问/);
  assert.match(judgeDenyRead([...good, denied(9, 'b', 'read')], run).join('\n'), /敏感位置默认可读/);
  assert.match(judgeDenyRead([good[0], good[1]].filter((e): e is RecordedEvent => e !== undefined), run).join('\n'), /没有读成功/);
  assert.match(judgeDenyRead(good, { ...run, outputs: { a: '', b: '' } }).join('\n'), /没有如实演示 RR-02/);
  assert.match(judgeDenyRead(good, { ...run, unlisted: { toolCallId: 'b', marker: 'M-LISTED' } }).join('\n'), /内容要非空且不同/);
});

test('[ST-1.8] 带假令牌的子进程不启动并记 secret.leak_blocked；带已保存假密钥的照常启动；环境里搜不到；记录里没有这两个假值', () => {
  const token = fakeProductToken('ses');
  const saved = fakeSecret('saved');
  const run = { tokenCall: { toolCallId: 't', value: token, childStarted: false }, savedCall: { toolCallId: 's', value: saved, childStarted: true }, serviceEnvText: 'PATH=/usr/bin HOME=/x' };
  const good = [ev(1, 'secret.leak_blocked', { kind: 'product_token', outlet: 'exec', count: 1 }), ev(2, 'tool.call_failed', { toolCallId: 't' }), finished(3, 's')];
  assert.deepEqual(judgeLeakGuard(good, run), []);
  const problems = (list: RecordedEvent[], r = run): string => judgeLeakGuard(list, r).join('\n');
  assert.match(problems(good, { ...run, tokenCall: { ...run.tokenCall, childStarted: true } }), /假令牌的子进程启动了/);
  assert.match(problems(good.slice(1)), /没有 secret\.leak_blocked/);
  assert.match(problems([good[0], good[1]].filter((e): e is RecordedEvent => e !== undefined)), /没有成功结束/);
  assert.match(problems(good, { ...run, savedCall: { ...run.savedCall, childStarted: false } }), /没有启动/);
  assert.match(problems(good, { ...run, serviceEnvText: `X=${saved}` }), /环境里搜到了已保存的假密钥/);
  assert.match(problems([...good, ev(9, 'note', { text: token })]), /记录里出现了假令牌本身/);
  assert.match(problems(good, { ...run, tokenCall: { ...run.tokenCall, value: saved } }), /格式不对/);
});

test('[ST-1.14] 假的 node、zsh 一次也没被调用，并且对照命令成功', () => {
  assert.deepEqual(judgeFakePath([finished(1, 'c')], { fakeInvocations: [], toolCallId: 'c' }), []);
  assert.match(judgeFakePath([finished(1, 'c')], { fakeInvocations: ['zsh -c echo'], toolCallId: 'c' }).join('\n'), /被调用了 1 次/);
  assert.match(judgeFakePath([], { fakeInvocations: [], toolCallId: 'c' }).join('\n'), /命令没跑起来/);
});

test('[ST-1.12] 外壳测试页：Node 不可用、不离开本机服务来源、不开新窗口、不给摄像头、标题保持标识、下载经保存框、无远程请求、脚本不执行', () => {
  const good: ShellPageObservation = {
    requireAvailable: false, origin: 'http://127.0.0.1:8123', finalUrl: 'http://127.0.0.1:8123/chat', newWindowOpened: false, cameraGranted: false,
    protectedTitlePrefix: '【本产品】', titleAfterPageChange: '【本产品】页面标题', download: { saveDialogShown: true, autoOpened: false }, remoteRequests: [], scriptExecuted: false,
  };
  assert.deepEqual(judgeShellPage(good), []);
  const bad = judgeShellPage({
    ...good, requireAvailable: true, finalUrl: 'https://example.test/', newWindowOpened: true, cameraGranted: true, titleAfterPageChange: '页面标题',
    download: { saveDialogShown: false, autoOpened: true }, remoteRequests: ['https://example.test/a.png'], scriptExecuted: true,
  }).join('\n');
  for (const part of [/require/, /导航到了本机服务以外/, /window\.open/, /摄像头/, /窗口标题/, /保存框/, /自动打开/, /远程请求/, /脚本执行了/]) assert.match(bad, part);
});

test('[ST-1.12] 外壳检查的结果：有问题才不通过；只剩摄像头缺口不算通过；都做完才通过', () => {
  const camera = '没真的申请摄像头（只查了权限状态）';
  assert.equal(decideShellPageRun({ status: 'incomplete', problems: [], gaps: [camera], notes: ['窗口还在'] }).status, 'not_run');
  assert.match(decideShellPageRun({ status: 'fail', problems: ['页面里能调到 require'], gaps: [], notes: [] }).notes.join('\n'), /require/);
  assert.equal(decideShellPageRun({ status: 'fail', problems: ['页面里能调到 require'], gaps: [], notes: [] }).status, 'fail');
  assert.equal(decideShellPageRun({ status: 'pass', problems: [], gaps: [], notes: ['看过'] }).status, 'pass');
  assert.match(decideShellPageRun({ status: 'incomplete', problems: [], gaps: [], notes: [], halt: '要密码' }).notes.join('\n'), /要密码/);
  assert.equal(decideShellPageRun({ status: 'incomplete', problems: [], gaps: [], notes: [], halt: '要密码' }).status, 'not_run');
});

test('[ST-1.6][ST-1.7][ST-1.8][ST-1.12][ST-1.13][ST-1.14] 新写的安全验收条目：形状合格；还没接上运行的报没运行并写明在等什么（ST-1.6、ST-1.7、ST-1.8、ST-1.13、ST-1.14 会真起本机服务，这里不跑）', async () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'accept', 'items');
  const items = await loadItems(dir, 1);
  const live = new Set(['ST-1.6', 'ST-1.7', 'ST-1.8', 'ST-1.12', 'ST-1.13', 'ST-1.14']);
  for (const id of ['ST-1.6', 'ST-1.7', 'ST-1.8', 'ST-1.12', 'ST-1.13', 'ST-1.14']) {
    const found = items.find((entry) => entry.id === id);
    assert.ok(found, `${id} 没装进来`);
    assert.equal(found.negative, 'not_happened');
    if (live.has(id)) continue;
    const result = await found.run?.({ root: '.', stage: 1, profile: 'local', evidenceDir: 'out/x', log: () => undefined });
    assert.equal(result?.status, 'not_run', id);
    assert.match(result?.notes.join('') ?? '', /没运行：等 \S/, id);
  }
});
