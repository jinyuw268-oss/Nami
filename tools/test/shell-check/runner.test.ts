import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IdleVerdict } from '../../shell-check/idle.js';
import { outcomeOf, type CheckOutcome } from '../../shell-check/outcome.js';
import {
  applyExit, DEADLINE_MS, KILL_GRACE_MS, MAX_ATTEMPTS, NOT_PLANNED, runLoop,
  type ChildExit, type ChildHandle, type EntryStatus, type PlanEntry, type PromptScan, type RunnerDeps, type RunnerStatus,
} from '../../shell-check/runner.js';

const IDLE: IdleVerdict = { ok: true, idleSec: 999 };
const BUSY: IdleVerdict = { ok: false, reason: '用户 12 秒前还在动键盘或鼠标' };
const SMALL: readonly PlanEntry[] = [{ id: 'a', args: ['a'] }, { id: 'b', args: ['b'] }];
const exit = (code: number | null, signal: string | null = null): ChildExit => ({ code, signal });
const pass = (name: string): CheckOutcome => outcomeOf(name, []);
const gapsOnly = (name: string): CheckOutcome => ({ ...outcomeOf(name, [], ['固定缺口']), retry: false });

interface World {
  now: number;
  idle: IdleVerdict;
  load: number;
  spawned: string[];
  statuses: RunnerStatus[];
  logs: string[];
  killed: string[];
}

interface Script {
  /** Results for each entry: exit code, attached to the report... array in order...*/
  readonly results: Readonly<Record<string, readonly { exit: ChildExit; report?: readonly CheckOutcome[]; load?: number }[]>>;
  readonly scan?: () => Promise<PromptScan>;
  /** The process of sub-procession is not over until it is killed (seeing the surveillance, and then monitoring the process is over).SIGTERM). */
  readonly hang?: boolean;
}

function harness(script: Script, over: Partial<World> = {}): { deps: RunnerDeps; world: World; reports: Map<string, readonly CheckOutcome[]> } {
  const world: World = { now: 1_000_000, idle: IDLE, load: 5, spawned: [], statuses: [], logs: [], killed: [], ...over };
  const reports = new Map<string, readonly CheckOutcome[]>();
  const used = new Map<string, number>();
  const deps: RunnerDeps = {
    now: () => world.now,
    sleep: (ms) => { world.now += ms; return Promise.resolve(); },
    readIdle: () => Promise.resolve(world.idle),
    readLoad: () => world.load,
    reportPath: (entry) => `${entry.id}.json`,
    readReport: (report) => reports.get(report),
    scanPrompts: script.scan,
    monitorNote: '测试',
    writeStatus: (status) => { world.statuses.push(status); },
    log: (line) => { world.logs.push(line); },
    pid: 4242,
    spawnCheck(entry, report) {
      world.spawned.push(entry.id);
      const index = used.get(entry.id) ?? 0;
      used.set(entry.id, index + 1);
      const result = script.results[entry.id]?.[index] ?? script.results[entry.id]?.[(script.results[entry.id]?.length ?? 1) - 1] ?? { exit: exit(0) };
      if (result.report !== undefined) reports.set(report, result.report);
      if (result.load !== undefined) world.load = result.load;
      let resolve: (value: ChildExit) => void = () => undefined;
      const exited = new Promise<ChildExit>((done) => { resolve = done; });
      if (script.hang !== true) resolve(result.exit);
      const handle: ChildHandle = {
        pid: 9000,
        exited,
        kill(signal) {
          world.killed.push(`${entry.id}:${signal}`);
          resolve(exit(null, signal));
        },
      };
      return handle;
    },
  };
  return { deps, world, reports };
}

const lastStatus = (world: World): RunnerStatus => {
  const status = world.statuses[world.statuses.length - 1];
  assert.ok(status);
  return status;
};
const stateOf = (status: RunnerStatus, id: string): EntryStatus => {
  const entry = status.entries.find((candidate) => candidate.id === id);
  assert.ok(entry);
  return entry;
};

test('[Z-473] 条件不满足什么都不起：用户不空闲、锁屏、负载 40 及以上；状态文件里写清在等什么', async () => {
  const cases: { over: Partial<World>; reason: string }[] = [
    { over: { idle: BUSY }, reason: '用户 12 秒前' },
    { over: { idle: { ok: false, reason: '屏幕锁着（ioreg 里有 CGSSessionScreenIsLocked），不起窗口' } }, reason: '屏幕锁着' },
    { over: { load: 40 }, reason: '负载 40.0' },
    { over: { load: 85.5 }, reason: '负载 85.5' },
  ];
  for (const entry of cases) {
    const { deps, world } = harness({ results: {} }, entry.over);
    const abort = new AbortController();
    // Sleeping 30 times and then stopping it: not a single one for this period.
    let sleeps = 0;
    const sleep = deps.sleep;
    const counting: RunnerDeps = { ...deps, sleep: async (ms, signal) => { await sleep(ms, signal); sleeps += 1; if (sleeps >= 30) abort.abort(); } };
    const result = await runLoop(counting, abort.signal, SMALL);
    assert.deepEqual(world.spawned, [], JSON.stringify(entry.over));
    assert.equal(result.status.ended?.reason, 'sigterm');
    assert.ok(world.statuses.some((status) => status.phase === 'waiting' && status.waiting?.includes(entry.reason)), entry.reason);
    assert.ok(result.status.entries.every((state) => state.state === 'pending' && state.attempts === 0));
  }
});

test('[Z-473] 全部退出码 0：按顺序一项一项起，全部 pass，结束原因 all_done，退出码 0', async () => {
  const { deps, world } = harness({ results: {} });
  const result = await runLoop(deps, new AbortController().signal, SMALL);
  assert.deepEqual(world.spawned, ['a', 'b']);
  assert.equal(result.status.ended?.reason, 'all_done');
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.status.entries.map((entry) => entry.state), ['pass', 'pass']);
  assert.deepEqual(result.status.notPlanned, NOT_PLANNED);
  assert.equal(result.status.runnerPid, 4242);
});

test('[Z-473] 退出码 3 或 4（没做完）最多再试 3 次，共 4 次；之后记 gave_up，不再试，也不拦后面的项', async () => {
  for (const code of [3, 4]) {
    const { deps, world } = harness({ results: { a: [{ exit: exit(code) }] } });
    const result = await runLoop(deps, new AbortController().signal, SMALL);
    assert.equal(world.spawned.filter((id) => id === 'a').length, MAX_ATTEMPTS, `退出码 ${code}`);
    assert.equal(stateOf(result.status, 'a').state, 'gave_up');
    assert.equal(stateOf(result.status, 'a').attempts, 4);
    assert.equal(stateOf(result.status, 'b').state, 'pass');
  }
  assert.equal(MAX_ATTEMPTS, 4);
});

test('[Z-473] 前两次没做完、第三次做完：记 pass，共试 3 次', async () => {
  const { deps, world } = harness({ results: { a: [{ exit: exit(3) }, { exit: exit(4) }, { exit: exit(0) }] } });
  const result = await runLoop(deps, new AbortController().signal, SMALL);
  assert.equal(world.spawned.filter((id) => id === 'a').length, 3);
  assert.equal(stateOf(result.status, 'a').state, 'pass');
});

test('[Z-473] 退出码 4 但剩下的只是写明的固定缺口（报告里 retry 为假）：记 gaps_only，不再试', async () => {
  const { deps, world } = harness({ results: { a: [{ exit: exit(4), report: [gapsOnly('a')] }] } });
  const result = await runLoop(deps, new AbortController().signal, SMALL);
  assert.equal(world.spawned.filter((id) => id === 'a').length, 1);
  assert.equal(stateOf(result.status, 'a').state, 'gaps_only');
  const mixed = harness({ results: { a: [{ exit: exit(4), report: [gapsOnly('a'), outcomeOf('a2', [], ['驱动没编译'])] }] } });
  const second = await runLoop(mixed.deps, new AbortController().signal, SMALL);
  assert.equal(mixed.world.spawned.filter((id) => id === 'a').length, MAX_ATTEMPTS, '有一项要重试的就重试');
  assert.equal(stateOf(second.status, 'a').state, 'gave_up');
});

test('[Z-473] 不通过（退出码 1）记 fail，不重试；参数不对（2）记 error', async () => {
  const { deps, world } = harness({ results: { a: [{ exit: exit(1), report: [outcomeOf('a', ['页面没拦住'])] }], b: [{ exit: exit(2) }] } });
  const result = await runLoop(deps, new AbortController().signal, SMALL);
  assert.deepEqual(world.spawned, ['a', 'b']);
  assert.equal(stateOf(result.status, 'a').state, 'fail');
  assert.ok(stateOf(result.status, 'a').summary?.includes('页面没拦住'));
  assert.equal(stateOf(result.status, 'b').state, 'error');
});

test('[Z-473] 计时类失败时负载在 20 以上：等负载低于 20 再试一次，这一次的结果才算数', async () => {
  const plan: readonly PlanEntry[] = [{ id: 'restart', args: ['restart'], timing: true }];
  const loaded = harness({ results: { restart: [{ exit: exit(1), load: 30 }, { exit: exit(1), load: 5 }] } });
  // The first failure was 30:30: First; after each sleep, load drops 10.
  const sleep = loaded.deps.sleep;
  const dropping: RunnerDeps = { ...loaded.deps, sleep: async (ms, signal) => { await sleep(ms, signal); if (loaded.world.load >= 20) loaded.world.load -= 10; } };
  const result = await runLoop(dropping, new AbortController().signal, plan);
  assert.equal(loaded.world.spawned.length, 2);
  assert.equal(stateOf(result.status, 'restart').state, 'fail', '第二次失败才算数');
  assert.ok(loaded.world.statuses.some((status) => status.waiting?.includes('再试一次')), '中间等过安静');

  const recovered = harness({ results: { restart: [{ exit: exit(1), load: 30 }, { exit: exit(0), load: 5 }] } });
  const sleepB = recovered.deps.sleep;
  const dropB: RunnerDeps = { ...recovered.deps, sleep: async (ms, signal) => { await sleepB(ms, signal); recovered.world.load = 5; } };
  assert.equal(stateOf((await runLoop(dropB, new AbortController().signal, plan)).status, 'restart').state, 'pass');

  const quiet = harness({ results: { restart: [{ exit: exit(1), load: 10 }] } });
  const final = await runLoop(quiet.deps, new AbortController().signal, plan);
  assert.equal(quiet.world.spawned.length, 1, '负载本来就低，失败就是失败，不再试');
  assert.equal(stateOf(final.status, 'restart').state, 'fail');
});

test('[Z-473] 出现要停的系统框：子进程收到 SIGTERM，整个脚本结束，退出码 5，后面的项不起', async () => {
  const { deps, world } = harness({ results: {}, hang: true, scan: () => Promise.resolve({ halt: '出现要密码或验证身份的系统框（com.apple.SecurityAgent），没点、没输入，已停', denied: [] }) });
  const result = await runLoop(deps, new AbortController().signal, SMALL);
  assert.deepEqual(world.killed, ['a:SIGTERM']);
  assert.deepEqual(world.spawned, ['a']);
  assert.equal(result.exitCode, 5);
  assert.equal(result.status.ended?.reason, 'halt');
  assert.ok(result.status.ended?.detail.includes('SecurityAgent'));
  assert.equal(stateOf(result.status, 'b').state, 'pending');
});

test('[Z-473] 子进程自己报退出码 5（检查里发现要停）：同样整个结束', async () => {
  const halted = { ...outcomeOf('a', [], ['出现不是本产品引出的系统提示']), halt: '出现不是本产品引出的系统提示（x）' };
  const { deps, world } = harness({ results: { a: [{ exit: exit(5), report: [halted] }] } });
  const result = await runLoop(deps, new AbortController().signal, SMALL);
  assert.deepEqual(world.spawned, ['a']);
  assert.equal(result.exitCode, 5);
  assert.ok(result.status.ended?.detail.includes('不是本产品引出'));
});

test('[Z-473] 本产品自己引出了系统提示、已点“不允许”：这一项记失败，即使子进程退出码是 0', async () => {
  const { deps } = harness({ results: {}, hang: true });
  let finish: (value: ChildExit) => void = () => undefined;
  const wrapped: RunnerDeps = {
    ...deps,
    spawnCheck: () => {
      const exited = new Promise<ChildExit>((resolve) => { finish = resolve; });
      return { pid: 9000, exited, kill: () => undefined };
    },
    scanPrompts: () => {
      finish(exit(0));
      return Promise.resolve({ halt: undefined, denied: ['com.apple.UserNotificationCenter：已点“不允许”'] });
    },
  };
  const result = await runLoop(wrapped, new AbortController().signal, [{ id: 'a', args: ['a'] }]);
  assert.equal(stateOf(result.status, 'a').state, 'fail');
  assert.equal(stateOf(result.status, 'a').systemPromptDenied, true);
  assert.ok(stateOf(result.status, 'a').summary?.includes('已点“不允许”'));
  const entry: EntryStatus = { id: 'a', state: 'running', attempts: 0, needsQuiet: false, quietRetried: false, lastExit: null, report: undefined, summary: undefined, finishedAt: undefined, systemPromptDenied: false };
  assert.equal(applyExit(entry, { id: 'a', args: ['a'] }, exit(0), [pass('a')], 5, false, '2026-11-12T00:00:00.000Z').state, 'pass');
});

test('[Z-499] 我们的钥匙串测试项的框已点“拒绝”：记进这一项的摘要和日志，不算失败，接着跑后面的', async () => {
  const { deps, world } = harness({ results: {} });
  let finish: (value: ChildExit) => void = () => undefined;
  const wrapped: RunnerDeps = {
    ...deps,
    spawnCheck: (entry) => {
      world.spawned.push(entry.id);
      const exited = new Promise<ChildExit>((resolve) => { finish = resolve; });
      return { pid: 9000, exited, kill: () => undefined };
    },
    scanPrompts: () => {
      finish(exit(0));
      return Promise.resolve({ halt: undefined, denied: [], noted: ['钥匙串测试项的框（com.apple.SecurityAgent）：已点“拒绝”（Z-499）'] });
    },
  };
  const result = await runLoop(wrapped, new AbortController().signal, SMALL);
  assert.equal(stateOf(result.status, 'a').state, 'pass');
  assert.equal(stateOf(result.status, 'a').systemPromptDenied, false);
  assert.match(stateOf(result.status, 'a').summary ?? '', /钥匙串测试项.*已点“拒绝”/);
  assert.ok(world.logs.some((line) => line.startsWith('记下：')));
  assert.deepEqual(world.spawned, ['a', 'b'], '接着跑');
});

test('[Z-473] 收到 SIGTERM：子进程被停、这一项不算一次尝试、脚本退出码 0；子进程不退，宽限期后强杀', async () => {
  const { deps, world } = harness({ results: {}, hang: true });
  const abort = new AbortController();
  const original = deps.sleep;
  let sleeps = 0;
  const stopSoon: RunnerDeps = { ...deps, sleep: async (ms, signal) => { await original(ms, signal); sleeps += 1; if (sleeps === 2) abort.abort(); } };
  const result = await runLoop(stopSoon, abort.signal, SMALL);
  assert.deepEqual(world.killed, ['a:SIGTERM']);
  assert.equal(result.status.ended?.reason, 'sigterm');
  assert.equal(stateOf(result.status, 'a').attempts, 0);
  assert.equal(stateOf(result.status, 'a').state, 'pending');

  // Subprocess Ignored SIGTERM: By grace period SIGKILL.
  const stubborn = harness({ results: {}, hang: true });
  const ctl = new AbortController();
  const base = stubborn.deps.spawnCheck;
  const killedSignals: string[] = [];
  let release: (value: ChildExit) => void = () => undefined;
  const wrapped: RunnerDeps = {
    ...stubborn.deps,
    spawnCheck(entry, report) {
      const inner = base(entry, report);
      const exited = new Promise<ChildExit>((done) => { release = done; });
      return { pid: inner.pid, exited, kill: (signal) => { killedSignals.push(signal); if (signal === 'SIGKILL') release(exit(null, 'SIGKILL')); } };
    },
    sleep: async (ms, signal) => { await stubborn.deps.sleep(ms, signal); if (killedSignals.length === 0 && stubborn.world.now > 1_000_000 + 10_000) ctl.abort(); },
  };
  const stopped = await runLoop(wrapped, ctl.signal, SMALL);
  assert.deepEqual(killedSignals, ['SIGTERM', 'SIGKILL']);
  assert.equal(stopped.status.ended?.reason, 'sigterm');
  assert.ok(KILL_GRACE_MS >= 10_000);
});

test('[Z-473] 等满 10 小时就结束，没做完的留着、状态里写明', async () => {
  const { deps, world } = harness({ results: {} }, { idle: BUSY });
  const result = await runLoop(deps, new AbortController().signal, SMALL);
  assert.equal(result.status.ended?.reason, 'deadline');
  assert.ok(world.now - 1_000_000 >= DEADLINE_MS);
  assert.deepEqual(world.spawned, []);
  assert.ok(result.status.entries.every((entry) => entry.state === 'pending'));
  assert.equal(result.exitCode, 0);
});

test('[Z-473] 状态文件每一步都写：开头就有；跑的时候写明在跑哪一项；结束时写明原因', async () => {
  const { deps, world } = harness({ results: {} });
  await runLoop(deps, new AbortController().signal, SMALL);
  assert.equal(world.statuses[0]?.phase, 'waiting');
  assert.ok(world.statuses.some((status) => status.phase === 'running' && status.current === 'a'));
  assert.equal(lastStatus(world).phase, 'ended');
  assert.equal(lastStatus(world).monitor, '测试');
});
