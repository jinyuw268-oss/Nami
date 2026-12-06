import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STARTING_STALL_MS, STOP_DEFAULT_GRACE_MS, type OwnerConfirmRequest } from '@product/protocol';
import type { SecureRandom } from '../src/deps.js';
import { serviceLaunchSpec } from '../src/launch.js';
import { DEFAULT_RESTART_POLICY, Supervisor, type ServiceHandle, type ShellState } from '../src/supervisor.js';
import type { PickFolderRequest, ReadyInfo } from '../src/service-run.js';
import { FakeLauncher, MemoryLog, READY, TestTime } from './fakes.js';

class CountingRandom implements SecureRandom {
  #n = 0;
  bytes(count: number): Uint8Array {
    this.#n += 1;
    return new Uint8Array(count).fill(this.#n);
  }
}

interface Rig {
  sup: Supervisor; time: TestTime; launcher: FakeLauncher; log: MemoryLog;
  states: string[]; ready: ReadyInfo[]; handles: ServiceHandle[]; confirms: OwnerConfirmRequest[]; folders: PickFolderRequest[];
}

function rig(): Rig {
  const time = new TestTime();
  const launcher = new FakeLauncher();
  const log = new MemoryLog();
  const r: Rig = { time, launcher, log, states: [], ready: [], handles: [], confirms: [], folders: [], sup: undefined as never };
  const spec = serviceLaunchSpec({ nodePath: '/n/node', servicePath: '/s/service.mjs', dataDir: '/d', platformManifestPath: '/p/platform.json', uiDir: '/u/ui', env: {} });
  r.sup = new Supervisor({
    clock: time, timers: time, launcher, random: new CountingRandom(), log, launchSpec: () => spec,
    events: {
      onState: (state: ShellState) => r.states.push(state.kind === 'restarting' ? `restarting:${state.delayMs}` : state.kind),
      onReady: (info, service) => {
        r.ready.push(info);
        r.handles.push(service);
      },
      onOwnerConfirm: (request) => r.confirms.push(request),
      onPickFolder: (request) => r.folders.push(request),
      onComponents: () => undefined,
    },
  });
  return r;
}

function bringUp(r: Rig): void {
  r.launcher.last.say({ type: 'starting', phase: 'listening' });
  r.launcher.last.say(READY);
}

test('启动：新进程、新口令；ready 之后状态变 running，把 ready 信息和这一次运行的句柄交出去', () => {
  const r = rig();
  r.sup.start();
  assert.deepEqual(r.states, ['starting']);
  bringUp(r);
  assert.deepEqual(r.states, ['starting', 'running']);
  assert.equal(r.ready[0]?.port, 40123);
  assert.equal(r.handles[0]?.send({ type: 'stop', reason: 'user' }), true);
  assert.deepEqual(r.launcher.last.sent.at(-1), { type: 'stop', reason: 'user' });
  r.sup.start();
  assert.equal(r.launcher.processes.length, 1, '已经在跑，再 start 不再起一个');
});

test('意外退出：按退避重启，每次是新进程、新口令；撑过稳定时间的运行把失败计数清零', () => {
  const r = rig();
  r.sup.start();
  bringUp(r);
  r.time.advance(DEFAULT_RESTART_POLICY.stableMs);
  r.launcher.last.exit({ code: 1, signal: null });
  assert.equal(r.states.at(-1), 'restarting:1000');
  r.time.advance(999);
  assert.equal(r.launcher.processes.length, 1);
  r.time.advance(1);
  assert.equal(r.launcher.processes.length, 2);
  const secrets = r.launcher.processes.map((p) => (p.sent[0]?.type === 'boot' ? p.sent[0].bootSecret : ''));
  assert.notEqual(secrets[0], secrets[1]);
  bringUp(r);
  assert.equal(r.ready.length, 2);
  r.time.advance(DEFAULT_RESTART_POLICY.stableMs);
  r.launcher.last.exit({ code: 1, signal: null });
  assert.equal(r.states.at(-1), 'restarting:1000', '稳定过一次，间隔从头开始');
});

test('反复很快就退出：间隔 1、2、4、8 秒，第 5 次连续失败就停下（halted），不再自动重启', () => {
  const r = rig();
  r.sup.start();
  const delays: string[] = [];
  for (const wait of [1000, 2000, 4000, 8000, 0]) {
    r.launcher.last.say({ type: 'failed', code: 'port_unavailable', message: 'x' });
    r.launcher.last.exit({ code: 1, signal: null });
    delays.push(r.states.at(-1) ?? '');
    r.time.advance(wait);
  }
  r.time.advance(60_000);
  assert.deepEqual(delays, ['restarting:1000', 'restarting:2000', 'restarting:4000', 'restarting:8000', 'halted']);
  assert.equal(r.launcher.processes.length, 5);
  assert.equal(r.time.pending, 0);
});

test('写入失败（退出码 74）：不自动重启，状态 write_failed；用户点重新启动才起，再失败仍停下', async () => {
  const r = rig();
  r.sup.start();
  bringUp(r);
  r.launcher.last.exit({ code: 74, signal: null });
  assert.equal(r.states.at(-1), 'write_failed');
  r.time.advance(10 * 60_000);
  assert.equal(r.launcher.processes.length, 1);
  assert.equal(r.time.pending, 0);
  await r.sup.restart();
  assert.equal(r.launcher.processes.length, 2);
  assert.equal(r.states.at(-1), 'starting');
  bringUp(r);
  r.launcher.last.exit({ code: 74, signal: null });
  assert.equal(r.states.at(-1), 'write_failed');
  assert.match(r.log.text, /不自动重启/);
});

// Quit code 0 normal, 2 start parameters are wrong, 1 other start failed, 74 failed to write to failed 1 and 2 failed to start, avoid restarting, 5 consecutive times; 74 stopped once.
test('退出码 2（启动参数不对）和 1（其他启动失败）一样计数、照退避重启，交替出现也是连续 5 次后停下，原因里写明各自是什么', () => {
  const r = rig();
  r.sup.start();
  const reasons: string[] = [];
  for (const [code, wait] of [[2, 1000], [1, 2000], [2, 4000], [1, 8000], [2, 0]] as const) {
    r.launcher.last.exit({ code, signal: null });
    const state = r.sup.state;
    reasons.push(state.kind === 'restarting' ? state.reason : state.kind === 'halted' ? `halted:${state.detail}` : state.kind);
    r.time.advance(wait);
  }
  assert.deepEqual(reasons, [
    '启动参数不对（退出码 2）', '本机服务启动失败（退出码 1）', '启动参数不对（退出码 2）', '本机服务启动失败（退出码 1）', 'halted:启动参数不对（退出码 2）',
  ]);
  assert.equal(r.launcher.processes.length, 5);
  assert.equal(r.time.pending, 0);
});

test('failed 消息说了原因时，原因里带上它；退出码 2 配 bad_arguments 不重复', () => {
  const r = rig();
  r.sup.start();
  r.launcher.last.say({ type: 'failed', code: 'internal', message: '内核拒绝启动' });
  r.launcher.last.exit({ code: 1, signal: null });
  const first = r.sup.state;
  assert.equal(first.kind === 'restarting' ? first.reason : '', '启动失败：internal');
  r.time.advance(1000);
  r.launcher.last.say({ type: 'failed', code: 'bad_arguments', message: '缺 --data-dir' });
  r.launcher.last.exit({ code: 2, signal: null });
  const second = r.sup.state;
  assert.equal(second.kind === 'restarting' ? second.reason : '', '启动失败：bad_arguments');
});

test('失败了几次之后来一次写入失败（74）：马上停下不再重启；点“重新启动”后失败计数从头算', async () => {
  const r = rig();
  r.sup.start();
  r.launcher.last.exit({ code: 1, signal: null });
  r.time.advance(1000);
  r.launcher.last.exit({ code: 2, signal: null });
  r.time.advance(2000);
  bringUp(r);
  r.launcher.last.exit({ code: 74, signal: null });
  assert.equal(r.sup.state.kind, 'write_failed');
  assert.equal(r.time.pending, 0);
  await r.sup.restart();
  for (const wait of [1000, 2000, 4000, 8000]) {
    r.launcher.last.exit({ code: 1, signal: null });
    assert.equal(r.sup.state.kind, 'restarting', '重新启动清了计数：前 4 次都还会重启');
    r.time.advance(wait);
  }
  r.launcher.last.exit({ code: 1, signal: null });
  assert.equal(r.sup.state.kind, 'halted');
});

test('没被要求停止却以 0 退出：也是意外退出，照退避重启', () => {
  const r = rig();
  r.sup.start();
  bringUp(r);
  r.launcher.last.exit({ code: 0, signal: null });
  const state = r.sup.state;
  assert.equal(state.kind, 'restarting');
  assert.equal(state.kind === 'restarting' ? state.reason : '', '本机服务自己退出了（退出码 0）');
});

test('写入失败（failed 消息的码是 journal_write_failed，随后退出码不是 74）：同样停下', () => {
  const r = rig();
  r.sup.start();
  bringUp(r);
  r.launcher.last.say({ type: 'failed', code: 'journal_write_failed', message: '磁盘满' });
  r.launcher.last.exit({ code: 1, signal: null });
  assert.equal(r.states.at(-1), 'write_failed');
});

test('正常退出：发 stop，进程退出后状态 stopped，不重启；重复调用是同一个结果', async () => {
  const r = rig();
  r.sup.start();
  bringUp(r);
  const first = r.sup.stop('user');
  const second = r.sup.stop('signal');
  assert.equal(first, second);
  assert.equal(r.states.at(-1), 'stopping');
  assert.deepEqual(r.launcher.last.sent.at(-1), { type: 'stop', reason: 'user', graceMs: STOP_DEFAULT_GRACE_MS });
  r.launcher.last.exit({ code: 0, signal: null });
  await first;
  assert.equal(r.states.at(-1), 'stopped');
  r.time.advance(10 * 60_000);
  assert.equal(r.launcher.processes.length, 1);
});

test('正常退出：宽限期一到还没退出就强制结束，返回时进程已经没了', async () => {
  const r = rig();
  r.sup.start();
  bringUp(r);
  const done = r.sup.stop('user');
  r.time.advance(STOP_DEFAULT_GRACE_MS);
  await done;
  assert.deepEqual(r.launcher.last.kills, ['SIGKILL']);
  assert.equal(r.states.at(-1), 'stopped');
});

test('等重启的时候收到退出：取消重启，不再起新进程', async () => {
  const r = rig();
  r.sup.start();
  bringUp(r);
  r.launcher.last.exit({ code: 1, signal: null });
  assert.equal(r.time.pending, 1);
  await r.sup.stop('user');
  assert.equal(r.time.pending, 0);
  r.time.advance(60_000);
  assert.equal(r.launcher.processes.length, 1);
  assert.equal(r.states.at(-1), 'stopped');
});

test('手动重新启动一个在跑的服务：先 stop 旧的，再起新的；旧进程再发的消息不再理会', async () => {
  const r = rig();
  r.sup.start();
  bringUp(r);
  const old = r.launcher.last;
  const restarting = r.sup.restart();
  assert.deepEqual(old.sent.at(-1), { type: 'stop', reason: 'shell', graceMs: STOP_DEFAULT_GRACE_MS });
  old.say({ type: 'owner_confirm', id: 'late', title: 't', body: [], level: 'normal', expiresAt: 1 });
  old.exit({ code: 0, signal: null });
  await restarting;
  assert.equal(r.launcher.processes.length, 2);
  assert.deepEqual(r.confirms, []);
  assert.equal(r.states.filter((state) => state === 'restarting:1000').length, 0, '手动重启不算意外退出');
});

test('启动时卡死（30 秒没有新行）：结束进程，按意外退出处理', () => {
  const r = rig();
  r.sup.start();
  r.time.advance(STARTING_STALL_MS);
  assert.deepEqual(r.launcher.last.kills, ['SIGKILL']);
  assert.equal(r.states.at(-1), 'restarting:1000');
  assert.match(r.log.text, /卡死/);
});

test('本人确认和选文件夹的请求带着“这一次运行”的句柄交出去，回复写回同一个进程', () => {
  const r = rig();
  r.sup.start();
  bringUp(r);
  r.launcher.last.say({ type: 'owner_confirm', id: 'c1', title: '标题', body: ['正文'], level: 'high', expiresAt: 9 });
  r.launcher.last.say({ type: 'pick_folder', id: 4, purpose: 'workspace', multiple: false });
  assert.equal(r.confirms[0]?.id, 'c1');
  assert.deepEqual(r.folders, [{ id: 4, purpose: 'workspace', multiple: false }]);
  const handle = r.handles[0];
  assert.ok(handle);
  handle.send({ type: 'owner_confirm_result', id: 'c1', decision: 'declined' });
  assert.deepEqual(r.launcher.last.sent.at(-1), { type: 'owner_confirm_result', id: 'c1', decision: 'declined' });
});
