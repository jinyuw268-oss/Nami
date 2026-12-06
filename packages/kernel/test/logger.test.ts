import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Redacted, SecretRedactor } from '@product/contracts';
import { isPlainObject, json, parseJson, type JsonValue, type RedactionOutlet } from '@product/protocol';
import { FakeClock, tempDir } from '@product/testkit';
import { createLogger, FileLogSink, utcDate, type LogSink } from '../src/index.js';

const DAY = 86_400_000;
// 2026-11-12T00:00:00Z
const NOV_12 = 1_794_441_600_000;

class Lines implements LogSink {
  readonly lines: string[] = [];
  write(line: string): void { this.lines.push(line); }
}

const failOnSinkError = (error: Error): never => { throw error; };

function parsed(line: string): Record<string, unknown> {
  const result = parseJson(line, json());
  assert.ok(result.ok && isPlainObject(result.value), line);
  return result.value;
}

/** - Put it on.FAKE-The opening words are replaced by the words [implicited], and the exit is recorded.*/
class FakeRedactor implements SecretRedactor {
  readonly version = 'v1';
  readonly outlets: RedactionOutlet[] = [];
  check(): [] { return []; }
  redact(text: string): Redacted<string> { return { value: text.replace(/FAKE-\w+/g, '[已隐去]'), hits: [] }; }
  redactJson(value: JsonValue, outlet: RedactionOutlet): Redacted<JsonValue> {
    this.outlets.push(outlet);
    const walk = (v: JsonValue): JsonValue => {
      if (typeof v === 'string') return this.redact(v).value;
      if (Array.isArray(v)) return v.map(walk);
      if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, walk(item)]));
      return v;
    };
    return { value: walk(value), hits: [] };
  }
  stream(): never { throw new Error('日志不用流式脱敏'); }
}

test('[CR-13] 一行一个 JSON：ts 取自注入的时钟，带 level、plugin、msg，fields 可省（11 第 2.4 节）', () => {
  const clock = new FakeClock(NOV_12);
  const sink = new Lines();
  const log = createLogger({ plugin: 'builtin.kernel', clock, sink, onSinkError: failOnSinkError });
  log.info('装配完成', { slots: 8 });
  log.error('出错了');
  assert.deepEqual(parsed(sink.lines[0] ?? ''), { ts: NOV_12, level: 'info', plugin: 'builtin.kernel', msg: '装配完成', fields: { slots: 8 } });
  assert.deepEqual(parsed(sink.lines[1] ?? ''), { ts: NOV_12, level: 'error', plugin: 'builtin.kernel', msg: '出错了' });
  assert.ok(sink.lines.every((line) => !line.includes('\n')));
});

test('[CR-13] 写之前整行过 SecretRedactor 的 log 出口；还没有脱敏器时假密钥照写（密钥库启动之前）', () => {
  const sink = new Lines();
  const redactor = new FakeRedactor();
  let current: SecretRedactor | undefined;
  const log = createLogger({ plugin: 'builtin.models', clock: new FakeClock(NOV_12), sink, redactor: () => current, onSinkError: failOnSinkError });
  log.warn('令牌 FAKE-abc', { note: 'FAKE-xyz' });
  current = redactor;
  log.warn('令牌 FAKE-abc', { note: 'FAKE-xyz' });
  assert.match(sink.lines[0] ?? '', /FAKE-abc/);
  assert.deepEqual(parsed(sink.lines[1] ?? ''), {
    ts: NOV_12, level: 'warn', plugin: 'builtin.models', msg: '令牌 [已隐去]', fields: { note: '[已隐去]' },
  });
  assert.deepEqual(redactor.outlets, ['log']);
});

test('[CR-13] 密钥库就位之前只按本产品令牌的模式隐去（Z-371），别的照写', () => {
  const sink = new Lines();
  const code = `lgc_${'a'.repeat(43)}`;
  const log = createLogger({ plugin: 'builtin.kernel', clock: new FakeClock(NOV_12), sink, onSinkError: failOnSinkError });
  log.info(`登录码 ${code}`, { url: `http://127.0.0.1:1/#login=${code}`, list: [`ses_${'b'.repeat(43)}`], other: 'FAKE-abc' });
  assert.deepEqual(parsed(sink.lines[0] ?? ''), {
    ts: NOV_12, level: 'info', plugin: 'builtin.kernel', msg: '登录码 [已隐去：本产品令牌]',
    fields: { url: 'http://127.0.0.1:1/#login=[已隐去：本产品令牌]', list: ['[已隐去：本产品令牌]'], other: 'FAKE-abc' },
  });
});

test('写日志本身出错不抛给调用方，交给 onSinkError', () => {
  const errors: string[] = [];
  const sink: LogSink = { write: () => { throw new Error('盘满了'); } };
  const log = createLogger({ plugin: 'builtin.kernel', clock: new FakeClock(NOV_12), sink, onSinkError: (error) => errors.push(error.message) });
  assert.doesNotThrow(() => log.debug('x'));
  assert.deepEqual(errors, ['盘满了']);
});

test('utcDate：从毫秒数算 UTC 日期，不用 Date（CR-08）', () => {
  assert.equal(utcDate(0), '1970-01-01');
  assert.equal(utcDate(NOV_12), '2026-11-12');
  assert.equal(utcDate(NOV_12 - 1), '2026-11-11');
  assert.equal(utcDate(951_782_400_000), '2000-02-29');
  assert.equal(utcDate(4_107_542_400_000), '2100-03-01');
});

test('日志文件：<进程>-<日期>-<序号>.log，跨天、超过大小都换新文件；目录与文件只给当前用户', () => {
  const dir = path.join(tempDir('logs'), 'logs');
  const clock = new FakeClock(NOV_12);
  const sink = new FileLogSink({ dir, process: 'service', clock, maxBytes: 30 });
  sink.write('a'.repeat(20));
  sink.write('b'.repeat(20));
  clock.jump(DAY);
  sink.write('c');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['service-2026-11-12-1.log', 'service-2026-11-12-2.log', 'service-2026-11-13-1.log']);
  assert.equal(fs.readFileSync(path.join(dir, 'service-2026-11-12-1.log'), 'utf8'), `${'a'.repeat(20)}\n`);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(dir, 'service-2026-11-13-1.log')).mode & 0o777, 0o600);
});

test('日志文件：重启后接着当天最后一个序号写；保留 14 天、合计不超过上限，旧的先删，别的进程的文件不动', () => {
  const dir = tempDir('logs-keep');
  fs.writeFileSync(path.join(dir, 'service-2026-10-28-1.log'), 'old\n');
  fs.writeFileSync(path.join(dir, 'service-2026-10-29-1.log'), 'x'.repeat(50));
  fs.writeFileSync(path.join(dir, 'service-2026-11-12-3.log'), 'today\n');
  fs.writeFileSync(path.join(dir, 'shell-2026-10-01-1.log'), 'shell\n');
  const clock = new FakeClock(NOV_12);
  const sink = new FileLogSink({ dir, process: 'service', clock, maxTotalBytes: 40 });
  sink.write('again');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['service-2026-11-12-3.log', 'shell-2026-10-01-1.log']);
  assert.equal(fs.readFileSync(path.join(dir, 'service-2026-11-12-3.log'), 'utf8'), 'today\nagain\n');
});
