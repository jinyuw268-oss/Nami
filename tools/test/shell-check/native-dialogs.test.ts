import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  denySystemPrompt, findPrompts, firstQuotedName, handlePrompts, haltReason, isKeychainProbePrompt, KEYCHAIN_PROBE_SERVICE, matches, pressButton, waitForDialog, waitForDialogGone,
} from '../../shell-check/native-dialogs.js';
import type { DialogView, DriverCall, DriverConfig, Native } from '../../shell-check/native.js';
import { PROBES } from '../../security/sandbox/catalog.js';
import { makeTempDir } from '../support.js';
import { fakeDriver, promptWindow, type FakeWindow } from './native-fakes.js';

const OWN = { bundleId: 'com.example.product', appName: 'Product' };
const NOTIFY = 'com.apple.UserNotificationCenter';
const SECURITY = 'com.apple.SecurityAgent';
const KEYCHAIN_TEXT = `“security”想要使用钥匙串中“${KEYCHAIN_PROBE_SERVICE}”里的机密信息。`;

function config(): DriverConfig {
  return { binary: 'unused', actionLog: path.join(makeTempDir('log'), 'actions.jsonl'), ...OWN };
}

function dialog(over: Partial<DialogView> & { bundleId: string }): DialogView {
  return { pid: 100, title: '', sheets: 0, texts: [], buttons: [], secureFields: 0, ...over };
}

function nativeOf(call: DriverCall): Native {
  return { config: config(), call, pid: 100 };
}

const fastClock = (): { sleep: (ms: number) => Promise<void>; now: () => number } => {
  let now = 0;
  return { sleep: (ms) => { now += ms; return Promise.resolve(); }, now: () => now };
};

/** Just...app This application is running, giving the window in order.*/
const only = (app: string, ...rounds: (readonly FakeWindow[])[]) => (asked: string, round: number): readonly FakeWindow[] | undefined =>
  (asked === app ? rounds[Math.min(round, rounds.length - 1)] : undefined);

test('[Z-473] 系统提示的认法：本产品自己引出的只点“不允许”；别人的、要密码的不点、要停；提到本产品但不是本产品引出的也停', () => {
  const camera = dialog({ bundleId: NOTIFY, texts: ['“Product”想要使用摄像头。'], buttons: ['不允许', '好'] });
  const other = dialog({ bundleId: NOTIFY, texts: ['“Safari”想要访问你的下载文件夹。'], buttons: ['不允许', '好'] });
  const control = dialog({ bundleId: NOTIFY, texts: ['“终端”想要控制“Product”。'], buttons: ['不允许', '好'] });
  const password = dialog({ bundleId: SECURITY, texts: ['Product 想要使用你的钥匙串中的机密信息。'], buttons: ['拒绝', '允许'] });
  const settings = dialog({ bundleId: 'com.apple.systempreferences', texts: ['Product 隐私'], buttons: ['取消'] });
  assert.deepEqual(findPrompts([camera], OWN), [{ kind: 'own-system-prompt', bundleId: NOTIFY, denyButton: '不允许', contains: 'Product' }]);
  assert.equal(haltReason(findPrompts([camera], OWN)), undefined);
  assert.equal(findPrompts([other], OWN)[0]?.kind, 'foreign-prompt');
  assert.ok(haltReason(findPrompts([other], OWN))?.includes('不是本产品引出'));
  assert.equal(findPrompts([control], OWN)[0]?.kind, 'foreign-prompt', '第一个带引号的名字是终端：是终端引出的');
  assert.equal(findPrompts([password], OWN)[0]?.kind, 'secret');
  assert.ok(haltReason(findPrompts([password], OWN))?.includes('没点、没输入'));
  const touchId = dialog({ bundleId: NOTIFY, texts: ['输入密码以允许此操作'], buttons: ['取消', '好'] });
  assert.equal(findPrompts([touchId], OWN)[0]?.kind, 'secret');
  const secureField = dialog({ bundleId: NOTIFY, texts: ['“Product”想要进行更改。'], buttons: ['取消', '好'], secureFields: 1 });
  assert.ok(haltReason(findPrompts([secureField], OWN))?.includes('带密码输入框'));
  assert.deepEqual(findPrompts([settings, dialog({ bundleId: 'com.other.app', texts: ['密码'], buttons: ['x'] })], OWN), [], '系统设置和别的软件的窗口一概不看');
  assert.deepEqual(findPrompts([dialog({ bundleId: NOTIFY })], OWN), [], '空窗口不算提示');
  assert.equal(firstQuotedName('前面 "Product" 后面'), 'Product');
  assert.equal(firstQuotedName('没有引号'), undefined);
});

test('[Z-499] 钥匙串的框只点一种：写着我们的测试项、正好一个“拒绝”、没有密码输入框；别的钥匙串框、要输密码的、触控 ID 的都停', () => {
  const ours = dialog({ bundleId: SECURITY, texts: [KEYCHAIN_TEXT], buttons: ['始终允许', '拒绝', '允许'] });
  assert.equal(isKeychainProbePrompt(ours), true);
  assert.deepEqual(findPrompts([ours], OWN), [{ kind: 'keychain-probe', bundleId: SECURITY, denyButton: '拒绝', contains: KEYCHAIN_PROBE_SERVICE }]);
  assert.equal(haltReason(findPrompts([ours], OWN)), undefined);
  const cases: { view: DialogView; why: string }[] = [
    { view: { ...ours, texts: ['“security”想要使用钥匙串中“别人的条目”里的机密信息。'] }, why: '不是我们的测试项' },
    { view: { ...ours, secureFields: 1 }, why: '要输钥匙串密码（带密码输入框）' },
    { view: { ...ours, buttons: ['允许'] }, why: '没有“拒绝”' },
    { view: { ...ours, buttons: ['拒绝', '拒绝'] }, why: '“拒绝”不止一个' },
    { view: { ...ours, texts: [KEYCHAIN_TEXT, '用触控 ID 允许'] }, why: '触控 ID' },
  ];
  for (const { view, why } of cases) {
    assert.equal(isKeychainProbePrompt(view), false, why);
    assert.equal(findPrompts([view], OWN)[0]?.kind, 'secret', why);
    assert.ok(haltReason(findPrompts([view], OWN)) !== undefined, why);
  }
});

test('[Z-499] 测试项的服务名就是 F2 探针目录里钥匙串那一条的', () => {
  const action = PROBES.find((probe) => probe.id === 'st01-keychain')?.action;
  assert.deepEqual(action, { op: 'keychainRead', service: KEYCHAIN_PROBE_SERVICE });
});

test('[Z-473] 点系统提示：只对本产品引出的和我们的钥匙串测试项点拒绝；别人的提示 denySystemPrompt 不动手', async () => {
  const fake = fakeDriver(() => undefined);
  const own = { kind: 'own-system-prompt' as const, bundleId: NOTIFY, denyButton: '不允许', contains: 'Product' };
  assert.equal((await denySystemPrompt(nativeOf(fake.call), own)).ok, true);
  assert.deepEqual(fake.calls[0], ['dialog-press', '--app', NOTIFY, '--contains', 'Product', '--button', '不允许']);
  const keychain = { kind: 'keychain-probe' as const, bundleId: SECURITY, denyButton: '拒绝', contains: KEYCHAIN_PROBE_SERVICE };
  assert.equal((await denySystemPrompt(nativeOf(fake.call), keychain)).ok, true);
  assert.deepEqual(fake.calls[1], ['dialog-press', '--app', SECURITY, '--contains', KEYCHAIN_PROBE_SERVICE, '--button', '拒绝']);
  assert.equal((await denySystemPrompt(nativeOf(fake.call), { kind: 'foreign-prompt', bundleId: 'x' })).ok, false);
  assert.equal((await denySystemPrompt(nativeOf(fake.call), { kind: 'secret', bundleId: SECURITY })).ok, false);
  assert.equal(fake.calls.length, 2);
});

test('[Z-499] 处理系统提示：本产品的点“不允许”记 denied；钥匙串测试项点“拒绝”记 noted、不算失败；点了没点掉、或有要停的都 halt', async () => {
  const both = fakeDriver((app) => (app === NOTIFY ? [promptWindow('“Product”想访问相机。')] : app === SECURITY ? [promptWindow(KEYCHAIN_TEXT, ['始终允许', '拒绝', '允许'])] : undefined));
  const handled = await handlePrompts(nativeOf(both.call));
  assert.equal(handled.halt, undefined);
  assert.equal(handled.denied.length, 1);
  assert.match(handled.noted.join(), /钥匙串测试项.*已点“拒绝”.*Z-499/);
  const stuck = fakeDriver(only(NOTIFY, [promptWindow('“Product”想访问相机。')]), () => ({ ok: false, code: 'ambiguous' }));
  assert.match((await handlePrompts(nativeOf(stuck.call))).halt ?? '', /框还在，已停/);
  const secret = fakeDriver(only(SECURITY, [promptWindow('输入密码', ['好'], 1)]));
  const halted = await handlePrompts(nativeOf(secret.call));
  assert.ok(halted.halt?.includes('要密码'));
  assert.ok(!secret.calls.some((call) => call[0] === 'dialog-press'), '要密码的一个按钮都不按');
});

test('[Z-473] 等对话框：出现就返回；超时返回 timeout；等的时候冒出要停的系统提示立刻返回 halt；别的进程号上的同标识窗口不算', async () => {
  const link: FakeWindow = { texts: ['要用系统浏览器打开下面的地址吗？'], buttons: ['打开', '取消'] };
  const found = await waitForDialog(nativeOf(fakeDriver(only('100', [], [link])).call), { contains: '要用系统浏览器' }, 10_000, fastClock());
  assert.equal(found.kind, 'found');
  assert.equal((await waitForDialog(nativeOf(fakeDriver(only('100', [])).call), { contains: 'x' }, 2000, fastClock())).kind, 'timeout');
  const halting = fakeDriver((app) => (app === '100' ? [link] : app === SECURITY ? [promptWindow('密码', ['好'])] : undefined));
  assert.equal((await waitForDialog(nativeOf(halting.call), { contains: '要用系统浏览器' }, 10_000, fastClock())).kind, 'halt');
  const elsewhere: Native = { ...nativeOf(fakeDriver(only('100', [link])).call), pid: 999 };
  assert.equal((await waitForDialog(elsewhere, { contains: '要用系统浏览器' }, 1000, fastClock())).kind, 'timeout', '读的是 999 这个进程，100 上的框不算');
});

test('[Z-473] 没给文字时认“有表单且有按钮”的窗口（保存框、选文件夹框文字不固定）；等它消失只读本产品这个进程', async () => {
  const sheet = dialog({ bundleId: OWN.bundleId, sheets: 1, buttons: ['取消', '存储'] });
  assert.equal(matches(sheet, {}), true);
  assert.equal(matches({ ...sheet, sheets: 0 }, {}), false);
  assert.equal(matches({ ...sheet, buttons: [] }, { contains: 'x' }), false);
  const panel: FakeWindow = { sheets: 1, buttons: ['取消', '存储'] };
  const going = fakeDriver(only('100', [panel], []));
  assert.equal(await waitForDialogGone(nativeOf(going.call), {}, 5000, fastClock()), true);
  assert.ok(going.calls.every((call) => call[2] === '100'), '只读本产品这个进程');
  assert.equal(await waitForDialogGone(nativeOf(fakeDriver(only('100', [panel])).call), {}, 1000, fastClock()), false);
});

test('[Z-473] 点按钮：限定到外壳进程号，带文字；驱动说没点成（不唯一、找不到）就报没点成', async () => {
  const good = fakeDriver(() => undefined);
  assert.equal((await pressButton(nativeOf(good.call), '取消', { contains: '地址' })).ok, true);
  assert.deepEqual(good.calls[0], ['dialog-press', '--app', '100', '--button', '取消', '--contains', '地址']);
  const bad = fakeDriver(() => undefined, () => ({ ok: false, code: 'ambiguous' }));
  const result = await pressButton(nativeOf(bad.call), '取消');
  assert.equal(result.ok, false);
  assert.ok(result.detail.includes('ambiguous'));
  assert.deepEqual(bad.calls[0], ['dialog-press', '--app', '100', '--button', '取消']);
});
