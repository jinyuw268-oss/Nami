// Seeds and determinations in ICVBs (IQD)K: a third-party plugin with a data directory before the first start assembly.json, the new record counts drift;
// POST /assembly/accept Make sure you're sure. It's not a frame, it's not a shell.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkDrift, loadAssembly } from '@product/kernel';
import { id } from '@product/protocol';
import { FakeClock } from '@product/testkit';
import { judgeNativeOwnerConfirm } from '../../shell-check/native-judge.js';
import { ACCEPT_COMMAND_ID, acceptAssemblyRequest } from '../../shell-check/native-owner-confirm.js';
import { OWNER_CONFIRM_PLUGIN, writeOwnerConfirmAssembly } from '../../shell-check/owner-confirm-seed.js';
import { parseShellLog } from '../../shell-check/shell-log.js';
import { makeTempDir } from '../support.js';

const okDialog = { buttons: ['确认', '取消'], texts: ['认可当前的装配清单', '如果你刚才没有在桌面窗口里发起这个操作，请点取消。'] };

test('[K] 种子清单过内核校验，第三方插件让全新记录算漂移，文件只给当前用户', () => {
  const dataDir = makeTempDir('owner-confirm');
  writeOwnerConfirmAssembly(dataDir);
  assert.equal(fs.statSync(path.join(dataDir, 'assembly.json')).mode & 0o777, 0o600);
  const loaded = loadAssembly({ dataDir, clock: new FakeClock(0) });
  assert.equal(loaded.ok, true);
  if (!loaded.ok) return;
  assert.equal(loaded.created, false);
  assert.equal(loaded.assembly.plugins[OWNER_CONFIRM_PLUGIN]?.trust, 'third_party');
  const drift = checkDrift({ assembly: loaded.assembly, hash: loaded.hash, source: 'data_dir' }, null);
  assert.ok(drift !== null);
  assert.ok(drift.data.held.some((item) => item.plugin === OWNER_CONFIRM_PLUGIN));
});

test('[K] 认可装配的请求：桌面令牌、幂等键是合法的命令编号、路径是 assembly.accept', () => {
  assert.equal(id('cmd').check(ACCEPT_COMMAND_ID).ok, true);
  const request = acceptAssemblyRequest('ses_token');
  assert.equal(request.path, '/api/v1/assembly/accept');
  assert.equal(request.method, 'POST');
  assert.equal(request.body, '{}');
  assert.equal(request.headers['Authorization'], 'Bearer ses_token');
  assert.equal(request.headers['Idempotency-Key'], ACCEPT_COMMAND_ID);
});

test('[K] 外壳日志认得本人确认弹出和结果，别的本人确认行不当成结果', () => {
  const events = parseShellLog([
    '2026-11-14T01:00:00.000Z INFO 本人确认 oc-1-1：弹出对话框（级别 high）',
    '2026-11-14T01:00:01.000Z INFO 本人确认 oc-1-1：declined',
    '2026-11-14T01:00:02.000Z WARN 本人确认 oc-1-2：已有一个在等，回 busy',
  ].join('\n'));
  assert.deepEqual(events.map((event) => (event.kind === 'confirm' ? [event.id, event.phase] : [])), [['oc-1-1', 'shown'], ['oc-1-1', 'declined']]);
});

test('[K] 本人确认判定：取消后接口回 409 owner_declined、框没了、日志先弹出再 declined 才过', () => {
  assert.deepEqual(judgeNativeOwnerConfirm({
    dialog: okDialog, cancelPressed: true, gone: true, status: 409, body: '{"error":{"code":"owner_declined"}}', confirmLog: ['shown', 'declined'],
  }), []);
  const missed = judgeNativeOwnerConfirm({
    dialog: undefined, cancelPressed: false, gone: false, status: 409, body: 'assembly.no_drift', confirmLog: [],
  });
  assert.ok(missed.some((problem) => problem.includes('没有出现本人确认框')));
  const wrong = judgeNativeOwnerConfirm({
    dialog: okDialog, cancelPressed: true, gone: true, status: 200, body: 'applied', confirmLog: ['shown', 'confirmed'],
  });
  assert.ok(wrong.some((problem) => problem.includes('owner_declined')));
  assert.ok(wrong.some((problem) => problem.includes('declined')));
});
