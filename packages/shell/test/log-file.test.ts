import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fakeSecret, tempDir } from '@product/testkit';
import { FileLogSink, REDACTED, createShellLog, isoTime, redact } from '../src/log-file.js';
import { TestTime } from './fakes.js';

const LOGIN = `lgc_${'A'.repeat(43)}`;

test('脱敏：登录码、会话凭据、设备令牌、地址片段、假密钥都被盖掉', () => {
  const fake = fakeSecret('x');
  const text = `a ${LOGIN} b ses_${'B'.repeat(43)} c dvt_${'C'.repeat(43)} d http://127.0.0.1:1/#login=abc-DEF e ${fake}`;
  const out = redact(text);
  assert.doesNotMatch(out, /lgc_|ses_|dvt_|#login=abc|FAKE-/);
  assert.ok(out.includes(REDACTED));
  assert.equal(redact('普通的一行 port=1234'), '普通的一行 port=1234');
});

test('每行带时间和级别；换行折成空格，一条消息伪造不出两行；过长截断', () => {
  const lines: string[] = [];
  const time = new TestTime(1_794_452_400_000);
  const log = createShellLog({ clock: time, sink: { write: (line) => lines.push(line) } });
  log.info('第一行\n2026-11-12T03:00:00.000Z ERROR 伪造的');
  log.warn(`口令 ${LOGIN}`);
  log.error('x'.repeat(5000));
  assert.equal(lines[0], '2026-11-12T03:00:00.000Z INFO 第一行 2026-11-12T03:00:00.000Z ERROR 伪造的');
  assert.equal(lines[1], `2026-11-12T03:00:00.000Z WARN 口令 ${REDACTED}`);
  assert.ok((lines[2]?.length ?? 0) < 2100);
  assert.equal(lines.length, 3);
});

test('文件日志：追加写，目录和文件只有当前用户能读写；超过上限就转成 .1，最多两份', () => {
  const dir = path.join(tempDir('shell-log'), 'logs');
  const sink = new FileLogSink(dir, 100);
  for (let i = 0; i < 10; i += 1) sink.write(`第 ${i} 行 ${'x'.repeat(20)}`);
  const names = fs.readdirSync(dir).toSorted();
  assert.deepEqual(names, ['shell.log', 'shell.log.1']);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(dir, 'shell.log')).mode & 0o777, 0o600);
  const all = fs.readFileSync(path.join(dir, 'shell.log'), 'utf8') + fs.readFileSync(path.join(dir, 'shell.log.1'), 'utf8');
  assert.match(all, /第 9 行/);
  assert.equal(sink.failures, 0);
});

test('写不进去不抛错，只记失败次数', () => {
  const blocker = path.join(tempDir('shell-log-bad'), 'file');
  fs.writeFileSync(blocker, 'x');
  const sink = new FileLogSink(path.join(blocker, 'sub'));
  sink.write('一行');
  assert.equal(sink.failures, 1);
});

test('isoTime：几个已知时刻（含闰日、年末、纪元起点）', () => {
  assert.equal(isoTime(0), '1970-01-01T00:00:00.000Z');
  assert.equal(isoTime(951_782_400_000), '2000-02-29T00:00:00.000Z');
  assert.equal(isoTime(1_709_251_199_999), '2024-02-29T23:59:59.999Z');
  assert.equal(isoTime(1_767_225_599_123), '2025-12-31T23:59:59.123Z');
  assert.equal(isoTime(1_794_452_400_000), '2026-11-12T03:00:00.000Z');
});
