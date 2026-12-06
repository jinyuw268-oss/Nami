import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OWNER_CONFIRM_TTL_MS, type OwnerConfirmRequest, type RunMode, type ServiceToShell } from '@product/protocol';
import { FakeClock } from '@product/testkit';
import { shape } from './support.js';
import { Dialogs, type ConfirmOutcome, type OwnerConfirmAsk, type PickOutcome } from '../../src/channel/dialogs.js';

const ASK: OwnerConfirmAsk = { title: '清空全部历史', body: ['会删除全部任务记录。', '如果你刚才没有在桌面窗口里发起这个操作，请点取消。'], level: 'highest' };

interface Rig { dialogs: Dialogs; clock: FakeClock; sent: ServiceToShell[]; notices: string[] }

function rig(mode: RunMode, hasTerminal = true): Rig {
  const clock = new FakeClock();
  const sent: ServiceToShell[] = [];
  const notices: string[] = [];
  const dialogs = new Dialogs({ mode, clock, send: (message) => sent.push(message), notice: (text) => notices.push(text), hasTerminal });
  return { dialogs, clock, sent, notices };
}

function track<T>(promise: Promise<T>): { value: () => T | undefined } {
  let result: T | undefined;
  // void: result in result Read by the test; these promise No, no, no. It's a flaw. Make it an unprocessed rejection.
  void promise.then((value) => {
    result = value;
  });
  return { value: () => result };
}

const requestOf = (sent: ServiceToShell[]): OwnerConfirmRequest => {
  const found = sent.find((message): message is OwnerConfirmRequest => message.type === 'owner_confirm');
  assert.ok(found !== undefined, '应该发出了 owner_confirm');
  return found;
};

test('[08 第 7.5 节] 桌面：owner_confirm 带标题、正文、级别、5 分钟后到期；外壳回 confirmed 就是 confirmed', async () => {
  const { dialogs, clock, sent } = rig('desktop');
  const outcome = track(dialogs.ownerConfirm(ASK));
  const request = requestOf(sent);
  assert.deepEqual({ ...request, id: 'x' }, { type: 'owner_confirm', id: 'x', title: ASK.title, body: ASK.body, level: 'highest', expiresAt: clock.now() + OWNER_CONFIRM_TTL_MS });
  assert.equal(dialogs.onOwnerConfirmResult({ type: 'owner_confirm_result', id: request.id, decision: 'confirmed' }), true);
  await Promise.resolve();
  assert.deepEqual(outcome.value(), { kind: 'confirmed', confirmId: request.id } satisfies ConfirmOutcome);
});

test('[Z-455] confirmId 就是请求的 id：四种结果都一样；每次请求的 id 都不同，换一次启动也不重复', async () => {
  for (const decision of ['confirmed', 'declined', 'expired', 'busy'] as const) {
    const { dialogs, sent } = rig('desktop');
    const outcome = track(dialogs.ownerConfirm(ASK));
    const request = requestOf(sent);
    dialogs.onOwnerConfirmResult({ type: 'owner_confirm_result', id: request.id, decision });
    await Promise.resolve();
    assert.deepEqual(outcome.value(), { kind: decision, confirmId: request.id }, decision);
  }
  const first = rig('desktop');
  track(first.dialogs.ownerConfirm(ASK));
  const firstId = requestOf(first.sent).id;
  first.dialogs.onOwnerConfirmResult({ type: 'owner_confirm_result', id: firstId, decision: 'declined' });
  track(first.dialogs.ownerConfirm(ASK));
  const ids = first.sent.filter((message): message is OwnerConfirmRequest => message.type === 'owner_confirm').map((message) => message.id);
  // Restart: new timer, serial number from the top, but different creation times.
  const clock = new FakeClock();
  await clock.advance(5);
  const sent: ServiceToShell[] = [];
  const restarted = new Dialogs({ mode: 'desktop', clock, send: (message) => sent.push(message), notice: () => undefined, hasTerminal: true });
  track(restarted.ownerConfirm(ASK));
  ids.push(requestOf(sent).id);
  assert.equal(new Set(ids).size, 3, ids.join(' '));
  assert.ok(ids.every((id) => id.length >= 1 && id.length <= 128));
});

test('[08 第 7.5 节] 桌面：declined 与 expired 原样交出；确认结束后计时取消', async () => {
  for (const decision of ['declined', 'expired'] as const) {
    const { dialogs, clock, sent } = rig('desktop');
    const outcome = track(dialogs.ownerConfirm(ASK));
    dialogs.onOwnerConfirmResult({ type: 'owner_confirm_result', id: requestOf(sent).id, decision });
    await Promise.resolve();
    assert.deepEqual(outcome.value(), { kind: decision, confirmId: requestOf(sent).id });
    assert.equal(clock.pending(), 0);
  }
});

test('[08 第 7.5 节] 外壳回 busy（它那边已经有对话框开着）：交出 busy，计时取消，之后还能再问；不是 declined', async () => {
  const { dialogs, clock, sent } = rig('desktop');
  const outcome = track(dialogs.ownerConfirm(ASK));
  assert.equal(dialogs.onOwnerConfirmResult({ type: 'owner_confirm_result', id: requestOf(sent).id, decision: 'busy' }), true);
  await Promise.resolve();
  assert.deepEqual(outcome.value(), { kind: 'busy', confirmId: requestOf(sent).id } satisfies ConfirmOutcome);
  assert.equal(clock.pending(), 0);
  track(dialogs.ownerConfirm(ASK));
  assert.equal(sent.filter((message) => message.type === 'owner_confirm').length, 2);
});

test('[08 第 7.5 节] 同一时间最多一个等待中的确认：第二个立即 busy，不发第二条消息', async () => {
  const { dialogs, sent } = rig('desktop');
  const first = track(dialogs.ownerConfirm(ASK));
  const second = await dialogs.ownerConfirm(ASK);
  assert.equal(second.kind, 'busy');
  assert.ok(second.confirmId !== undefined && second.confirmId.length > 0, '没弹出框的 busy 也有标识，由本机服务自己编');
  assert.notEqual(second.confirmId, requestOf(sent).id, '不是在等的那一个的标识');
  assert.equal(sent.filter((message) => message.type === 'owner_confirm').length, 1);
  assert.equal(first.value(), undefined);
});

test('[08 第 7.5 节] 上一个结束后可以再问，id 不重复', async () => {
  const { dialogs, sent } = rig('desktop');
  const first = track(dialogs.ownerConfirm(ASK));
  const firstId = requestOf(sent).id;
  dialogs.onOwnerConfirmResult({ type: 'owner_confirm_result', id: firstId, decision: 'declined' });
  await Promise.resolve();
  assert.deepEqual(first.value(), { kind: 'declined', confirmId: firstId });
  track(dialogs.ownerConfirm(ASK));
  const ids = sent.filter((message): message is OwnerConfirmRequest => message.type === 'owner_confirm').map((message) => message.id);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
});

test('[08 第 7.5 节] 到期没人回答：自己按 expired 处理（外壳没回时的兜底）；差 1 毫秒不算', async () => {
  const { dialogs, clock, sent } = rig('desktop');
  const outcome = track(dialogs.ownerConfirm({ ...ASK, ttlMs: 1000 }));
  await clock.advance(999);
  assert.equal(outcome.value(), undefined);
  await clock.advance(1);
  assert.deepEqual(outcome.value(), { kind: 'expired', confirmId: requestOf(sent).id });
  assert.equal(dialogs.onOwnerConfirmResult({ type: 'owner_confirm_result', id: requestOf(sent).id, decision: 'confirmed' }), false);
});

test('[08 第 7.5 节] 不认识的 id、已经结束的 id 的结果被忽略并告知调用方', () => {
  const { dialogs } = rig('desktop');
  assert.equal(dialogs.onOwnerConfirmResult({ type: 'owner_confirm_result', id: 'nope', decision: 'confirmed' }), false);
  assert.equal(dialogs.onFolderPicked({ type: 'folder_picked', id: 99, paths: null }), false);
});

test('[08 第 9.3 节] 桌面：输入已关闭（外壳不在了）：新的确认 unavailable；等着的确认按 declined 结束', async () => {
  const { dialogs, sent } = rig('desktop');
  const waiting = track(dialogs.ownerConfirm(ASK));
  dialogs.inputClosed();
  await Promise.resolve();
  assert.deepEqual(waiting.value(), { kind: 'declined', confirmId: requestOf(sent).id });
  assert.deepEqual(shape(await dialogs.ownerConfirm(ASK)), { kind: 'unavailable', hasId: true });
  assert.equal(sent.filter((message) => message.type === 'owner_confirm').length, 1);
});

test('[08 第 7.5 节] 单独运行有终端：把标题和正文打印出来，提示输入“确认”，输入“确认”才算确认', async () => {
  const { dialogs, sent, notices } = rig('standalone');
  const outcome = track(dialogs.ownerConfirm(ASK));
  assert.equal(sent.length, 0, '单独运行不写管道');
  const printed = notices.join('\n');
  for (const text of [ASK.title, ...ASK.body, '“确认”']) assert.ok(printed.includes(text), text);
  assert.equal(dialogs.onTerminalLine('确认'), true);
  await Promise.resolve();
  assert.deepEqual(shape(outcome.value()), { kind: 'confirmed', hasId: true });
});

test('[08 第 7.5 节] 单独运行：只有“确认”两个字算确认，别的内容（含旧的操作名、yes、多写几个字）都算取消', async () => {
  for (const answer of ['清空全部历史', 'yes', 'y', '确认吗', '确 认', '']) {
    const { dialogs } = rig('standalone');
    const outcome = track(dialogs.ownerConfirm(ASK));
    assert.equal(dialogs.onTerminalLine(answer), true, answer);
    await Promise.resolve();
    assert.deepEqual(shape(outcome.value()), { kind: 'declined', hasId: true }, answer);
  }
});

test('[08 第 9.4 节] 单独运行：输入别的内容算拒绝；没有等待中的确认时终端行不归这里', async () => {
  const { dialogs } = rig('standalone');
  assert.equal(dialogs.onTerminalLine('login'), false);
  const outcome = track(dialogs.ownerConfirm(ASK));
  assert.equal(dialogs.onTerminalLine('login'), true, '等着确认时，任何一行都是答案');
  await Promise.resolve();
  assert.deepEqual(shape(outcome.value()), { kind: 'declined', hasId: true });
});

test('[08 第 9.4 节] 单独运行：到期按 expired；没有终端回 unavailable，什么也不打印', async () => {
  const withTerminal = rig('standalone');
  const outcome = track(withTerminal.dialogs.ownerConfirm({ ...ASK, ttlMs: 500 }));
  await withTerminal.clock.advance(500);
  assert.deepEqual(shape(outcome.value()), { kind: 'expired', hasId: true });
  const without = rig('standalone', false);
  assert.deepEqual(shape(await without.dialogs.ownerConfirm(ASK)), { kind: 'unavailable', hasId: true });
  assert.deepEqual(without.notices, []);
});

test('[08 第 6.4 节] 桌面：pick_folder 带序号、用途、是否多选；folder_picked 按序号交出路径或取消；序号只认一次', async () => {
  const { dialogs, sent } = rig('desktop');
  const picked = track(dialogs.pickFolder('workspace', true));
  const first = sent.find((message) => message.type === 'pick_folder');
  assert.ok(first?.type === 'pick_folder');
  assert.deepEqual({ ...first, id: 0 }, { type: 'pick_folder', id: 0, purpose: 'workspace', multiple: true });
  assert.equal(dialogs.onFolderPicked({ type: 'folder_picked', id: first.id, paths: ['a', 'b'] }), true);
  await Promise.resolve();
  assert.deepEqual(picked.value(), { kind: 'picked', paths: ['a', 'b'] } satisfies PickOutcome);
  assert.equal(dialogs.onFolderPicked({ type: 'folder_picked', id: first.id, paths: ['a'] }), false, '同一个序号只认一次');
  const cancelled = track(dialogs.pickFolder('scratch', false));
  const second = sent.filter((message) => message.type === 'pick_folder')[1];
  assert.ok(second?.type === 'pick_folder');
  assert.notEqual(first.id, second.id);
  dialogs.onFolderPicked({ type: 'folder_picked', id: second.id, paths: null });
  await Promise.resolve();
  assert.deepEqual(cancelled.value(), { kind: 'cancelled' } satisfies PickOutcome);
});

test('[08 第 9.4 节] pick_folder：单独运行、输入已关闭都 unavailable；输入关闭时等着的按 unavailable 结束', async () => {
  const standalone = rig('standalone');
  assert.deepEqual(await standalone.dialogs.pickFolder('workspace', false), { kind: 'unavailable' });
  assert.equal(standalone.sent.length, 0);
  const { dialogs } = rig('desktop');
  const waiting = track(dialogs.pickFolder('workspace', false));
  dialogs.inputClosed();
  await Promise.resolve();
  assert.deepEqual(waiting.value(), { kind: 'unavailable' });
  assert.deepEqual(await dialogs.pickFolder('workspace', false), { kind: 'unavailable' });
});
