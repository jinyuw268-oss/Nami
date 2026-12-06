import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELPER_UNSUPPORTED_ERROR, type ComponentsReport, type OwnerConfirmRequest } from '@product/protocol';
import { fakeSecret } from '@product/testkit';
import { READY } from './fakes.js';
import { setup } from './service-run-rig.js';

test('写入失败：退出码 74，或 failed 的码是 journal_write_failed，都记为 writeFailed', async () => {
  const byCode = setup();
  byCode.proc.say(READY);
  byCode.proc.exit({ code: 74, signal: null });
  assert.equal((await byCode.run.ended).writeFailed, true);

  const byMessage = setup();
  byMessage.proc.say(READY);
  byMessage.proc.say({ type: 'failed', code: 'journal_write_failed', message: '磁盘满' });
  byMessage.proc.exit({ code: 1, signal: null });
  const end = await byMessage.run.ended;
  assert.equal(end.writeFailed, true);
  assert.equal(end.failedCode, 'journal_write_failed');
  assert.deepEqual(byMessage.seen.failed, ['journal_write_failed']);

  const other = setup();
  other.proc.say({ type: 'failed', code: 'port_unavailable', message: 'x' });
  other.proc.exit({ code: 1, signal: null });
  const otherEnd = await other.run.ended;
  assert.equal(otherEnd.writeFailed, false);
  assert.equal(otherEnd.failedCode, 'port_unavailable');
  assert.equal(otherEnd.reachedReady, false);
});

test('起不来：找不到程序一类的错误记在 spawnError，运行结束', async () => {
  const { proc, run } = setup();
  proc.failToStart('ENOENT');
  const end = await run.ended;
  assert.equal(end.spawnError, 'ENOENT');
  assert.equal(end.exitCode, null);
});

test('不合格的行、不认识的消息：忽略并记一笔（不复述内容），不影响后面的行', () => {
  const { proc, run, log } = setup();
  proc.rawOut('{"type":"nope"}\n{"type":"starting","phase":"assembling","extra":1}\n');
  proc.say(READY);
  assert.equal(run.isReady, true);
  assert.equal(log.lines.filter((line) => line.includes('不合格')).length, 2);
  assert.equal(log.text.includes('nope'), false);
});

test('standalone 模式的 ready 不是桌面启动该有的：结束进程，不通知就绪', () => {
  const { proc, seen } = setup();
  proc.say({ ...READY, mode: 'standalone' });
  assert.deepEqual(proc.kills, ['SIGKILL']);
  assert.equal(seen.ready.length, 0);
});

test('本人确认、选文件夹、组件报告原样交给外壳；start_helper 现在回“不支持”', () => {
  const { proc, seen } = setup();
  proc.say(READY);
  const confirm: OwnerConfirmRequest = { type: 'owner_confirm', id: 'c1', title: '标题', body: ['正文'], level: 'highest', expiresAt: 5 };
  const report: ComponentsReport = { components: [], assembly: { source: 'data_dir', revision: 3, drift: false } };
  proc.say(confirm);
  proc.say({ type: 'pick_folder', id: 7, purpose: 'workspace', multiple: true });
  proc.say({ type: 'components', report });
  assert.deepEqual(seen.confirms, [confirm]);
  assert.deepEqual(seen.folders, [{ id: 7, purpose: 'workspace', multiple: true }]);
  assert.deepEqual(seen.components, [report]);
  proc.say({ type: 'start_helper', id: 3, port: 5000, secret: fakeSecret('helper') });
  assert.deepEqual(proc.sent.at(-1), { type: 'helper_started', id: 3, ok: false, error: HELPER_UNSUPPORTED_ERROR });
});

test('标准错误：逐行进日志（加 service: 前缀），最多 200 行；尾部几行留在结果里', async () => {
  const { proc, run, log } = setup();
  for (let i = 0; i < 250; i += 1) proc.err(`第 ${i} 行\n`);
  proc.exit({ code: 1, signal: null });
  const end = await run.ended;
  assert.equal(log.lines.filter((line) => line.startsWith('info service: ')).length, 200);
  assert.equal(end.stderrTail.length, 20);
  assert.equal(end.stderrTail.at(-1), '第 249 行');
});
