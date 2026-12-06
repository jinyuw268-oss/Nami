// Command Run and sandbox-watch Connection (06 Section 4.4 2 tranche):
// The exit logs, non-zero exits, and no presuming interceptions, wait 500 milliseconds, and the late ones are only handed over.reportLate"Acquire the record" doesn't mean "not stopped." It's out of packing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import type { DenialRecord, FsContext, LaunchRequest } from '@product/contracts';
import type { EpochMs, RunId } from '@product/protocol';
import { LATE_SETTLE_MS, startCommand, type DenialWatch } from '../src/command-run.js';
import { ExecToolError } from '../src/errors.js';
import type { LinkContext } from '../src/sandbox/watched.js';
import { lostLauncher } from './support/lost-launcher.js';
import { runEnv } from './support/run-env.js';

const AT = 5 as EpochMs;
const FROM_LOG: DenialRecord = { op: 'write', target: '/outside/a', via: 'os_log', at: AT };
const LATER: DenialRecord = { op: 'read', target: '/outside/b', via: 'os_log', at: AT };
const STDERR_HINT = [{ stream: 'stderr' as const, text: 'touch: /nowhere/x: Operation not permitted\n' }];

interface Stub {
  watch: DenialWatch;
  tracked: { runId: RunId; options: LinkContext }[];
  settled: number[];
  closed: number;
  released: number;
  late(records: DenialRecord[]): void;
}

/** Substitute: initial I was in the beginning.arriving- On the "waiting for the record."*/
function stub(plan: { initial?: DenialRecord[]; arriving?: DenialRecord[] } = {}): Stub {
  const state: Stub = {
    tracked: [], settled: [], closed: 0, released: 0, late: () => undefined,
    watch: { track: () => { throw new Error('尚未装好'); } },
  };
  const current = [...(plan.initial ?? [])];
  let onLate: ((records: DenialRecord[]) => void) | undefined;
  state.late = (records) => { onLate?.(records); };
  state.watch = {
    track: (runId, options) => {
      state.tracked.push({ runId, options });
      return {
        records: () => [...current],
        settle: (ms) => {
          state.settled.push(ms);
          current.push(...(plan.arriving ?? []));
          return Promise.resolve([...current]);
        },
        close: (callback) => {
          state.closed += 1;
          onLate = callback;
          return [...current];
        },
        release: () => { state.released += 1; },
      };
    },
  };
  return state;
}

function viaOf(records: readonly DenialRecord[]): string[] {
  return records.map((record) => `${record.via}:${record.target}`);
}

test('[06-4.4][Z-410] 第 2 档记录已经在：用它，不再叠第 3 档、不等；登记时带上受保护的位置（数据目录、安装位置）', async () => {
  const watch = stub({ initial: [FROM_LOG] });
  const env = runEnv({ launcher: { script: () => ({ output: STDERR_HINT, exitCode: 1 }) } });
  env.deps.watch = watch.watch;
  try {
    const result = await (await startCommand(env.deps, { command: 'x' }, env.context())).run.result;
    assert.deepEqual(viaOf(result.denials), ['os_log:/outside/a']);
    assert.deepEqual(watch.settled, []);
    assert.equal(watch.closed, 1);
    const tracked = watch.tracked[0];
    assert.ok(tracked !== undefined);
    assert.deepEqual(tracked.options.protectedRoots, [env.deps.machine.dataDir, env.deps.machine.appRoot]);
    assert.equal(tracked.options.writable?.(path.join(env.workspace, 'a.txt')), false, '策略里没有给可写位置，所以什么都不算可写');
  } finally { env.cleanup(); }
});

test('[06-4.4][Z-410] 非零退出、第 2 档还没记录、第 3 档也没推断出：最多再等 500 毫秒收记录，这段时间里到的算及时', async () => {
  const watch = stub({ arriving: [LATER] });
  const env = runEnv({ launcher: { script: () => ({ exitCode: 3 }) } });
  env.deps.watch = watch.watch;
  try {
    const result = await (await startCommand(env.deps, { command: 'x' }, env.context())).run.result;
    assert.deepEqual(watch.settled, [LATE_SETTLE_MS]);
    assert.equal(LATE_SETTLE_MS, 500);
    assert.deepEqual(viaOf(result.denials), ['os_log:/outside/b']);
  } finally { env.cleanup(); }
});

test('[06-4.4][Z-410] 等满了还没有记录：结果里就没有拦截记录（没收到只是没收到，调用方不得据此说“没被拦”）', async () => {
  const watch = stub();
  const env = runEnv({ launcher: { script: () => ({ exitCode: 3 }) } });
  env.deps.watch = watch.watch;
  try {
    const result = await (await startCommand(env.deps, { command: 'x' }, env.context())).run.result;
    assert.deepEqual(watch.settled, [LATE_SETTLE_MS]);
    assert.deepEqual(result.denials, []);
  } finally { env.cleanup(); }
});

test('[06-4.4][Z-410] 不等的几种：退出码为 0、第 3 档已推断出拦截、被超时结束、不进沙箱的运行', async () => {
  const watch = stub({ arriving: [LATER] });
  const env = runEnv({ launcher: { script: (request: LaunchRequest) => ({ output: request.args.join(' ').includes('hint') ? STDERR_HINT : [], exitCode: request.args.join(' ').includes('ok') ? 0 : 1 }) } });
  env.deps.watch = watch.watch;
  try {
    const succeeded = await (await startCommand(env.deps, { command: 'ok' }, env.context())).run.result;
    assert.deepEqual(succeeded.denials, []);
    const inferred = await (await startCommand(env.deps, { command: 'hint' }, env.context())).run.result;
    assert.deepEqual(viaOf(inferred.denials), ['inferred:/nowhere/x']);
    assert.deepEqual(watch.settled, [], '三条里没有一条需要等');
    const outside = await (await startCommand(env.deps, { command: 'hint' }, env.context({ sandbox: 'none' }))).run.result;
    assert.deepEqual(outside.denials, []);
    assert.equal(watch.tracked.length, 2, '不进沙箱的运行不登记');
  } finally { env.cleanup(); }
});

test('[06-4.4][Z-410] 结果定下以后才到的记录：交给 reportLate（带这次调用的上下文），不进这次的结果', async () => {
  const watch = stub();
  const late: { context: FsContext; records: DenialRecord[] }[] = [];
  const env = runEnv({ launcher: { script: () => ({ exitCode: 0 }) } });
  env.deps.watch = watch.watch;
  env.deps.reportLate = (context, records) => { late.push({ context, records }); };
  try {
    const context = env.context();
    const result = await (await startCommand(env.deps, { command: 'x' }, context)).run.result;
    assert.deepEqual(result.denials, []);
    watch.late([LATER]);
    assert.equal(late.length, 1);
    assert.equal(late[0]?.context.toolCallId, context.toolCallId);
    assert.deepEqual(viaOf(late[0]?.records ?? []), ['os_log:/outside/b']);
    assert.deepEqual(result.denials, []);
  } finally { env.cleanup(); }
});

test('[06-4.4] 启动不成：登记收回（不会有迟到的记录再来叫）', async () => {
  const watch = stub();
  const env = runEnv({ launcher: { script: () => ({ setupError: '规则编译不过' }) } });
  env.deps.watch = watch.watch;
  try {
    await assert.rejects(startCommand(env.deps, { command: 'x' }, env.context()), (error: unknown) => error instanceof ExecToolError && error.code === 'sandbox_setup_failed');
    assert.equal(watch.released, 1);
  } finally { env.cleanup(); }
});

test('[06-4.5][Z-409][Z-410] 包装进程中途没了：result 以 sandbox_wrapper_lost 拒绝，写“命令可能已经运行，结果未知”，带收掉的孤儿数和没收掉的；不当“没运行”也不当“失败”', async () => {
  const watch = stub();
  const env = runEnv();
  env.deps.launcher = lostLauncher(2, [{ pid: 9, command: 'sleep 99' }]);
  env.deps.watch = watch.watch;
  try {
    const started = await startCommand(env.deps, { command: 'x' }, env.context());
    await assert.rejects(started.run.result, (error: unknown) => {
      assert.ok(error instanceof ExecToolError);
      assert.equal(error.code, 'sandbox_wrapper_lost');
      assert.match(error.message, /命令可能已经运行，结果未知/);
      assert.equal(error.reaped, 2);
      assert.deepEqual(error.leftovers, [{ pid: 9, command: 'sleep 99' }]);
      assert.ok(error.output !== undefined, '失败前收到的输出照样存下');
      return true;
    });
    assert.equal(watch.released, 1);
    assert.equal(env.network.ended, 1, '联网登记也收回');
  } finally { env.cleanup(); }
});
