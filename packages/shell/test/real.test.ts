// Real clocks, timers, random numbers and processes start. Only one small one.node Subprocess, no windows, no touching.Electron.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ExitInfo, ProcessHandlers } from '../src/deps.js';
import { createRealTimers, realClock, realLauncher, realRandom } from '../src/real.js';

const ECHO_ONCE = "process.stdin.once('data', (d) => { process.stdout.write('got:' + String(d)); process.exit(3); });";

function collect(): { handlers: ProcessHandlers; out: string[]; errs: string[]; exit: Promise<ExitInfo>; failed: string[] } {
  const out: string[] = [];
  const errs: string[] = [];
  const failed: string[] = [];
  let done: (info: ExitInfo) => void = () => undefined;
  const exit = new Promise<ExitInfo>((resolve) => { done = resolve; });
  return {
    out, errs, failed, exit,
    handlers: { onStdout: (t) => out.push(t), onStderr: (t) => errs.push(t), onExit: done, onError: (m) => failed.push(m) },
  };
}

test('随机数：要多少字节给多少，两次不一样', () => {
  const a = realRandom.bytes(32);
  const b = realRandom.bytes(32);
  assert.equal(a.length, 32);
  assert.notDeepEqual(a, b);
});

test('时钟：是真实的毫秒时间，不会倒退', () => {
  const first = realClock.now();
  assert.ok(first > 1_700_000_000_000);
  assert.ok(realClock.now() >= first);
});

test('定时器：到点触发一次，清掉的不触发，id 各不相同', async () => {
  const timers = createRealTimers();
  const fired: string[] = [];
  const a = timers.set(() => fired.push('a'), 5);
  const b = timers.set(() => fired.push('b'), 5);
  assert.notEqual(a, b);
  timers.clear(b);
  timers.clear(9999);
  await new Promise<void>((resolve) => { timers.set(resolve, 40); });
  assert.deepEqual(fired, ['a']);
});

test('进程：写一行进标准输入，读到标准输出，退出码带回来；退出后写入返回 false', async () => {
  const run = collect();
  const proc = realLauncher.launch({ program: process.execPath, args: ['-e', ECHO_ONCE], env: {} }, run.handlers);
  assert.equal(typeof proc.pid, 'number');
  assert.equal(proc.writeLine('hello'), true);
  const info = await run.exit;
  assert.deepEqual(info, { code: 3, signal: null });
  assert.equal(run.out.join(''), 'got:hello\n');
  assert.equal(proc.writeLine('late'), false);
});

test('进程：kill 能结束它，退出信息里有信号', async () => {
  const run = collect();
  const proc = realLauncher.launch({ program: process.execPath, args: ['-e', 'setInterval(() => undefined, 1000)'], env: {} }, run.handlers);
  proc.kill('SIGKILL');
  const info = await run.exit;
  assert.equal(info.signal, 'SIGKILL');
});

test('进程：环境只有 spec.env 给的那些（不偷偷继承）', async () => {
  const run = collect();
  const script = "process.stdout.write(JSON.stringify(Object.keys(process.env).sort()))";
  realLauncher.launch({ program: process.execPath, args: ['-e', script], env: { ONLY_THIS: '1' } }, run.handlers);
  await run.exit;
  assert.ok(run.out.join('').includes('ONLY_THIS'));
  assert.ok(!run.out.join('').includes('HOME'));
});

test('进程：找不到程序时报 onError，只带错误码，不带命令行', async () => {
  const run = collect();
  const failed = new Promise<string>((resolve) => {
    realLauncher.launch({ program: `${process.execPath}-not-here`, args: ['--secret-looking-arg'], env: {} }, { ...run.handlers, onError: resolve });
  });
  assert.equal(await failed, 'ENOENT');
});
