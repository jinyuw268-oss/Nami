import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STOP_DEFAULT_GRACE_MS, type ComponentsReport } from '@product/protocol';
import { serviceLaunchSpec } from '../src/launch.js';
import { Shell } from '../src/shell.js';
import { FakeLauncher, MemoryLog, READY, TestTime } from './fakes.js';
import { FakeDialogs, flush } from './fake-dialogs.js';
import { FakeHost } from './fake-windows.js';

function rig() {
  const time = new TestTime();
  const launcher = new FakeLauncher();
  const host = new FakeHost();
  const dialogs = new FakeDialogs();
  const log = new MemoryLog();
  const quits: number[] = [];
  const opened: string[] = [];
  let seed = 0;
  const spec = serviceLaunchSpec({ nodePath: '/n/node', servicePath: '/s/service.mjs', dataDir: '/d', platformManifestPath: '/p/platform.json', uiDir: '/u/ui', env: {} });
  const shell = new Shell({
    clock: time, timers: time, launcher, log, dialogs, productName: 'Product',
    random: { bytes: (count) => { seed += 1; return new Uint8Array(count).fill(seed); } },
    launchSpec: () => spec,
    windowHost: host,
    opener: { open: (href) => opened.push(href) },
    quitApp: () => quits.push(time.now()),
  });
  return { time, launcher, host, dialogs, log, quits, opened, shell };
}

function up(r: ReturnType<typeof rig>): void {
  r.launcher.last.say({ type: 'starting', phase: 'listening' });
  r.launcher.last.say(READY);
}

const FOREIGN: ComponentsReport = {
  components: [{ slot: 'sandbox', plugin: 'acme.box', version: '1.0.0', trust: 'trusted', builtin: false, protected: true, state: 'active' } as ComponentsReport['components'][number]],
  assembly: { source: 'data_dir', revision: 3, drift: false },
};

test('启动到就绪：开一个窗口登录；收到组件报告后标题标明非自带部件', () => {
  const r = rig();
  r.shell.start();
  assert.equal(r.host.windows.length, 0, '就绪之前不开窗口');
  up(r);
  assert.equal(r.host.windows.length, 1);
  assert.match(r.host.windows[0]?.loads[0] ?? '', /^http:\/\/127\.0\.0\.1:\d+\/#login=lgc_/);
  r.launcher.last.say({ type: 'components', report: FOREIGN });
  assert.match(r.host.windows[0]?.titles.at(-1) ?? '', /^⚠ .*sandbox（acme\.box）.* — Product$/);
});

test('本人确认和选文件夹：弹对话框，结果写回服务；服务重启后旧的对话框关掉、不再回复', async () => {
  const r = rig();
  r.shell.start();
  up(r);
  r.launcher.last.say({ type: 'owner_confirm', id: 'c1', title: '清空全部历史', body: ['x'], level: 'highest', expiresAt: r.time.now() + 300_000 });
  assert.equal(r.dialogs.confirms[0]?.spec.defaultButton, 'cancel');
  r.dialogs.confirms[0]?.answer({ button: 'confirm', acknowledged: true });
  await flush();
  assert.deepEqual(r.launcher.last.sent.at(-1), { type: 'owner_confirm_result', id: 'c1', decision: 'confirmed' });
  r.launcher.last.say({ type: 'pick_folder', id: 2, purpose: 'workspace', multiple: false });
  r.dialogs.picks[0]?.answer(['/work']);
  await flush();
  assert.deepEqual(r.launcher.last.sent.at(-1), { type: 'folder_picked', id: 2, paths: ['/work'] });
  r.launcher.last.say({ type: 'owner_confirm', id: 'c2', title: 't', body: [], level: 'normal', expiresAt: r.time.now() + 300_000 });
  r.launcher.last.say({ type: 'pick_folder', id: 3, purpose: 'workspace', multiple: false });
  const before = r.launcher.last;
  before.exit({ code: 1, signal: null });
  assert.equal(r.dialogs.confirms[1]?.signal.aborted, true);
  assert.equal(r.dialogs.picks[1]?.signal.aborted, true);
  await flush();
  assert.equal(before.sent.some((m) => m.type === 'owner_confirm_result' && m.id === 'c2'), false);
});

test('意外退出后自动重启：窗口换新码重新登录，不新开窗口', async () => {
  const r = rig();
  r.shell.start();
  up(r);
  r.time.advance(60_000);
  r.launcher.last.exit({ code: 1, signal: null });
  r.time.advance(1000);
  up(r);
  await flush();
  assert.equal(r.host.windows.length, 1);
  assert.equal(r.host.windows[0]?.loads.length, 2);
  assert.notEqual(r.host.windows[0]?.loads[0], r.host.windows[0]?.loads[1]);
});

test('写入失败：弹提示（不自动重启）；点“重新启动”才重启；点“退出”走正常退出', async () => {
  const r = rig();
  r.shell.start();
  up(r);
  r.launcher.last.exit({ code: 74, signal: null });
  assert.equal(r.shell.state.kind, 'write_failed');
  assert.equal(r.dialogs.alerts.length, 1);
  assert.deepEqual(r.dialogs.alerts[0]?.spec.buttons, ['重新启动', '退出']);
  assert.match(r.dialogs.alerts[0]?.spec.message ?? '', /写不进数据目录/);
  r.time.advance(10 * 60_000);
  assert.equal(r.launcher.processes.length, 1);
  r.dialogs.alerts[0]?.press(0);
  await flush();
  assert.equal(r.launcher.processes.length, 2);
  up(r);
  r.launcher.last.exit({ code: 74, signal: null });
  assert.equal(r.dialogs.alerts.length, 2);
  r.dialogs.alerts[1]?.press(1);
  await flush();
  assert.deepEqual(r.quits.length, 1);
});

test('反复起不来：停下来弹提示，文字不同于写入失败', async () => {
  const r = rig();
  r.shell.start();
  for (const wait of [1000, 2000, 4000, 8000, 0]) {
    r.launcher.last.say({ type: 'failed', code: 'port_unavailable', message: 'x' });
    r.launcher.last.exit({ code: 1, signal: null });
    r.time.advance(wait);
  }
  assert.equal(r.shell.state.kind, 'halted');
  assert.match(r.dialogs.alerts[0]?.spec.message ?? '', /连续多次/);
  assert.doesNotMatch(r.dialogs.alerts[0]?.spec.message ?? '', /写不进/);
});

test('提示框还开着时不再弹第二个；提示框出错就保持停止', async () => {
  const r = rig();
  r.shell.start();
  up(r);
  r.launcher.last.exit({ code: 74, signal: null });
  r.dialogs.alerts[0]?.fail();
  await flush();
  assert.equal(r.shell.state.kind, 'write_failed');
  assert.equal(r.launcher.processes.length, 1);
  assert.match(r.log.text, /提示框出错/);
});

test('退出：先发 stop，进程没了才退出应用；重复调用只退一次；之后不再弹提示', async () => {
  const r = rig();
  r.shell.start();
  up(r);
  const first = r.shell.quit();
  const second = r.shell.quit('signal');
  assert.equal(first, second);
  assert.deepEqual(r.launcher.last.sent.at(-1), { type: 'stop', reason: 'user', graceMs: STOP_DEFAULT_GRACE_MS });
  assert.equal(r.quits.length, 0);
  r.launcher.last.exit({ code: 0, signal: null });
  await first;
  assert.equal(r.quits.length, 1);
  assert.equal(r.dialogs.alerts.length, 0);
});

test('退出时还有对话框开着：先关掉，不回复', async () => {
  const r = rig();
  r.shell.start();
  up(r);
  r.launcher.last.say({ type: 'owner_confirm', id: 'c1', title: 't', body: [], level: 'normal', expiresAt: r.time.now() + 300_000 });
  const done = r.shell.quit();
  assert.equal(r.dialogs.confirms[0]?.signal.aborted, true);
  r.launcher.last.exit({ code: 0, signal: null });
  await done;
  assert.equal(r.launcher.last.sent.some((m) => m.type === 'owner_confirm_result'), false);
});

test('服务没在跑时点图标：什么也不做；在跑时有窗口就提前，没窗口就新开', () => {
  const r = rig();
  r.shell.activate();
  assert.equal(r.host.windows.length, 0);
  r.shell.start();
  up(r);
  r.shell.activate();
  assert.equal(r.host.windows[0]?.focused, 1);
  r.host.windows[0]?.close();
  r.shell.activate();
  assert.equal(r.host.windows.length, 2);
  r.shell.newWindow();
  assert.equal(r.host.windows.length, 3);
});

test('日志里没有窗口地址、登录码、ready 整行', async () => {
  const r = rig();
  r.shell.start();
  up(r);
  r.launcher.last.exit({ code: 74, signal: null });
  r.dialogs.alerts[0]?.press(0);
  await flush();
  up(r);
  assert.doesNotMatch(r.log.text, /127\.0\.0\.1|lgc_|#login|"type":"ready"|loginUrl/);
});

test('本机服务在等重启时：点图标、要新窗口都不新开（没有可用的服务来登录）', () => {
  const r = rig();
  r.shell.start();
  up(r);
  r.host.windows[0]?.close();
  r.launcher.last.exit({ code: 1, signal: null });
  assert.equal(r.shell.state.kind, 'restarting');
  r.shell.activate();
  r.shell.newWindow();
  assert.equal(r.host.windows.length, 1);
});
