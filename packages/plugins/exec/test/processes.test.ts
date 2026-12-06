import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, ProcessId, ToolCallId } from '@product/protocol';
import { SeededIds } from '@product/testkit';
import { BackgroundProcesses, MAX_BACKGROUND_PER_AGENT, type ProcessReporter } from '../src/processes.js';
import { ExecToolError } from '../src/errors.js';
import { runEnv, type RunEnv } from './support/run-env.js';

const OTHER = 'agt_2' as AgentId;
const ME = 'agt_1' as AgentId;

function setup(options: Parameters<typeof runEnv>[0] = { launcher: { script: () => ({ holdOpen: true }) } }): {
  env: RunEnv; processes: BackgroundProcesses; started: unknown[]; exited: Parameters<ProcessReporter['exited']>[0][]; close(): Promise<void>;
} {
  const env = runEnv(options);
  const started: unknown[] = [];
  const exited: Parameters<ProcessReporter['exited']>[0][] = [];
  const reporter: ProcessReporter = { started: (info) => { started.push(info); }, exited: (info) => { exited.push(info); } };
  const processes = new BackgroundProcesses(env.deps, reporter, new SeededIds({ seed: 5, clock: env.clock }));
  // End: All that's running is over. The output file is closed and the directory is deleted.
  const close = async (): Promise<void> => { await processes.endAll(ME); await processes.endAll(OTHER); env.cleanup(); };
  return { env, processes, started, exited, close };
}

const tick = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });

/**
 * Let the event cycle until conditions are set.
 * The maximum is 60 seconds by the wall.
 */
async function until(condition: () => boolean): Promise<void> {
  const deadline = process.hrtime.bigint() + 60_000_000_000n;
  while (!condition() && process.hrtime.bigint() < deadline) await tick();
  assert.ok(condition(), '等了 60 秒，仍然等不到');
}

test('[06-3.4] BackgroundProcesses：启动记 started（含 sandbox、命令原文），cmd_output 从偏移读最近输出，nextOffset 接着读', async () => {
  const { close, env, processes, started } = setup();
  try {
    const { processId } = await processes.start({ command: 'server', background: { name: 'dev' } }, 'dev', env.context());
    assert.deepEqual(started.map((info) => (info as { name: string; command: string; sandbox: string }).sandbox), ['enforce']);
    env.launcher.processes[0]?.emit('stdout', 'listening\n');
    await until(() => processes.read(ME, processId, 0)?.nextOffset === 10);
    const first = processes.read(ME, processId, 0);
    assert.deepEqual([first?.text, first?.startOffset, first?.nextOffset, first?.running], ['listening\n', 0, 10, true]);
    env.launcher.processes[0]?.emit('stdout', 'second\n');
    await until(() => processes.read(ME, processId, 0)?.nextOffset === 17);
    const next = processes.read(ME, processId, first?.nextOffset ?? 0);
    assert.deepEqual([next?.text, next?.startOffset, next?.nextOffset], ['second\n', 10, 17]);
    assert.equal(processes.read(ME, processId, 999)?.text, '', '超过末尾按末尾算');
  } finally { await close(); }
});

test('[06-3.4] BackgroundProcesses：窗口只留最后 1 MB，更早的读不到时 missedBytes 说清丢了多少', async () => {
  const { close, env, processes } = setup({ launcher: { script: () => ({ holdOpen: true }) } });
  try {
    const { processId } = await processes.start({ command: 'noisy' }, 'noisy', env.context());
    const chunk = 'x'.repeat(1024 * 1024);
    env.launcher.processes[0]?.emit('stdout', chunk);
    env.launcher.processes[0]?.emit('stdout', 'tail');
    await until(() => processes.read(ME, processId, 0)?.nextOffset === 1024 * 1024 + 4);
    const read = processes.read(ME, processId, 0);
    assert.equal(read?.missedBytes, 4);
    assert.equal(read?.startOffset, 4);
    assert.equal(read?.nextOffset, 1024 * 1024 + 4);
  } finally { await close(); }
});

test('[06-3.3] BackgroundProcesses：每个 Agent 最多 3 个同时在跑，并发启动也不越线；结束一个就能再起；别的 Agent 不受影响', async () => {
  const { close, env, processes } = setup();
  try {
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map((n) => processes.start({ command: `s${n}` }, `s${n}`, env.context())));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, MAX_BACKGROUND_PER_AGENT);
    const refused = results.find((r) => r.status === 'rejected');
    assert.ok(refused?.status === 'rejected' && refused.reason instanceof ExecToolError && refused.reason.code === 'process_limit');
    const firstId = (results[0] as PromiseFulfilledResult<{ processId: ProcessId }>).value.processId;
    await processes.stop(ME, firstId);
    await processes.start({ command: 'again' }, 'again', env.context());
    assert.equal(processes.runningCount(ME), 3);
    const other = await processes.start({ command: 'theirs' }, 'theirs', { ...env.context(), agentId: OTHER });
    assert.ok(other.processId);
  } finally { await close(); }
});

test('[06-3.3] BackgroundProcesses：cmd_stop 只认自己起的：别的 Agent 的、认不出的都返回 undefined；停了写 exited，reason 为 stopped', async () => {
  const { close, env, processes, exited } = setup();
  try {
    const mine = await processes.start({ command: 'server' }, 'dev', env.context());
    assert.equal(await processes.stop(OTHER, mine.processId), undefined);
    assert.equal(processes.read(OTHER, mine.processId, 0), undefined, '读也一样，不泄露别人的进程是否存在');
    assert.equal(await processes.stop(ME, 'prc_missing' as ProcessId), undefined);
    const outcome = await processes.stop(ME, mine.processId);
    assert.deepEqual([outcome?.exitCode, outcome?.signal, outcome?.killed], [null, 'SIGTERM', 'graceful']);
    await until(() => exited.length === 1);
    assert.deepEqual(exited.map((info) => [info.processId, info.reason]), [[mine.processId, 'stopped']]);
    const again = await processes.stop(ME, mine.processId);
    assert.equal(again?.killed, 'no', '已经结束了的再停：说明它已退出，不报错');
    assert.equal(processes.read(ME, mine.processId, 0)?.running, false);
  } finally { await close(); }
});

test('[06-3.4] BackgroundProcesses：自己退出写 exited（reason exited，带 reaped、leftovers）；读到的最后输出含残缺字时按退出收尾，不留悬着的半个字', async () => {
  const { close, env, processes, exited } = setup({ launcher: { script: () => ({ holdOpen: true, reaped: 2, leftovers: [{ pid: 7, command: 'sleep 9' }] }) } });
  try {
    const { processId } = await processes.start({ command: 'x' }, 'x', env.context());
    env.launcher.processes[0]?.stdout.push(Uint8Array.from([0x61, 0xe5, 0xad]));
    await until(() => processes.read(ME, processId, 0)?.text === 'a');
    assert.equal(processes.read(ME, processId, 0)?.text, 'a', '进程还在写：不完整的字留到下次');
    env.launcher.processes[0]?.finish({ exitCode: 3 });
    await until(() => exited.length > 0);
    const final = processes.read(ME, processId, 0);
    assert.deepEqual([final?.text, final?.running, final?.exitCode], ['a\ufffd', false, 3]);
    assert.deepEqual(exited.map((info) => [info.reason, info.reaped, info.leftovers]), [['exited', 2, [{ pid: 7, command: 'sleep 9' }]]]);
  } finally { await close(); }
});

test('[06-3.4] BackgroundProcesses：委派结束时 endAll 结束这个 Agent 还在跑的，reason 为 assignment_ended，别的 Agent 的不动', async () => {
  const { close, env, processes, exited } = setup();
  try {
    await processes.start({ command: 'a' }, 'a', env.context());
    await processes.start({ command: 'b' }, 'b', env.context());
    const theirs = await processes.start({ command: 'c' }, 'c', { ...env.context(), agentId: OTHER, toolCallId: 'tcl_9' as ToolCallId });
    assert.equal(await processes.endAll(ME), 2);
    await until(() => exited.length === 2);
    assert.deepEqual(exited.map((info) => info.reason), ['assignment_ended', 'assignment_ended']);
    assert.equal(processes.runningCount(OTHER), 1);
    assert.equal(processes.read(OTHER, theirs.processId, 0)?.running, true);
  } finally { await close(); }
});

test('[06b-6.4] BackgroundProcesses：进程起来后才发现启动失败：原因写进输出窗口，按已退出收尾并写 exited（带失败前收到的输出），cmd_stop 当作自己退出', async () => {
  const { close, env, processes, exited } = setup({ launcher: { script: () => ({ output: [{ stream: 'stderr', text: 'bad_spec\n' }], exitedError: '规则编译不过', holdOpen: true }) } });
  try {
    const { processId } = await processes.start({ command: 'x' }, 'x', env.context());
    await until(() => (processes.read(ME, processId, 0)?.text ?? '').includes('bad_spec'));
    env.launcher.processes[0]?.finish();
    await until(() => exited.length > 0);
    const read = processes.read(ME, processId, 0);
    assert.equal(read?.running, false);
    assert.match(read?.text ?? '', /bad_spec/);
    assert.match(read?.text ?? '', /启动失败：规则编译不过/);
    assert.deepEqual(exited.map((info) => [info.reason, info.exitCode, info.signal]), [['exited', null, null]]);
    const stopped = await processes.stop(ME, processId);
    assert.deepEqual([stopped?.exitCode, stopped?.killed], [null, 'no']);
  } finally { await close(); }
});
