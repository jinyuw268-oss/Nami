import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolExecContext, ToolOutcome } from '@product/contracts';
import { FakeClock } from '@product/testkit';
import { executeTool, INTERRUPT_GRACE_MS, type ExecEnd } from '../src/tools/index.js';
import { AGENT, fakeTool, TOOLSET_CTX } from './tools-support.js';

const CTX: Omit<ToolExecContext, 'signal'> = {
  agentId: AGENT.agentId, assignmentId: TOOLSET_CTX.assignment.assignmentId, toolCallId: 'tcl_01JD0000000000000000000001',
  rootTaskId: 'tsk_01JD0000000000000000000001', layers: ['fs'], workspace: '/w', emitOutput: () => undefined,
  blobs: { put: () => Promise.reject(new Error('不用')), stage: () => Promise.reject(new Error('不用')), open: () => Promise.reject(new Error('不用')) },
};
const EDIT = { op: 'modify', path: '/w/a.txt' } as const;
const done = (text: string, extra: Partial<ToolOutcome> = {}): ToolOutcome => ({ ok: true, content: [{ kind: 'text', text }], effectsComplete: true, ...extra });

/** Waiting for the tools to be in your own hands.signal The top is stopped, the stop is stopped and the changes made are returned.*/
const stoppable = (): ((args: unknown, ctx: ToolExecContext) => Promise<ToolOutcome>) => (_args, ctx) => new Promise((resolve) => {
  ctx.signal.addEventListener('abort', () => resolve(done('停了', { effects: [EDIT] })), { once: true });
});

async function run(tool: ReturnType<typeof fakeTool>, clock: FakeClock, signal: AbortSignal, steps: (() => void | Promise<void>)[] = []): Promise<ExecEnd> {
  const pending = executeTool(tool, {}, CTX, signal, clock);
  for (const step of steps) await step();
  return pending;
}

test('工具正常做完：交回它的结果和耗时', async () => {
  const clock = new FakeClock();
  const tool = fakeTool('fs_read', { execute: async (_a, ctx) => { await clock.sleep(1200, ctx.signal); return done('好了'); } });
  const end = await run(tool, clock, new AbortController().signal, [() => clock.advance(1200)]);
  assert.deepEqual(end, { kind: 'outcome', outcome: done('好了'), durationMs: 1200 });
});

test('超时、interrupt 为 abort：立刻叫停工具，收尾交回了改动的记为 partial', async () => {
  const clock = new FakeClock();
  const tool = fakeTool('fs_write', { interrupt: 'abort', timeoutMs: 3000, execute: stoppable() });
  const end = await run(tool, clock, new AbortController().signal, [() => clock.advance(3000)]);
  assert.equal(end.kind, 'interrupted');
  assert.ok(end.kind === 'interrupted');
  assert.equal(end.error.kind, 'timeout');
  assert.equal(end.cause, 'timeout');
  assert.equal(end.outcome, 'partial');
  assert.deepEqual(end.effects, [EDIT]);
});

test('实现了 timeoutFor 的按参数算出的值计时，不看 timeoutMs', async () => {
  const clock = new FakeClock();
  const tool = fakeTool('cmd_run', { interrupt: 'abort', timeoutMs: 60_000, timeoutFor: () => 2000, execute: stoppable() });
  const end = await run(tool, clock, new AbortController().signal, [() => clock.advance(2000)]);
  assert.ok(end.kind === 'interrupted');
  assert.equal(end.error.kind, 'timeout');
  assert.equal(end.durationMs, 2000);
});

test('等派发批准时停表：holdTimeout 到恢复之间不算，恢复后接着算剩余的时间', async () => {
  const clock = new FakeClock();
  let resume: (() => void) | undefined;
  const tool = fakeTool('web_click', {
    interrupt: 'abort', timeoutMs: 3000,
    execute: (args, ctx) => {
      void clock.sleep(1000, new AbortController().signal).then(() => { resume = ctx.holdTimeout?.(); }); // Different: Simulation 06 Hanging on execution
      return stoppable()(args, ctx);
    },
  });
  let settled = false;
  const pending = executeTool(tool, {}, CTX, new AbortController().signal, clock).then((end) => { settled = true; return end; });
  await clock.advance(1000);
  assert.ok(resume !== undefined);
  await clock.advance(60_000);
  assert.equal(settled, false);
  resume();
  await clock.advance(1999);
  assert.equal(settled, false);
  await clock.advance(1);
  const end = await pending;
  assert.ok(end.kind === 'interrupted');
  assert.equal(end.error.kind, 'timeout');
});

test('停止、interrupt 为 finish：5 秒内做完就照常算做完', async () => {
  const clock = new FakeClock();
  const stop = new AbortController();
  const tool = fakeTool('fs_read', { execute: async () => { await clock.sleep(3000, new AbortController().signal); return done('做完了'); } });
  const end = await run(tool, clock, stop.signal, [() => clock.advance(1000), () => stop.abort('stop'), () => clock.advance(2000)]);
  assert.equal(end.kind, 'outcome');
});

test('接管、interrupt 为 finish：5 秒后还没结束就不再等，结果算不知道做没做，工具的 signal 被触发', async () => {
  const clock = new FakeClock();
  const stop = new AbortController();
  let toolSignal: AbortSignal | undefined;
  const tool = fakeTool('fs_read', { execute: (_a, ctx) => { toolSignal = ctx.signal; return new Promise<ToolOutcome>(() => undefined); } });
  const end = await run(tool, clock, stop.signal, [() => clock.advance(10), () => stop.abort('takeover'), () => clock.advance(INTERRUPT_GRACE_MS)]);
  assert.ok(end.kind === 'interrupted');
  assert.equal(end.error.kind, 'cancelled');
  assert.equal(end.cause, 'takeover');
  assert.equal(end.outcome, 'unknown');
  assert.equal(toolSignal?.aborted, true);
  assert.equal(clock.pending(), 0);
});

test('工具抛出：记为 exception，结果不知道', async () => {
  const clock = new FakeClock();
  const tool = fakeTool('fs_read', { execute: () => Promise.reject(new Error('坏了')) });
  const end = await run(tool, clock, new AbortController().signal);
  assert.deepEqual(end, { kind: 'interrupted', error: { kind: 'exception', message: '坏了' }, outcome: 'unknown', durationMs: 0 });
  assert.equal(clock.pending(), 0);
});

test('开始前就已叫停：interrupt 为 abort 的工具立刻收到叫停，没改动记为 not_done', async () => {
  const clock = new FakeClock();
  const stop = new AbortController();
  stop.abort('urgent_instruction');
  const tool = fakeTool('fs_write', { interrupt: 'abort', execute: (_a, ctx) => new Promise((resolve) => {
    ctx.signal.addEventListener('abort', () => resolve(done('没做')), { once: true });
  }) });
  const end = await run(tool, clock, stop.signal);
  assert.ok(end.kind === 'interrupted');
  assert.equal(end.cause, 'urgent_instruction');
  assert.equal(end.outcome, 'not_done');
});
