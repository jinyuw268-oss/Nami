import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DRIVER_COMMANDS, makeDriverCall, parseDriverOutput, parseFindWindows, parseStatus, preflight, PROMPT_SOURCES, readAppIdentity, readBundleId, readWindows, windowSources,
  type DriverCall, type DriverConfig,
} from '../../shell-check/native.js';
import { systemPrograms } from '../../shell-check/programs.js';
import { makeTempDir } from '../support.js';
import { findReply, fakeDriver, promptWindow } from './native-fakes.js';

const OWN = { bundleId: 'com.example.product', appName: 'Product' };

function config(binary = 'unused'): DriverConfig {
  return { binary, actionLog: path.join(makeTempDir('log'), 'actions.jsonl'), ...OWN };
}

/** Hypothetical drive: Reply in order of number of calls, recording the parameters for each call.*/
function scripted(replies: readonly Record<string, unknown>[]): { call: DriverCall; calls: string[][] } {
  const calls: string[][] = [];
  let index = 0;
  const call: DriverCall = (args) => {
    calls.push([...args]);
    const json = replies[Math.min(index, replies.length - 1)] ?? {};
    index += 1;
    return Promise.resolve({ code: json['ok'] === false ? 2 : 0, json });
  };
  return { call, calls };
}

test('[Z-502] 驱动的命令只有四条，都是只读或辅助功能的“按下”；合成点击的 click、读别的软件窗口的 dialogs 等一律拒绝；--allow-app 之类不许调用方自带', async () => {
  assert.deepEqual([...DRIVER_COMMANDS].sort(), ['dialog-press', 'find', 'press', 'status']);
  const call = makeDriverCall(config());
  for (const command of ['click', 'dialogs', 'privacy', 'privacy-open', 'capture-window', 'ax-enable', 'select-row', 'tree', 'hit', 'windows', 'attrs']) {
    await assert.rejects(call([command]), /不在白名单/, command);
  }
  for (const flag of ['--allow-app', '--ignore-user', '--allow-screencapture']) await assert.rejects(call(['find', flag, 'x']), /统一决定/, flag);
});

test('[Z-473] 真调驱动：带 --allow-app 本产品标识、动作日志在 out/ 下；多行缩进的 JSON 能读；没输出报错', async () => {
  const dir = makeTempDir('fake-driver');
  const fake = path.join(dir, 'driver.sh');
  fs.writeFileSync(fake, '#!/bin/sh\necho "{"\necho "  \\"ok\\" : true,"\necho "  \\"args\\" : \\"$*\\","\necho "  \\"log\\" : \\"$ONSITE_DRIVER_LOG\\""\necho "}"\n');
  fs.chmodSync(fake, 0o755);
  const cfg = config(fake);
  const reply = await makeDriverCall(cfg, { PATH: systemPrograms().path })(['status']);
  assert.equal(reply.code, 0);
  assert.equal(reply.json['args'], `status --allow-app ${OWN.bundleId}`);
  assert.equal(reply.json['log'], cfg.actionLog);
  assert.ok(!cfg.actionLog.includes('experiments'));
  const empty = path.join(dir, 'empty.sh');
  fs.writeFileSync(empty, '#!/bin/sh\nexit 0\n');
  fs.chmodSync(empty, 0o755);
  await assert.rejects(makeDriverCall(config(empty), { PATH: systemPrograms().path })(['status']), /没有输出 JSON/);
});

test('[Z-473] 解析：status、整段 JSON；格式不对不抛、当没有', () => {
  assert.equal(parseDriverOutput('not json'), undefined);
  assert.equal(parseDriverOutput('[1]'), undefined);
  assert.deepEqual(parseDriverOutput('{\n "ok" : true\n}'), { ok: true });
  assert.deepEqual(parseStatus({ axTrusted: true }), { axTrusted: true });
  assert.deepEqual(parseStatus({}), { axTrusted: false });
});

test('[Z-502] find 的输出按窗口归拢：文字、按钮、表单、密码输入框；取文字和按钮名的办法同驱动的 dialogs', () => {
  const json = findReply(100, [
    { title: '主窗口', sheets: 1, texts: ['要用系统浏览器打开下面的地址吗？'], buttons: ['打开', '取消'] },
    { title: '', texts: ['输入密码'], buttons: ['好'], secure: 1 },
  ]);
  assert.deepEqual(parseFindWindows(json, OWN.bundleId), [
    { bundleId: OWN.bundleId, pid: 100, title: '主窗口', sheets: 1, texts: ['要用系统浏览器打开下面的地址吗？'], buttons: ['打开', '取消'], secureFields: 0 },
    { bundleId: OWN.bundleId, pid: 100, title: '', sheets: 0, texts: ['输入密码'], buttons: ['好'], secureFields: 1 },
  ]);
  const odd = { matches: [
    { pid: 1, window: 'w', node: { role: 'AXStaticText', value: '', title: '不取' } },
    { pid: 1, window: 'w', node: { role: 'AXStaticText', title: '取标题' } },
    { pid: 1, window: 'w', node: { role: 'AXButton', desc: '按描述' } },
    { pid: 1, window: 'w', node: { role: 'AXButton', value: 3 } },
    { pid: 'x', node: {} }, 'x',
  ] };
  assert.deepEqual(parseFindWindows(odd, 'b'), [{ bundleId: 'b', pid: 1, title: 'w', sheets: 0, texts: ['取标题'], buttons: ['按描述'], secureFields: 0 }]);
  assert.deepEqual(parseFindWindows({ ok: false, code: 'app_not_running' }, 'b'), []);
});

test('[Z-502] 读窗口：只逐个 find 本产品这个进程和五个弹系统提示的进程，不读别的；没在跑的当没有', async () => {
  const fake = fakeDriver((app) => (app === '100' ? [{ title: '主窗口', buttons: ['取消'] }] : app === 'com.apple.UserNotificationCenter' ? [promptWindow('“Product”想访问相机。')] : undefined));
  const views = await readWindows(fake.call, windowSources({ config: config(), call: fake.call, pid: 100 }));
  assert.deepEqual(fake.calls, [['find', '--app', '100'], ...PROMPT_SOURCES.map((source) => ['find', '--app', source.app])]);
  assert.deepEqual(views.map((view) => [view.bundleId, view.buttons.join('/')]), [[OWN.bundleId, '取消'], ['com.apple.UserNotificationCenter', '不允许/好']]);
  assert.ok(!PROMPT_SOURCES.some((source) => source.app === 'com.apple.systempreferences'), '“系统设置”不读');
});

test('[Z-473] 包的标识：从 Info.plist 的 XML 读；二进制或缺项返回 undefined', () => {
  const xml = '<plist><dict><key>CFBundleName</key><string>Product</string><key>CFBundleIdentifier</key>\n<string>com.example.product</string></dict></plist>';
  assert.equal(readBundleId(xml), 'com.example.product');
  assert.equal(readBundleId('bplist00'), undefined);
  const app = path.join(makeTempDir('app'), 'Product.app');
  fs.mkdirSync(path.join(app, 'Contents'), { recursive: true });
  assert.equal(readAppIdentity(app), undefined);
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), xml);
  assert.deepEqual(readAppIdentity(app), OWN);
});

test('[Z-473] 预检：没有包标识、驱动没编译、没有辅助功能授权，各给一句“没做，原因”；都有才放行', async () => {
  assert.ok((await preflight(undefined, undefined))?.includes('没做，原因'));
  assert.ok((await preflight(config(path.join(makeTempDir('none'), 'driver')), undefined))?.includes('还没编译'));
  const dir = makeTempDir('real');
  const binary = path.join(dir, 'driver');
  fs.writeFileSync(binary, '');
  const cfg = config(binary);
  assert.ok((await preflight(cfg, scripted([{ ok: true, axTrusted: false }]).call))?.includes('不去申请授权'));
  assert.equal(await preflight(cfg, scripted([{ ok: true, axTrusted: true }]).call), undefined);
});
