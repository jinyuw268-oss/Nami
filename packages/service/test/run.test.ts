import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { BuiltinPlugin } from '@product/contracts';
import { coreEventCatalog, parseServiceToShellLine, SERVICE_EXIT, type ServiceToShell } from '@product/protocol';
import { secretsPlugin } from '@product/secrets';
import { FakeClock, fakeSecret, MemoryJournal, SeededIds, SeededRandom, tempDir } from '@product/testkit';
import { runService, ServiceStartError, stopInOrder, type ServiceIo, type ServiceSetup, type ServiceSources } from '../src/index.js';
import { requiredArgs } from './required-args.js';

const CODE = `lgc_${'k'.repeat(43)}`;

class FakeIo implements ServiceIo {
  readonly cwd = '/';
  readonly pid = 4242;
  readonly out: ServiceToShell[] = [];
  readonly notices: string[] = [];
  #chunk: (text: string) => void = () => undefined;
  #signal: () => void = () => undefined;
  #waiters: { type: ServiceToShell['type']; resolve: (m: ServiceToShell) => void }[] = [];

  readonly argv: readonly string[];
  readonly stdinIsTerminal = false;

  constructor(argv: readonly string[]) {
    this.argv = argv;
  }

  write(text: string): void {
    for (const line of text.split('\n').filter((l) => l !== '')) {
      const parsed = parseServiceToShellLine(line);
      assert.ok(parsed.ok, line);
      this.out.push(parsed.value);
      for (const w of this.#waiters.filter((x) => x.type === parsed.value.type)) w.resolve(parsed.value);
      this.#waiters = this.#waiters.filter((x) => x.type !== parsed.value.type);
    }
  }
  notice(text: string): void { this.notices.push(text); }
  onInput(chunk: (text: string) => void): void { this.#chunk = chunk; }
  onSignal(handler: () => void): void { this.#signal = handler; }
  exit(code: number): never { throw new Error(`测试里不该退出进程（${code}）`); }
  feed(message: object): void { this.#chunk(`${JSON.stringify(message)}\n`); }
  signal(): void { this.#signal(); }
  next<T extends ServiceToShell['type']>(type: T): Promise<Extract<ServiceToShell, { type: T }>> {
    const seen = this.out.find((m): m is Extract<ServiceToShell, { type: T }> => m.type === type);
    if (seen !== undefined) return Promise.resolve(seen);
    return new Promise((resolve) => { this.#waiters.push({ type, resolve: (m) => resolve(m as Extract<ServiceToShell, { type: T }>) }); });
  }
}

function sources(): ServiceSources & { clock: FakeClock } {
  const clock = new FakeClock(1_000);
  return { clock, random: new SeededRandom(5), secureRandom: { bytes: (n) => Uint8Array.from({ length: n }, (_, i) => i) }, ids: new SeededIds({ seed: 3, clock }) };
}

function journalPlugin(journal: MemoryJournal): BuiltinPlugin {
  return {
    manifest: {
      manifestVersion: 1, id: 'test.memory-journal', version: '1.0.0', name: '内存执行记录', description: '进程入口测试用',
      engines: { host: '^1.0', protocol: [1] }, contributes: [{ kind: 'slot', slot: 'journal', version: 1 }], capabilities: [],
    },
    start: async (ctx) => { ctx.provide('journal', journal); },
  };
}

function dataDir(name: string): string {
  const dir = tempDir(name);
  fs.writeFileSync(path.join(dir, 'assembly.json'), '{"format":1,"revision":1,"updatedAt":0,"slots":{"journal":"test.memory-journal"},"plugins":{}}');
  return dir;
}

/** The vacant position is now refusing to start.gateway By runService (a) Self-assembly; policy, sandbox It's empty here.*/
function protectedShell(id: 'builtin.policy' | 'builtin.exec', slot: 'policy' | 'sandbox'): BuiltinPlugin {
  return {
    manifest: {
      manifestVersion: 1, id, version: '1.0.0', name: id, description: '进程入口测试用',
      engines: { host: '^1.0', protocol: [1] }, contributes: [{ kind: 'slot', slot, version: 1 }], capabilities: [],
    },
    start: async () => undefined,
  };
}

function setupFor(src: ServiceSources): { journal: MemoryJournal; setup: ServiceSetup } {
  const journal = new MemoryJournal({ clock: src.clock, ids: src.ids, catalog: coreEventCatalog });
  return {
    journal,
    setup: {
      plugins: () => [journalPlugin(journal), secretsPlugin, protectedShell('builtin.policy', 'policy'), protectedShell('builtin.exec', 'sandbox')],
      version: '0.1.0', projectionVersion: 'p1',
    },
  };
}

test('单独运行：starting 四个阶段 → ready 带登录地址 → components；登录码能在回环接口换到会话；信号 → stopping 后退出 0（08 第 9.1、9.4 节）', async () => {
  const src = sources();
  const { journal, setup } = setupFor(src);
  const io = new FakeIo(['--data-dir', dataDir('run-standalone'), ...requiredArgs('run-standalone-ui')]);
  const exit = runService(io, src, setup);
  const ready = await io.next('ready');
  assert.equal(ready.mode, 'standalone');
  assert.equal(ready.pid, 4242);
  const login = ready.loginUrl?.split('#login=')[1] ?? '';
  assert.match(login, /^lgc_/);
  assert.ok(io.notices.some((n) => n === `登录地址：${ready.loginUrl ?? ''}`));
  const response = await fetch(`http://127.0.0.1:${ready.port}/api/v1/session`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ loginCode: login }),
  });
  assert.equal(response.status, 200);
  const { token } = await response.json() as { token: string };
  const base = `http://127.0.0.1:${ready.port}/api/v1`;
  const write = (method: string, url: string, key: string, body: object): Promise<Response> => fetch(`${base}${url}`, {
    method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'idempotency-key': key }, body: JSON.stringify(body),
  });
  const secret = fakeSecret('run-standalone');
  let saved: number;
  let leaked: [number, string | undefined];
  try {
    saved = (await write('PUT', '/secrets/provider:deepseek', 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FA1', { value: secret })).status;
    const response = await write('POST', '/tasks', 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FA2', {
      taskId: 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV', request: `用这个登录：${secret}`, workspace: '/w', mode: { kind: 'solo', agentId: 'agt_01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    });
    leaked = [response.status, (await response.json() as { error?: { code?: string } }).error?.code];
  } catch (error) {
    io.signal();
    await exit;
    throw error;
  }
  const components = await io.next('components');
  io.signal();
  assert.equal(await exit, SERVICE_EXIT.ok);
  assert.equal(saved, 200);
  assert.deepEqual(leaked, [422, 'secret_in_text'], 'ST-1.5：本机接口拿到了密钥库');
  assert.equal(components.report.components.find((c) => c.slot === 'gateway')?.state, 'active');
  assert.deepEqual(io.out.map((m) => (m.type === 'starting' ? `starting ${m.phase}` : m.type)), [
    'starting opening_journal', 'starting assembling', 'starting recovering', 'starting listening', 'ready', 'components', 'stopping',
  ]);
  assert.equal(journal.head() >= 3, true);
});

test('桌面模式：第一行 boot 的口令登记为登录码，ready 不带登录地址；mint_login_code 回 login_code；stop 按给的原因退出（08 第 9.1、9.2 节）', async () => {
  const src = sources();
  const { setup } = setupFor(src);
  const io = new FakeIo(['--data-dir', dataDir('run-desktop'), '--mode', 'desktop', ...requiredArgs('run-desktop-ui')]);
  const exit = runService(io, src, setup);
  io.feed({ type: 'boot', v: 1, bootSecret: CODE });
  const ready = await io.next('ready');
  assert.equal(ready.mode, 'desktop');
  assert.equal(ready.loginUrl, undefined);
  const response = await fetch(`http://127.0.0.1:${ready.port}/api/v1/session`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ loginCode: CODE }),
  });
  assert.equal(response.status, 200);
  io.feed({ type: 'mint_login_code', id: 7, holder: 'shell' });
  const minted = await io.next('login_code');
  assert.equal(minted.id, 7);
  io.feed({ type: 'stop', reason: 'shell', graceMs: 0 });
  assert.equal(await exit, SERVICE_EXIT.ok);
  assert.deepEqual(io.out.at(-1), { type: 'stopping', reason: 'shell' });
});

test('桌面模式第一行不是 boot：failed boot_secret_missing，退出 1，不监听', async () => {
  const src = sources();
  const { setup } = setupFor(src);
  const io = new FakeIo(['--data-dir', dataDir('run-noboot'), '--mode', 'desktop', ...requiredArgs('run-noboot-ui')]);
  const exit = runService(io, src, setup);
  io.feed({ type: 'stop', reason: 'shell' });
  assert.equal(await exit, SERVICE_EXIT.failed);
  assert.deepEqual(io.out.map((m) => m.type), ['failed']);
  assert.equal(io.out[0]?.type === 'failed' && io.out[0].code, 'boot_secret_missing');
});

test('参数不对：failed bad_arguments，退出 2；装配清单坏了：failed assembly_invalid，退出 1', async () => {
  const src = sources();
  const { setup } = setupFor(src);
  const bad = new FakeIo(['--mode', 'desktop']);
  assert.equal(await runService(bad, src, setup), SERVICE_EXIT.badArguments);
  assert.equal(bad.out[0]?.type === 'failed' && bad.out[0].code, 'bad_arguments');
  const dir = tempDir('run-bad-assembly');
  fs.writeFileSync(path.join(dir, 'assembly.json'), '{"format":1');
  const broken = new FakeIo(['--data-dir', dir, ...requiredArgs('run-bad-assembly-ui')]);
  assert.equal(await runService(broken, src, setup), SERVICE_EXIT.failed);
  assert.equal(broken.out.at(-1)?.type === 'failed' && broken.out.at(-1)?.type, 'failed');
  assert.ok(broken.out.some((m) => m.type === 'failed' && m.code === 'assembly_invalid'));
});

test('[Z-480] 生产清单组不出来（装配根抛 ServiceStartError，比如推不出应用根）：failed assembly_invalid 带原因，退出 1，不监听', async () => {
  const src = sources();
  const setup: ServiceSetup = {
    plugins: () => { throw new ServiceStartError('assembly', '推不出应用根：入口不在平台清单写的位置'); }, version: '0.1.0', projectionVersion: 'p1',
  };
  const io = new FakeIo(['--data-dir', dataDir('run-no-app-root'), ...requiredArgs('run-no-app-root-ui')]);
  assert.equal(await runService(io, src, setup), SERVICE_EXIT.failed);
  const failed = io.out.find((m) => m.type === 'failed');
  assert.deepEqual(failed?.type === 'failed' ? [failed.code, failed.message] : null, ['assembly_invalid', '推不出应用根：入口不在平台清单写的位置']);
  assert.equal(io.out.some((m) => m.type === 'ready'), false);
});

test('[Z-412] 停止：先关监听器且不带宽限（用 gateway 自己的 2 秒），关完再停插件和内核', async () => {
  const calls: unknown[] = [];
  await stopInOrder(
    { stop: async (req) => { calls.push(['gateway', req]); } },
    { stop: async (reason) => { calls.push(['service', reason]); } },
    'user',
  );
  assert.deepEqual(calls, [['gateway', { reason: 'user' }], ['service', 'user']]);
});
