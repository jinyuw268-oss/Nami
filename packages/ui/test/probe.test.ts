import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ConnectionState } from '@product/client';
import { createWorldProjection, type AgentState, type WorldState } from '@product/projection';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import type { HelloFrame } from '../src/store/store.js';
import { createDisplayStateProbe, probeRequested } from '../src/probe/probe.js';
import { defaultLocalState } from '../src/store/local.js';
import { emptyPlanCard } from '../src/store/select/planCard.js';
import type { StoreSnapshot } from '../src/store/store.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { approval, assignment, ids, instruction, question, task, toolCall, tracked, world } from './support/chatFixtures.js';

// 07 Section 15: Show Status Export (DisplayStateProbe) a minimum. A snapshot of each frame of the read-only-status container of the probe;
// Here's a fake status container.getSnapshot, subscribe) Plus the real image clock, the frame is manually driven by a false environment ()CR-08).

function agentState(): AgentState {
  return {
    spec: tracked({ agentId: ids.agent } as never, 1), archived: false, seat: tracked(null, 1), open: [], waits: {}, takeover: tracked(null, 1), memoryHead: tracked(null, 1), memoryChangeCount: 0,
  };
}

function rig(initial: WorldState, options: { capacity?: number; connection?: ConnectionState; hello?: HelloFrame | null } = {}) {
  const env = createFakeEnv(1_000_000);
  const clock = createFrameClock(env, createServerClock());
  let state = initial;
  let connection: ConnectionState = options.connection ?? { kind: 'live' };
  let local = defaultLocalState();
  let hello: HelloFrame | null = options.hello ?? null;
  let snapshot: StoreSnapshot<WorldState> | undefined;
  const subs = new Set<() => void>();
  const build = (now: number): StoreSnapshot<WorldState> => ({
    world: { ...createWorldProjection().initial(), ...state, headSeq: 20 }, headSeq: 20, ready: true, hello: hello, connection, serverOffsetMs: 0, live: {}, local,
    models: [], mode: { kind: 'live', speed: 1 }, now, fault: null, planCard: emptyPlanCard,
  });
  snapshot = build(clock.now());
  clock.onFrame((now) => { snapshot = build(now); for (const fn of [...subs]) fn(); return { next: null }; });
  const store = { getSnapshot: () => snapshot ?? build(0), subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; } };
  const probe = createDisplayStateProbe<WorldState>({ store, clock, env, worldOf: (w) => w, formatTime: (at) => `T${at}`, ...(options.capacity === undefined ? {} : { capacity: options.capacity }) });
  return {
    env, clock, probe,
    paint(next?: { world?: WorldState; connection?: ConnectionState; local?: typeof local; hello?: HelloFrame | null }) {
      if (next?.hello !== undefined) hello = next.hello;
      if (next?.world !== undefined) state = next.world;
      if (next?.connection !== undefined) connection = next.connection;
      if (next?.local !== undefined) local = next.local;
      clock.invalidate('event');
      env.runFrame();
    },
  };
}

const basic = (): WorldState => world({
  tasks: { [ids.root]: task(ids.root, 2) },
  assignments: { [ids.asg(1)]: assignment(1, 5, 'running') },
});

test('[E-01] 版本和方法：只有读的方法，没有发命令的', () => {
  const { probe } = rig(basic());
  assert.equal(probe.version, 1);
  assert.deepEqual(Object.keys(probe).sort(), ['chatEntries', 'current', 'motions', 'next', 'settled', 'stop', 'version']);
});

test('[E-01] current：还没画过是 null；画过以后是最近一帧，帧号从 1 起每帧加 1，带服务器时间、本地时间、序号、连接、视图', () => {
  const r = rig(basic());
  assert.equal(r.probe.current(), null);
  r.paint();
  const first = r.probe.current();
  assert.equal(first?.frameId, 1);
  assert.equal(first?.headSeq, 20);
  assert.equal(first?.connection, 'live');
  assert.equal(first?.view, 'chat');
  assert.equal(first?.rootTaskId, ids.root);
  assert.equal(first?.mode, 'live');
  assert.equal(first?.speed, 1);
  assert.equal(first?.at, 1_000_000);
  assert.equal(first?.wallAt, 1_000_000);
  r.env.advance(40);
  r.paint({ connection: { kind: 'disconnected', since: 1_000_000, attempt: 1 } });
  assert.equal(r.probe.current()?.frameId, 2);
  assert.equal(r.probe.current()?.connection, 'disconnected');
  assert.equal(r.probe.current()?.wallAt, 1_000_040);
});

test('[E-01] 帧能原样序列化（Playwright 经 JSON 取走），不带函数、不带凭据', () => {
  const r = rig(world({ ...basic(), toolCalls: { [ids.call(1)]: toolCall(1, 8, 'running', ids.asg(1)) }, agents: { [ids.agent]: agentState() } }));
  r.paint();
  const frame = r.probe.current();
  // structuredClone When you encounter a function, the class example throws away: you can clone and you can pass.Playwright Take it as it is.
  assert.deepEqual(structuredClone(frame), frame);
  assert.deepEqual(structuredClone(r.probe.chatEntries()), r.probe.chatEntries());
  assert.equal(typeof JSON.stringify(frame), 'string');
});

test('[E-01] 帧里带 agents[]（逻辑见 probeActivity 的测试，取 deriveDisplay）：在职的列出来，手上有进行中的委派就是工作中；断开时全是 unknown', () => {
  const w = world({ ...basic(), agents: { [ids.agent]: agentState() } });
  const r = rig(w);
  r.paint();
  assert.deepEqual(r.probe.current()?.agents, [{ agentId: ids.agent, activity: 'working', activityRef: null, basis: [1, 5], display: { kind: 'working' } }]);
  r.paint({ connection: { kind: 'disconnected', since: 1, attempt: 1, lastFrameAt: 999_000 } });
  assert.deepEqual(r.probe.current()?.agents, [{ agentId: ids.agent, activity: 'unknown', activityRef: null, basis: [], display: { kind: 'unreachable' } }]);
});

test('[E-01] chatEntries：当前根任务的条目；工具调用带 toolCallId 和状态，审批嵌在调用上不单列，提问带状态', () => {
  const w = world({
    ...basic(),
    toolCalls: { [ids.call(1)]: toolCall(1, 8, 'awaiting_approval', ids.asg(1), ids.apr(1)) },
    approvals: { [ids.apr(1)]: approval(1, 8) },
    messages: { [ids.msg(1)]: question(1, 4, 'voided', ids.asg(1)), [ids.msg(2)]: question(2, 9, 'pending', ids.asg(1)) },
  });
  const r = rig(w);
  r.paint();
  const entries = r.probe.chatEntries();
  assert.deepEqual(entries.map((entry) => entry.kind), ['user_request', 'question', 'assignment', 'tool_call', 'question']);
  const call = entries.find((entry) => entry.kind === 'tool_call');
  assert.deepEqual(call, { kind: 'tool_call', key: `tcl:${ids.call(1)}`, seqs: [8], toolCallId: ids.call(1), approvalId: ids.apr(1), status: 'awaiting_approval' });
  const questions = entries.filter((entry) => entry.kind === 'question');
  assert.deepEqual(questions.map((entry) => [entry.messageId, entry.status, entry.seqs]), [[ids.msg(1), 'voided', [4]], [ids.msg(2), 'pending', [9]]]);
  assert.equal(entries.some((entry) => entry.kind === 'approval'), false);
});

test('[E-01] chatEntries：补充指示带 seen（Agent 看到了没有），验收脚本据此断言', () => {
  const r = rig(world({ ...basic(), instructions: { 11: instruction(11, '先看 docs', { includedIn: { callId: 'mcl_1' as never, seq: 12 } }), 13: instruction(13, '再看 src') } }));
  r.paint();
  const items = r.probe.chatEntries().filter((entry) => entry.kind === 'instruction');
  assert.deepEqual(items, [
    { kind: 'instruction', key: 'ins:11', seqs: [11], seen: true },
    { kind: 'instruction', key: 'ins:13', seqs: [13], seen: false },
  ]);
});

test('[E-01] chatEntries：没有任务时是空数组', () => {
  const r = rig(world({}));
  r.paint();
  assert.deepEqual(r.probe.chatEntries(), []);
  assert.equal(r.probe.current()?.rootTaskId, null);
});

test('[E-01] 环形缓冲：只留最近 capacity 帧；next 在要的帧已被挤掉时给最老的、比它新的那一帧', async () => {
  const r = rig(basic(), { capacity: 3 });
  for (let i = 0; i < 5; i += 1) r.paint();
  assert.equal(r.probe.current()?.frameId, 5);
  assert.equal((await r.probe.next(0, 10)).frameId, 3);
  assert.equal((await r.probe.next(3, 10)).frameId, 4);
});

test('[E-01] next：还没有更新的帧就等下一帧画完；超时就拒绝并写明等了什么', async () => {
  const r = rig(basic());
  r.paint();
  const waiting = r.probe.next(1, 500);
  r.paint();
  assert.equal((await waiting).frameId, 2);
  const late = r.probe.next(2, 500);
  const outcome = assert.rejects(late, /等下一帧.*500 毫秒/);
  r.env.advance(500);
  await outcome;
  assert.equal(r.env.pendingTimers, 0, '超时后不留定时器');
});

test('[E-01] next：等到帧后清掉自己的定时器', async () => {
  const r = rig(basic());
  r.paint();
  const waiting = r.probe.next(1, 500);
  assert.equal(r.env.pendingTimers, 1);
  r.paint();
  await waiting;
  assert.equal(r.env.pendingTimers, 0);
});

test('[E-01] settled：画面时钟空闲就立刻给最近一帧；有帧排着就等它画完', async () => {
  const r = rig(basic());
  r.paint();
  assert.equal((await r.probe.settled(500)).frameId, 1);
  r.clock.invalidate('event');
  let got: number | undefined;
  const pending = r.probe.settled(500).then((frame) => { got = frame.frameId; });
  await Promise.resolve();
  assert.equal(got, undefined);
  r.env.runFrame();
  await pending;
  assert.equal(got, 2);
});

test('[E-01] settled：一直在动画就一直不空闲，超时拒绝', async () => {
  const env = createFakeEnv(1_000_000);
  const clock = createFrameClock(env, createServerClock());
  clock.onFrame(() => ({ next: 'animating' }));
  const subs = new Set<() => void>();
  clock.onFrame(() => { for (const fn of [...subs]) fn(); return { next: null }; });
  const store = {
    getSnapshot: () => ({ world: { ...createWorldProjection().initial(), headSeq: 0 }, headSeq: 0, ready: true, hello: null, connection: { kind: 'live' as const }, serverOffsetMs: 0, live: {}, local: defaultLocalState(), models: [], mode: { kind: 'live' as const, speed: 1 }, now: 0, fault: null, planCard: emptyPlanCard }),
    subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
  };
  const probe = createDisplayStateProbe<WorldState>({ store, clock, env, worldOf: (w) => w, formatTime: (at) => `T${at}` });
  clock.invalidate('local');
  env.runFrame();
  env.runFrame();
  const outcome = assert.rejects(probe.settled(300), /等画面时钟空闲.*300 毫秒/);
  env.advance(300);
  await outcome;
});

test('[E-01] 还没有任何帧时 settled 等到第一帧；motions 阶段 1 没有动作，是空数组', async () => {
  const r = rig(basic());
  const pending = r.probe.settled(500);
  r.paint();
  assert.equal((await pending).frameId, 1);
  assert.deepEqual(r.probe.motions(), []);
});

test('[E-01] stop 以后不再记帧', () => {
  const r = rig(basic());
  r.paint();
  r.probe.stop();
  r.paint();
  assert.equal(r.probe.current()?.frameId, 1);
});

test('[E-01] 只有地址片段带 probe=1 才开（15.3）：别的写法、probe=0、没写都不开；和视图、选中并存', () => {
  assert.equal(probeRequested('#/chat?probe=1'), true);
  assert.equal(probeRequested('#probe=1'), true);
  assert.equal(probeRequested('#/tasks?agent=agt_01234567890123456789012345&probe=1'), true);
  for (const off of ['', '#', '#/chat', '#/chat?probe=0', '#/chat?probe=true', '#/chat?xprobe=1', '#probe=11', '#/chat?probe']) assert.equal(probeRequested(off), false, off);
});

const HELLO: HelloFrame = {
  kind: 'hello', protocol: 1, serverTime: 1_000_000, headSeq: 20, projectionVersion: createWorldProjection().projectionVersion, transport: 'loopback', session: { scope: 'desktop' },
  components: { components: [], assembly: { source: 'data_dir', revision: 1, drift: false } }, clock: { kind: 'live' }, warnings: [],
};

test('[E-01] 横幅（07 第 4 节、第 15.1 节）：帧里 banners 是页面上这一刻的横幅，每条有稳定的 id、色调、文字、能否关；没有横幅是空数组', () => {
  const r = rig(basic(), { hello: HELLO });
  r.paint();
  assert.deepEqual(r.probe.current()?.banners, []);
});

test('[E-01] 横幅：断开时有 disconnected，文字带最后一次更新的时间；重新连上就没有了', () => {
  const r = rig(basic(), { hello: HELLO });
  r.paint({ connection: { kind: 'disconnected', since: 1_000_000, attempt: 1, lastFrameAt: 999_000 } });
  const banner = r.probe.current()?.banners.find((b) => b.id === 'disconnected');
  assert.equal(banner?.tone, 'gray');
  assert.equal(banner?.closable, false);
  assert.match(banner?.text ?? '', /T999000/);
  r.paint({ connection: { kind: 'live' } });
  assert.deepEqual(r.probe.current()?.banners, []);
});

test('[E-01] 横幅：数据目录权限的警告（hello.warnings 带 data_dir_permissions，桌面会话）出现一条 data_dir_permissions，红色；手机会话不显示', () => {
  const r = rig(basic(), { hello: { ...HELLO, warnings: ['data_dir_permissions'] } });
  r.paint();
  const banner = r.probe.current()?.banners.find((b) => b.id === 'data_dir_permissions');
  assert.equal(banner?.tone, 'red');
  assert.match(banner?.text ?? '', /数据目录/);
  r.paint({ hello: { ...HELLO, warnings: ['data_dir_permissions'], session: { scope: 'device' } as never } });
  assert.equal(r.probe.current()?.banners.some((b) => b.id === 'data_dir_permissions'), false);
});

test('[P2-13] 帧带 inbox（07 第 8.1、15.1 节）：没有待处理是空数组；还开着的审批按 InboxItem 放进去', () => {
  const empty = rig(basic());
  empty.paint();
  assert.deepEqual(empty.probe.current()?.inbox, []);
  const w = world({ ...basic(), approvals: { [ids.apr(1)]: approval(1, 8) } });
  const r = rig(w);
  r.paint();
  assert.deepEqual(r.probe.current()?.inbox, [{ kind: 'approval', approvalId: ids.apr(1), since: 8_000 }]);
});

test('[E-01] 横幅：被拒绝时带错误码（detail）；帧里的横幅能原样序列化', () => {
  const r = rig(basic(), { hello: HELLO });
  r.paint({ connection: { kind: 'rejected', code: 'bad_origin', message: '不接受这个来源' } as never });
  const banner = r.probe.current()?.banners.find((b) => b.id === 'rejected');
  assert.equal(banner?.detail, 'bad_origin');
  assert.deepEqual(structuredClone(r.probe.current()), r.probe.current());
});
