import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ReactElement } from 'react';
import { id } from '@product/protocol';
import { browserDeps, fragmentPort, secureRandom, type BrowserWindow, type MakeRoot, type RootContainer } from '../src/clock/browserEnv.js';
import { memoryStorage } from './support/storeHarness.js';

// Section 2.2: Browser environment (time, timer, random number, address, storage, rendering root)browserEnv.ts A bump.
// It's fake here.window Check "checked"performance, setTimeout, getRandomValues Use Node The real reality of the self.

interface FakeWindow extends BrowserWindow {
  hash: string;
  visibility: string;
  replaced: string[];
  listeners: { visibility: Set<() => void>; hashchange: Set<() => void> };
  frames: Map<number, () => void>;
  readonly root: RootContainer;
}

function fakeWindow(options: { hash?: string; local?: 'throws' | 'ok'; session?: 'throws' | 'ok'; noRoot?: boolean } = {}): FakeWindow {
  const listeners = { visibility: new Set<() => void>(), hashchange: new Set<() => void>() };
  const frames = new Map<number, () => void>();
  const local = memoryStorage();
  const session = memoryStorage();
  const rootElement: RootContainer = { nodeType: 1 };
  let nextFrame = 1;
  const win = {
    hash: options.hash ?? '',
    visibility: 'visible',
    replaced: [] as string[],
    listeners,
    frames,
    root: rootElement,
    document: {
      get visibilityState() { return win.visibility; },
      getElementById: (name: string) => (options.noRoot === true || name !== 'root' ? null : rootElement),
      addEventListener: (_type: 'visibilitychange', fn: () => void) => { listeners.visibility.add(fn); },
      removeEventListener: (_type: 'visibilitychange', fn: () => void) => { listeners.visibility.delete(fn); },
    },
    location: { get hash() { return win.hash; }, pathname: '/app/', search: '?x=1' },
    history: { replaceState: (_data: unknown, _unused: string, url: string) => { win.replaced.push(url); win.hash = url.includes('#') ? url.slice(url.indexOf('#')) : ''; } },
    get localStorage() { if (options.local === 'throws') throw new DOMException('denied', 'SecurityError'); return local; },
    get sessionStorage() { if (options.session === 'throws') throw new DOMException('denied', 'SecurityError'); return session; },
    addEventListener: (_type: 'hashchange', fn: () => void) => { listeners.hashchange.add(fn); },
    removeEventListener: (_type: 'hashchange', fn: () => void) => { listeners.hashchange.delete(fn); },
    requestAnimationFrame: (fn: (t: number) => void) => { const handle = nextFrame++; frames.set(handle, () => fn(0)); return handle; },
    cancelAnimationFrame: (handle: number) => { frames.delete(handle); },
  };
  return win;
}

const fakeRoot = (): { rendered: ReactElement[]; make: MakeRoot } => {
  const rendered: ReactElement[] = [];
  return { rendered, make: () => ({ render: (node) => { rendered.push(node); } }) };
};

test('[E-01] 本地时间：是毫秒时间戳且不倒退', () => {
  const env = browserDeps(fakeWindow(), fakeRoot().make).env;
  const a = env.localNow();
  const b = env.localNow();
  assert.ok(a > 1_700_000_000_000, `不像毫秒时间戳：${a}`);
  assert.ok(b >= a);
});

test('[E-01] 定时器：到点触发；清掉的不触发', async () => {
  const env = browserDeps(fakeWindow(), fakeRoot().make).env;
  const fired: string[] = [];
  const cancelled = env.setTimer(() => { fired.push('cancelled'); }, 5);
  env.clearTimer(cancelled);
  await new Promise<void>((resolve) => { env.setTimer(() => { fired.push('kept'); resolve(); }, 20); });
  assert.deepEqual(fired, ['kept']);
});

test('[E-01] 帧：请求和取消交给页面的 requestAnimationFrame', () => {
  const win = fakeWindow();
  const env = browserDeps(win, fakeRoot().make).env;
  let ran = 0;
  const handle = env.requestFrame(() => { ran += 1; });
  assert.equal(win.frames.size, 1);
  env.cancelFrame(handle);
  assert.equal(win.frames.size, 0);
  env.requestFrame(() => { ran += 1; });
  for (const run of [...win.frames.values()]) run();
  assert.equal(ran, 1);
});

test('[E-01] 可见性：随页面状态；订阅可以退订', () => {
  const win = fakeWindow();
  const env = browserDeps(win, fakeRoot().make).env;
  assert.equal(env.isVisible(), true);
  win.visibility = 'hidden';
  assert.equal(env.isVisible(), false);
  let calls = 0;
  const off = env.onVisibilityChange(() => { calls += 1; });
  for (const fn of [...win.listeners.visibility]) fn();
  off();
  assert.equal(win.listeners.visibility.size, 0);
  assert.equal(calls, 1);
});

test('[E-01] 随机数：在 [0, 1) 里，不是常数', () => {
  const random = secureRandom();
  const values = Array.from({ length: 64 }, () => random.next());
  assert.ok(values.every((value) => value >= 0 && value < 1));
  assert.ok(new Set(values).size > 32);
});

test('[E-01] 命令编号：合乎 cmd_ 加 26 位的格式，两次不同', () => {
  const { newCommandId } = browserDeps(fakeWindow(), fakeRoot().make);
  const a = newCommandId();
  const b = newCommandId();
  assert.equal(id('cmd').check(a).ok, true);
  assert.notEqual(a, b);
});

test('[E-01] 任务标识：由入口注入的标识生成器另取一个，格式 tsk_ 加 26 位，不是命令标识换前缀得来的', () => {
  const { newCommandId, newTaskId } = browserDeps(fakeWindow(), fakeRoot().make);
  const cmd = newCommandId();
  const a = newTaskId();
  const b = newTaskId();
  assert.equal(id('tsk').check(a).ok, true);
  assert.notEqual(a, b);
  assert.notEqual(a.slice('tsk_'.length), cmd.slice('cmd_'.length), '两种标识互相推不出来');
});

test('[E-01] 地址片段：读 location.hash；写用 replaceState 保留路径和查询，空片段只写路径', () => {
  const win = fakeWindow({ hash: '#/chat' });
  const port = fragmentPort(win);
  assert.equal(port.read(), '#/chat');
  port.write('#/tasks?task=x');
  assert.deepEqual(win.replaced, ['/app/?x=1#/tasks?task=x']);
  port.write('');
  assert.equal(win.replaced[1], '/app/?x=1');
  assert.equal(port.read(), '');
});

test('[E-01] 地址片段：外部改动（hashchange）通知订阅者，退订后不再通知', () => {
  const win = fakeWindow();
  const port = fragmentPort(win);
  let calls = 0;
  const off = port.onChange(() => { calls += 1; });
  for (const fn of [...win.listeners.hashchange]) fn();
  off();
  assert.equal(win.listeners.hashchange.size, 0);
  assert.equal(calls, 1);
});

test('[E-01] 本地存储取不到（隐私模式）：不给存储，界面偏好只在内存里', () => {
  assert.equal(browserDeps(fakeWindow({ local: 'throws' }), fakeRoot().make).storage, undefined);
  assert.notEqual(browserDeps(fakeWindow(), fakeRoot().make).storage, undefined);
});

test('[E-01] 渲染：画到 #root；页面里没有 #root 是缺陷，抛出', () => {
  const root = fakeRoot();
  const element = createElement('p');
  browserDeps(fakeWindow(), root.make).render(element);
  assert.deepEqual(root.rendered, [element]);
  assert.throws(() => browserDeps(fakeWindow({ noRoot: true }), root.make).render(element), /#root/);
});

test('[E-01] 客户端：造出带 whoami 和 login 的 ApiClient', () => {
  const win = fakeWindow();
  const deps = browserDeps(win, fakeRoot().make);
  const client = deps.createClient({ now: () => 1, setTimeout: () => 1, clearTimeout: () => undefined });
  assert.equal(typeof client.whoami, 'function');
  assert.equal(typeof client.login, 'function');
});

test('[E-01] 消息标识：入口注入，格式 msg_ 加 26 位，每次不同', () => {
  const { newMessageId } = browserDeps(fakeWindow(), fakeRoot().make);
  const a = newMessageId();
  assert.equal(id('msg').check(a).ok, true);
  assert.notEqual(a, newMessageId());
});

test('[E-01] exposeProbe：把探针挂到页面对象的 __displayStateProbe；没调用就什么都不挂', () => {
  const win = fakeWindow();
  const deps = browserDeps(win, fakeRoot().make);
  assert.equal(win.__displayStateProbe, undefined);
  const probe = { version: 1 as const, current: () => null, next: () => Promise.reject(new Error('x')), settled: () => Promise.reject(new Error('x')), motions: () => [], chatEntries: () => [] };
  deps.exposeProbe(probe);
  assert.equal(win.__displayStateProbe, probe);
});
