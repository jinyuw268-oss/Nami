// Permanent sandbox-watch, and then click the %1 to connect to the %1 line.(06b Section 6.5.... the script begins with a script (Section 6.5).support/fake-watch.ts Do not touch the system log.
// All waiting is for the state (record, re-entry, process is gone) not for a fixed time frame; the fake clock is only for pushing the late window and not waiting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DenialRecord, WatchedDenial } from '@product/contracts';
import type { EpochMs, RunId } from '@product/protocol';
import { FakeClock, SeededIds } from '@product/testkit';
import { DEFAULT_LATE_WINDOW_MS, DEFAULT_READY_TIMEOUT_MS, SandboxWatch } from '../src/sandbox/watch.js';
import { fakeWatch, type FakeWatchMode } from './support/fake-watch.js';
import { SpyLogger } from './support/proxy-fakes.js';

const options = { protectedRoots: [] as string[] };

interface Rig { watch: SandboxWatch; clock: FakeClock; log: SpyLogger; helper: ReturnType<typeof fakeWatch>; runId(): RunId; stopAll(): Promise<void> }

function rig(mode: FakeWatchMode): Rig {
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 5, clock });
  const log = new SpyLogger();
  const helper = fakeWatch(mode);
  const watch = new SandboxWatch({ helperPath: helper.helper, clock, log });
  return { watch, clock, log, helper, runId: () => ids.next('run'), stopAll: async () => { await watch.stop(); helper.cleanup(); } };
}

function line(runId: RunId, operation: string, target: string, op: WatchedDenial['op'] = 'write'): WatchedDenial {
  return { runId, op, operation, target, pid: 7, at: 1_700_000_000_000 as EpochMs };
}

/** Let the double take out all the records in the queue.*/
function emit(env: Rig): void {
  const pid = env.watch.pid;
  assert.ok(pid !== undefined, 'sandbox-watch 没在跑');
  process.kill(pid, 'SIGUSR2');
}

/** Wait until the conditions are established; the conditions are in place, not in time. The bottom is just a bullet.*/
async function until(condition: () => boolean, what: string): Promise<void> {
  const deadline = process.hrtime.bigint() + 30_000_000_000n;
  while (!condition()) {
    assert.ok(process.hrtime.bigint() < deadline, `等不到：${what}`);
    await new Promise<void>((resolve) => { setImmediate(resolve); });
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // Expected failure: ESRCH The process is gone.
    return false;
  }
}

test('[06b-6.5][Z-409] 起来：用 sandbox-watch 子命令、等到“就绪”行才算就绪', async () => {
  const env = rig('ok');
  try {
    assert.equal(await env.watch.start(), 'ready');
    assert.equal(env.helper.starts(), 1);
    assert.ok(env.watch.pid !== undefined);
  } finally { await env.stopAll(); }
});

test('[06b-6.5][Z-410] 记录按 runId 归到各次运行：别的运行的、认不得的不进来；diagnosticd 的噪声丢掉；顺序照到的', async () => {
  const env = rig('ok');
  try {
    await env.watch.start();
    const mine = env.runId();
    const other = env.runId();
    const stranger = env.runId();
    const tracked = env.watch.track(mine, options);
    const another = env.watch.track(other, options);
    for (const record of [
      line(stranger, 'file-write-create', '/not/tracked'), line(mine, 'mach-lookup', 'com.apple.diagnosticd', 'read'),
      line(other, 'file-write-create', '/other/file'), line(mine, 'file-write-create', '/out/a'), line(mine, 'file-read-data', '/out/b', 'read'),
    ]) env.helper.queue(record);
    emit(env);
    await until(() => tracked.records().length === 2 && another.records().length === 1, '三条记录到齐');
    assert.deepEqual(tracked.records().map((record) => [record.op, record.target, record.via]), [['write', '/out/a', 'os_log'], ['read', '/out/b', 'os_log']]);
    assert.deepEqual(another.records().map((record) => record.target), ['/other/file']);
  } finally { await env.stopAll(); }
});

test('[06-4.4][Z-410] settle：记录已经在就马上给；还没有就等到第一条到；等满时限还没有就给空（没收到不等于没被拦）', async () => {
  const env = rig('ok');
  try {
    await env.watch.start();
    const first = env.runId();
    const second = env.runId();
    const waiting = env.watch.track(first, options);
    const silent = env.watch.track(second, options);
    const pending = waiting.settle(500);
    env.helper.queue(line(first, 'file-write-create', '/late/a'));
    emit(env);
    assert.deepEqual((await pending).map((record) => record.target), ['/late/a']);
    assert.equal((await waiting.settle(500)).length, 1);
    const empty = silent.settle(500);
    await until(() => env.clock.pending() > 0, '等待排上了');
    await env.clock.advance(500);
    assert.deepEqual(await empty, []);
  } finally { await env.stopAll(); }
});

test('[06-4.4][Z-410] 结果定下以后才到的记录：交给 onLate、不进 records()；过了迟到的窗口就不认了', async () => {
  const env = rig('ok');
  try {
    await env.watch.start();
    const first = env.runId();
    const barrier = env.runId();
    const run = env.watch.track(first, options);
    const gate = env.watch.track(barrier, options);
    const late: DenialRecord[][] = [];
    run.close((records) => { late.push(records); });
    env.helper.queue(line(first, 'file-write-create', '/after/result'));
    emit(env);
    await until(() => late.length === 1, '迟到的记录交到了');
    assert.deepEqual(late[0]?.map((record) => record.target), ['/after/result']);
    assert.deepEqual(run.records(), []);
    await env.clock.advance(DEFAULT_LATE_WINDOW_MS + 1);
    env.helper.queue(line(first, 'file-write-create', '/way/too/late'));
    env.helper.queue(line(barrier, 'file-write-create', '/barrier'));
    emit(env);
    await until(() => gate.records().length === 1, '后一条到了，前一条已经处理过');
    assert.equal(late.length, 1);
  } finally { await env.stopAll(); }
});

test('[06b-6.5][Z-461] 就绪前以 69 退出：重起一次；两次都不行就是 unavailable（没有系统日志这一档），不抛错', async () => {
  const bad = rig('fail69');
  try {
    assert.equal(await bad.watch.start(), 'unavailable');
    assert.equal(bad.helper.starts(), 2);
    assert.equal(bad.watch.pid, undefined);
    assert.ok(bad.log.at('warn').some((entry) => entry.msg.includes('起不来')));
    assert.deepEqual(bad.watch.track(bad.runId(), options).records(), []);
  } finally { await bad.stopAll(); }
  const once = rig('fail69-once');
  try {
    assert.equal(await once.watch.start(), 'ready');
    assert.equal(once.helper.starts(), 2);
  } finally { await once.stopAll(); }
});

test('[06b-6.5][Z-409] 一直等不到就绪行：到了就绪的上限就收掉、算这次不成；不会留下进程', async () => {
  const env = rig('silent');
  try {
    const starting = env.watch.start();
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      await until(() => env.helper.starts() >= attempt && env.clock.pending() > 0, `第 ${attempt} 次起来了、就绪的计时排上了`);
      await env.clock.advance(DEFAULT_READY_TIMEOUT_MS);
    }
    assert.equal(await starting, 'unavailable');
    assert.equal(env.helper.starts(), 2);
    assert.equal(env.watch.pid, undefined);
  } finally { await env.stopAll(); }
});

test('[06b-6.5][Z-409] 就绪以后它自己退出了：本机服务重起它，之后的记录照收', async () => {
  const env = rig('exit-after-ready');
  try {
    assert.equal(await env.watch.start(), 'ready');
    await until(() => env.helper.starts() === 2 && env.watch.state === 'ready' && env.watch.pid !== undefined, '重起好了');
    const mine = env.runId();
    const tracked = env.watch.track(mine, options);
    env.helper.queue(line(mine, 'file-write-create', '/after/restart'));
    emit(env);
    assert.deepEqual((await tracked.settle(500)).map((record) => record.target), ['/after/restart']);
    assert.ok(env.log.at('warn').some((entry) => entry.msg.includes('中途退出')));
  } finally { await env.stopAll(); }
});

test('[06b-6.5][Z-409] stop：它退出、不再留进程；重复 stop 不出错', async () => {
  const env = rig('ok');
  try {
    await env.watch.start();
    const pid = env.watch.pid;
    assert.ok(pid !== undefined);
    await env.watch.stop();
    await until(() => !alive(pid), '进程没了');
    assert.equal(env.watch.state, 'stopped');
    await env.watch.stop();
  } finally { env.helper.cleanup(); }
});
