import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOURNAL_WRITE_FAILED, loginCode, NODE_REQUIRED_ARGS, parseShellToServiceLine } from '@product/protocol';
import { bootLine, defaultUiDir, makeBootSecret, serviceEnv, serviceLaunchSpec } from '../src/launch.js';
import { LineReader, MAX_LINE_CHARS } from '../src/line-reader.js';
import { isWriteFailure } from '../src/write-failure.js';

const INPUT = { nodePath: '/n/node', servicePath: '/s/service.mjs', dataDir: '/d', platformManifestPath: '/p/platform.json', uiDir: '/u/ui' } as const;

test('启动参数：Node 的必带参数在脚本之前，其后是 08 第 9.3 节的五个参数（含 --ui-dir），不含 --inspect', () => {
  const spec = serviceLaunchSpec({ ...INPUT, env: {} });
  assert.equal(spec.program, '/n/node');
  assert.deepEqual(spec.args, [...NODE_REQUIRED_ARGS, '/s/service.mjs', '--data-dir', '/d', '--mode', 'desktop', '--platform-manifest', '/p/platform.json', '--ui-dir', '/u/ui']);
  assert.ok(spec.args.indexOf('--disable-sigusr1') < spec.args.indexOf('/s/service.mjs'));
  assert.equal(spec.args.some((arg) => arg.includes('inspect')), false);
});

test('[Z-411] 页面目录：桌面模式在资源目录下的 ui；交给本机服务的是绝对路径原样，不改写', () => {
  assert.equal(defaultUiDir('/app/Contents/Resources'), '/app/Contents/Resources/ui');
  const args = serviceLaunchSpec({ ...INPUT, uiDir: '/app/Contents/Resources/ui', env: {} }).args;
  assert.equal(args[args.indexOf('--ui-dir') + 1], '/app/Contents/Resources/ui');
});

test('环境：整份继承外壳的环境，只去掉 NODE_OPTIONS，没有定义的变量不带', () => {
  const env = serviceEnv({ PATH: '/a:/b', HOME: '/h', LANG: 'zh_CN.UTF-8', EXTRA_FROM_SHELL_RC: 'x', NODE_OPTIONS: '--inspect', EMPTY: '', GONE: undefined });
  assert.deepEqual(env, { PATH: '/a:/b', HOME: '/h', LANG: 'zh_CN.UTF-8', EXTRA_FROM_SHELL_RC: 'x', EMPTY: '' });
  assert.deepEqual(serviceLaunchSpec({ ...INPUT, env: { NODE_OPTIONS: '--require x', PATH: '/p' } }).env, { PATH: '/p' });
});

test('启动口令：lgc_ 加 43 个字符，合 protocol 登录码的形状；随机源给错字节数就抛错', () => {
  const secret = makeBootSecret({ bytes: (count) => Uint8Array.from({ length: count }, (_, i) => i * 7 + 1) });
  assert.ok(loginCode.check(secret).ok, secret.length === 47 ? '形状不对' : `长度 ${secret.length}`);
  assert.throws(() => makeBootSecret({ bytes: () => new Uint8Array(5) }), /32 个随机字节/);
});

test('boot 行：第一行 boot，v 是 1，口令放在 bootSecret，没有换行', () => {
  const secret = makeBootSecret({ bytes: (count) => new Uint8Array(count).fill(9) });
  const line = bootLine(secret);
  assert.equal(line.includes('\n'), false);
  const parsed = parseShellToServiceLine(line);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, { type: 'boot', v: 1, bootSecret: secret });
});

test('按行切：半行留到下一块，\\r\\n 去掉 \\r，超长的一行整行丢掉并计数', () => {
  const reader = new LineReader();
  assert.deepEqual(reader.push('{"a":1}\n{"b"'), { lines: ['{"a":1}'], dropped: 0 });
  assert.deepEqual(reader.push(':2}\r\n\n'), { lines: ['{"b":2}', ''], dropped: 0 });
  const big = 'x'.repeat(MAX_LINE_CHARS + 5);
  const first = reader.push(`${big.slice(0, 100)}`);
  assert.deepEqual(first, { lines: [], dropped: 0 });
  assert.deepEqual(reader.push(`${big}\nok\n`), { lines: ['ok'], dropped: 1 });
  const split = new LineReader();
  split.push(big);
  assert.deepEqual(split.push('tail\nnext\n'), { lines: ['next'], dropped: 1 });
});

test('写入失败的约定：退出码 74 或 failed 的码是 journal_write_failed；别的都不是', () => {
  assert.equal(JOURNAL_WRITE_FAILED.exitCode, 74);
  assert.equal(JOURNAL_WRITE_FAILED.code, 'journal_write_failed');
  assert.equal(isWriteFailure(74, undefined), true);
  assert.equal(isWriteFailure(null, 'journal_write_failed'), true);
  assert.equal(isWriteFailure(1, 'internal'), false);
  assert.equal(isWriteFailure(null, undefined), false);
});
