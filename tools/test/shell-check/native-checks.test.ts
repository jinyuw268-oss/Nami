import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import type { DriverCall, DriverConfig, Native } from '../../shell-check/native.js';
import { answerOwnerConfirm, denyOwnPrompts } from '../../shell-check/native-checks.js';
import { makeTempDir } from '../support.js';
import { fakeDriver, promptWindow } from './native-fakes.js';

const OWN = { bundleId: 'com.example.product', appName: 'Product' };

function config(): DriverConfig {
  return { binary: 'unused', actionLog: path.join(makeTempDir('log'), 'actions.jsonl'), ...OWN };
}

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

function nativeOf(call: DriverCall): Native {
  return { config: config(), call, pid: 100 };
}

test('[Z-473] denyOwnPrompts：本产品的提示点“不允许”并记下；要密码的不点、返回 halt', async () => {
  const camera = fakeDriver((app) => (app === 'com.apple.UserNotificationCenter' ? [promptWindow('“Product”想要使用摄像头。')] : undefined));
  const done = await denyOwnPrompts(nativeOf(camera.call));
  assert.equal(done.halt, undefined);
  assert.ok(done.notes[0]?.includes('已点“不允许”'));
  const secret = fakeDriver((app) => (app === 'com.apple.SecurityAgent' ? [promptWindow('输入密码', ['好'])] : undefined));
  const halted = await denyOwnPrompts(nativeOf(secret.call));
  assert.ok(halted.halt?.includes('要密码'));
  assert.ok(secret.calls.every((call) => call[0] === 'find'), '只读了窗口，没有按任何东西');
});

test('[Z-473] 本人确认框的点法：高风险先勾“我明白”再点按钮；不需要勾就直接点', async () => {
  const withBox = scripted([{ ok: true }, { ok: true }]);
  await answerOwnerConfirm(nativeOf(withBox.call), { button: '确认', acknowledge: true }, '本人确认');
  assert.deepEqual(withBox.calls.map((entry) => entry[0]), ['press', 'dialog-press']);
  assert.deepEqual(withBox.calls[0], ['press', '--app', '100', '--role', 'AXCheckBox', '--name', '我明白']);
  const without = scripted([{ ok: true }]);
  await answerOwnerConfirm(nativeOf(without.call), { button: '取消', acknowledge: false }, '本人确认');
  assert.deepEqual(without.calls.map((entry) => entry[0]), ['dialog-press']);
});
