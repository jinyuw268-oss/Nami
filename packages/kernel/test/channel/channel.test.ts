import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BOOT_TIMEOUT_MS, HELPER_UNSUPPORTED_ERROR, STDIN_CLOSED_EXIT_MS, STOP_DEFAULT_GRACE_MS, type OwnerConfirmRequest,
} from '@product/protocol';
import { BOOT, BOOT_SECRET, CODE, HELPER_SECRET, line, rig, settle } from './support.js';

test('[08 第 9.2 节] 桌面：第一行 boot 交出口令；块可以在任意位置断开', async () => {
  const { channel } = rig('desktop');
  const outcome = channel.awaitBoot();
  channel.feed(BOOT.slice(0, 20));
  channel.feed(BOOT.slice(20));
  assert.deepEqual(await outcome, { ok: true, bootSecret: BOOT_SECRET });
});

test('[08 第 9.2 节] 桌面：5 秒没有 boot、第一行不是 boot、输入先关了，都是 boot_secret_missing，之后的行不再处理', async () => {
  const slow = rig('desktop');
  const timeout = slow.channel.awaitBoot();
  await slow.clock.advance(BOOT_TIMEOUT_MS);
  assert.deepEqual(await timeout, { ok: false, failure: 'boot_secret_missing', reason: 'timeout' });

  const wrong = rig('desktop');
  const notBoot = wrong.channel.awaitBoot();
  wrong.channel.feed(`${line({ type: 'stop', reason: 'user' })}${line({ type: 'stop', reason: 'user' })}`);
  assert.deepEqual(await notBoot, { ok: false, failure: 'boot_secret_missing', reason: 'not_boot' });
  assert.deepEqual(wrong.stops, [], '口令关口失败后，同一块里的后续行不执行');

  const closed = rig('desktop');
  const early = closed.channel.awaitBoot();
  closed.channel.inputClosed();
  assert.deepEqual(await early, { ok: false, failure: 'boot_secret_missing', reason: 'input_closed' });
  await closed.clock.advance(STDIN_CLOSED_EXIT_MS * 2);
  assert.deepEqual(closed.stops, [], '没有口令就已经要退出了，不再另外请求停止');
});

test('[08 第 9.2 节] boot 同一块里带着后面的行：boot 之后的行照常处理', async () => {
  const { channel, stops } = rig('desktop');
  const outcome = channel.awaitBoot();
  channel.feed(`${BOOT}${line({ type: 'stop', reason: 'user', graceMs: 2000 })}`);
  assert.equal((await outcome).ok, true);
  assert.deepEqual(stops, [{ reason: 'user', graceMs: 2000 }]);
});

test('[08 第 9.2 节] mint_login_code：holder 缺省 window、ttlSec 缺省 60 秒；秒在这里换成毫秒再交给处理方，回 login_code', async () => {
  const { channel, mints, written } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  channel.feed(line({ type: 'mint_login_code', id: 1 }));
  channel.feed(line({ type: 'mint_login_code', id: 2, holder: 'shell', ttlSec: 30 }));
  await settle();
  assert.deepEqual(mints, [{ holder: 'window', ttlMs: 60_000 }, { holder: 'shell', ttlMs: 30_000 }]);
  const replies = written().filter((message) => message.type === 'login_code');
  assert.deepEqual(replies.map((message) => message.type === 'login_code' && [message.id, message.code]), [[1, CODE], [2, CODE]]);
});

test('[08 第 9.2 节] mint_login_code 的处理方失败：报告问题，不写回复，通道继续工作', async () => {
  const failure = new Error('签发失败');
  const { channel, problems, written, stops } = rig('desktop', { mint: () => Promise.reject(failure) });
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  channel.feed(line({ type: 'mint_login_code', id: 7 }));
  await settle();
  assert.deepEqual(problems, [{ kind: 'handler_failed', messageType: 'mint_login_code', error: failure }]);
  assert.deepEqual(written(), []);
  channel.feed(line({ type: 'stop', reason: 'user' }));
  assert.equal(stops.length, 1);
});

test('[08 第 9.5 节] stop：宽限期缺省 10 秒；只请求一次，之后的 stop 和输入关闭都不再重复', async () => {
  const { channel, stops, clock } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  channel.feed(line({ type: 'stop', reason: 'shell' }));
  channel.feed(line({ type: 'stop', reason: 'user', graceMs: 1 }));
  channel.inputClosed();
  await clock.advance(STDIN_CLOSED_EXIT_MS);
  assert.deepEqual(stops, [{ reason: 'shell', graceMs: STOP_DEFAULT_GRACE_MS }]);
});

test('[08 第 9.3 节] 桌面：输入关闭（外壳不在了）5 秒后按 shell 请求停止；差 1 毫秒不算', async () => {
  const { channel, stops, clock } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  channel.inputClosed();
  await clock.advance(STDIN_CLOSED_EXIT_MS - 1);
  assert.deepEqual(stops, []);
  await clock.advance(1);
  assert.deepEqual(stops, [{ reason: 'shell', graceMs: STOP_DEFAULT_GRACE_MS }]);
});

test('[08 第 9.2 节] 读不懂的行：报告问题（只有路径和说明，不含值），之后的行照常', async () => {
  const { channel, problems, stops } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  channel.feed('not json\n');
  channel.feed(`${JSON.stringify({ type: 'stop', reason: 'user', note: CODE })}\n`);
  channel.feed(line({ type: 'stop', reason: 'user' }));
  assert.equal(problems.length, 2);
  assert.ok(problems.every((problem) => problem.kind === 'invalid_line'));
  assert.ok(!JSON.stringify(problems).includes('FAKE-'), '问题里不复述原文');
  assert.equal(stops.length, 1);
});

test('[08 第 9.2 节] 一行太长：报告 line_too_long，丢掉这一行', async () => {
  const { channel, problems, stops } = rig('desktop', { maxLineChars: 200 });
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  channel.feed(`${'x'.repeat(500)}\n`);
  channel.feed(line({ type: 'stop', reason: 'user' }));
  assert.deepEqual(problems, [{ kind: 'line_too_long' }]);
  assert.equal(stops.length, 1);
});

test('[08 第 9.2 节] 不该出现的消息：第二个 boot；没有人等的 helper_started 报告 unknown_id', async () => {
  const { channel, problems } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  channel.feed(BOOT);
  channel.feed(line({ type: 'helper_started', id: 1, ok: true, pid: 5 }));
  assert.deepEqual(problems, [{ kind: 'unexpected_message', messageType: 'boot' }, { kind: 'unknown_id', messageType: 'helper_started' }]);
});

test('[08 第 9.2 节] 桌面：start_helper 经管道发出，helper_started 按序号交出结果；授权实验有结论前外壳回 unsupported', async () => {
  const { channel, written, problems } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  const outcome = channel.startHelper(52311, HELPER_SECRET);
  const request = written().find((message) => message.type === 'start_helper');
  assert.ok(request?.type === 'start_helper');
  assert.deepEqual({ ...request, id: 0 }, { type: 'start_helper', id: 0, port: 52311, secret: HELPER_SECRET });
  channel.feed(line({ type: 'helper_started', id: request.id, ok: false, error: HELPER_UNSUPPORTED_ERROR }));
  assert.deepEqual(await outcome, { kind: 'unsupported' });
  assert.deepEqual(problems, []);
});

test('[08 第 9.2 节] 单独运行：start_helper 不写管道，直接 unavailable', async () => {
  const { channel, written } = rig('standalone');
  assert.deepEqual(await channel.startHelper(52311, HELPER_SECRET), { kind: 'unavailable' });
  assert.deepEqual(written(), []);
});

test('[08 第 9.2 节] 输入关闭：等着的 start_helper 按 unavailable 结束，之后也 unavailable', async () => {
  const { channel } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  const waiting = channel.startHelper(52311, HELPER_SECRET);
  channel.inputClosed();
  assert.deepEqual(await waiting, { kind: 'unavailable' });
  assert.deepEqual(await channel.startHelper(52311, HELPER_SECRET), { kind: 'unavailable' });
});

test('[08 第 7.5 节] 桌面：外壳对 owner_confirm 回 busy，调用方拿到 busy（不是 declined）', async () => {
  const { channel, written } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  const outcome = channel.ownerConfirm({ title: '清空全部历史', body: [], level: 'highest' });
  const request = written().find((message): message is OwnerConfirmRequest => message.type === 'owner_confirm');
  assert.ok(request !== undefined);
  channel.feed(line({ type: 'owner_confirm_result', id: request.id, decision: 'busy' }));
  assert.deepEqual(await outcome, { kind: 'busy', confirmId: request.id });
});

test('[08 第 7.5 节] 桌面：owner_confirm 经管道发出，owner_confirm_result 回来结束等待；不认识的 id 报告问题', async () => {
  const { channel, written, problems } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  const outcome = channel.ownerConfirm({ title: '清空全部历史', body: ['不可恢复。'], level: 'highest' });
  const request = written().find((message): message is OwnerConfirmRequest => message.type === 'owner_confirm');
  assert.ok(request !== undefined);
  channel.feed(line({ type: 'owner_confirm_result', id: 'unknown', decision: 'confirmed' }));
  assert.deepEqual(problems, [{ kind: 'unknown_id', messageType: 'owner_confirm_result' }]);
  channel.feed(line({ type: 'owner_confirm_result', id: request.id, decision: 'declined' }));
  assert.deepEqual(await outcome, { kind: 'declined', confirmId: request.id });
});

test('[08 第 6.4 节] 桌面：pick_folder 经管道发出，folder_picked 回来交出路径；不认识的序号报告问题', async () => {
  const { channel, written, problems } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  const outcome = channel.pickFolder('workspace', false);
  const request = written().find((message) => message.type === 'pick_folder');
  assert.ok(request?.type === 'pick_folder');
  channel.feed(line({ type: 'folder_picked', id: request.id + 100, paths: null }));
  assert.deepEqual(problems, [{ kind: 'unknown_id', messageType: 'folder_picked' }]);
  channel.feed(line({ type: 'folder_picked', id: request.id, paths: ['work-folder'] }));
  assert.deepEqual(await outcome, { kind: 'picked', paths: ['work-folder'] });
});

test('[Z-464] 迟到或重复的回话：忽略，只报告一个标了 late 的问题；从没发过的序号照旧报 unknown_id（不带 late）', async () => {
  const { channel, written, problems, clock } = rig('desktop');
  const boot = channel.awaitBoot();
  channel.feed(BOOT);
  await boot;
  const confirm = channel.ownerConfirm({ title: 't', body: [], level: 'high' });
  const pick = channel.pickFolder('workspace', false);
  const helper = channel.startHelper(52311, HELPER_SECRET);
  const sent = written();
  const request = sent.find((message): message is OwnerConfirmRequest => message.type === 'owner_confirm');
  const pickRequest = sent.find((message) => message.type === 'pick_folder');
  const helperRequest = sent.find((message) => message.type === 'start_helper');
  assert.ok(request !== undefined && pickRequest?.type === 'pick_folder' && helperRequest?.type === 'start_helper');
  channel.feed(line({ type: 'owner_confirm_result', id: request.id, decision: 'confirmed' }));
  channel.feed(line({ type: 'helper_started', id: helperRequest.id, ok: false, error: HELPER_UNSUPPORTED_ERROR }));
  await clock.advance(300_000);
  assert.deepEqual(await Promise.all([confirm, pick, helper]), [{ kind: 'confirmed', confirmId: request.id }, { kind: 'cancelled' }, { kind: 'unsupported' }]);
  assert.deepEqual(problems, []);
  channel.feed(line({ type: 'owner_confirm_result', id: request.id, decision: 'confirmed' }));
  channel.feed(line({ type: 'folder_picked', id: pickRequest.id, paths: ['late-folder'] }));
  channel.feed(line({ type: 'helper_started', id: helperRequest.id, ok: true }));
  channel.feed(line({ type: 'owner_confirm_result', id: 'never-issued', decision: 'confirmed' }));
  channel.feed(line({ type: 'folder_picked', id: pickRequest.id + 100, paths: null }));
  assert.deepEqual(problems, [
    { kind: 'unknown_id', messageType: 'owner_confirm_result', late: true },
    { kind: 'unknown_id', messageType: 'folder_picked', late: true },
    { kind: 'unknown_id', messageType: 'helper_started', late: true },
    { kind: 'unknown_id', messageType: 'owner_confirm_result' },
    { kind: 'unknown_id', messageType: 'folder_picked' },
  ]);
  assert.ok(!JSON.stringify(problems).includes('late-folder'), '问题里不写路径');
});
