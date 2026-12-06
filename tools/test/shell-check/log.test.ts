import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { defaultEnv, launchArgs } from '../../shell-check/launch.js';
import { parseShellLog, readyEvents } from '../../shell-check/shell-log.js';

const LOG = [
  '2026-11-12T03:00:00.000Z INFO 启动阶段：listening',
  '2026-11-12T03:00:01.000Z INFO 本机服务就绪：port=51234 pid=4001',
  '2026-11-12T03:00:09.000Z INFO 本机服务退出：code=null signal=SIGKILL',
  '2026-11-12T03:00:09.001Z WARN 本机服务意外退出（被信号 SIGKILL 结束（退出码 null）），1000 毫秒后重启',
  '2026-11-12T03:00:10.500Z INFO 本机服务就绪：port=51300 pid=4002',
  '2026-11-12T03:00:20.000Z INFO 本机服务退出：code=74 signal=null',
  '2026-11-12T03:00:20.001Z ERROR 本机服务因无法写入执行记录而停止，外壳不自动重启，等用户点“重新启动”（08 第 9.5 节 D-13）',
  '2026-11-12T03:00:30.000Z ERROR 本机服务连续 5 次起不来或很快退出，不再自动重启：原因',
  '乱行没有时间戳',
].join('\n');

test('[P1-24] 外壳日志：就绪、退出、重启间隔、写入失败、停下都认得出来，不认的行忽略', () => {
  const events = parseShellLog(LOG);
  assert.deepEqual(events.map((event) => event.kind), ['ready', 'exit', 'restart', 'ready', 'exit', 'write_failed', 'halted']);
  assert.deepEqual(readyEvents(events).map((event) => [event.port, event.pid]), [[51234, 4001], [51300, 4002]]);
  const restart = events.find((event) => event.kind === 'restart');
  assert.ok(restart?.kind === 'restart' && restart.delayMs === 1000);
  const exits = events.filter((event) => event.kind === 'exit');
  assert.deepEqual(exits.map((event) => (event.kind === 'exit' ? [event.code, event.signal] : [])), [[null, 'SIGKILL'], [74, null]]);
  assert.deepEqual(parseShellLog(''), []);
});

test('[P1-24] 起法：数据目录必须是绝对路径；默认环境只带 PATH 和四个必要变量，不继承别的', () => {
  const dataDir = path.resolve('out', 'tmp', 'x');
  assert.deepEqual(launchArgs({ dataDir, extraArgs: ['--a'] }), ['--data-dir', dataDir, '--a']);
  assert.throws(() => launchArgs({ dataDir: 'relative' }), /绝对路径/);
  const env = defaultEnv({ HOME: '/h', TMPDIR: '/t', LANG: 'zh', USER: 'u', ANTHROPIC_API_KEY: '不该带', NODE_OPTIONS: '--inspect' }, '最小PATH');
  assert.deepEqual(env, { PATH: '最小PATH', HOME: '/h', TMPDIR: '/t', LANG: 'zh', USER: 'u' });
});

test('[Z-502] 外壳日志：选文件夹弹出、取消、选了几个认得出来；别的选文件夹的行不当成结果', () => {
  const events = parseShellLog([
    '2026-11-13T01:00:00.000Z INFO 选文件夹 3：弹出选择框',
    '2026-11-13T01:00:02.000Z INFO 选文件夹 3：取消',
    '2026-11-13T01:00:03.000Z WARN 选文件夹 4：已有一个在等，直接回取消',
    '2026-11-13T01:00:04.000Z INFO 选文件夹 5：选了 1 个',
  ].join('\n'));
  assert.deepEqual(events.map((event) => (event.kind === 'folder' ? [event.id, event.result] : [])), [[3, 'shown'], [3, 'cancelled'], [5, 'picked']]);
});
