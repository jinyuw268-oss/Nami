import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WindowManager, type ExternalOpener } from '../src/window-manager.js';
import { HARDENED_WEB_PREFERENCES, SESSION_PARTITION, externalLink, isServiceNavigation } from '../src/window-policy.js';
import type { ReadyInfo } from '../src/service-run.js';
import { MemoryLog, TestTime } from './fakes.js';
import { FakeDialogs, flush } from './fake-dialogs.js';
import { FakeHost, MintService } from './fake-windows.js';

const T0 = 1_790_000_000_000;
const info = (port = 40123): ReadyInfo => ({ port, pid: 9, apiVersion: 1, readyAt: T0, bootSecret: 'lgc_BOOT', bootSecretValidUntil: T0 + 120_000 });

function rig() {
  const time = new TestTime(T0);
  const host = new FakeHost();
  const dialogs = new FakeDialogs();
  const log = new MemoryLog();
  const opened: string[] = [];
  const opener: ExternalOpener = { open: (href) => opened.push(href) };
  const manager = new WindowManager({ host, clock: time, dialogs, opener, log, productName: 'Product' });
  return { time, host, dialogs, log, opened, manager };
}

test('第一次就绪：开一个窗口，用启动口令登录；窗口按加固设置、内存会话创建，标题是产品名', () => {
  const r = rig();
  r.manager.attach(new MintService(), info());
  const w = r.host.windows[0];
  assert.ok(w);
  assert.deepEqual(w.loads, ['http://127.0.0.1:40123/#login=lgc_BOOT']);
  assert.equal(w.spec.title, 'Product');
  assert.equal(w.spec.partition, SESSION_PARTITION);
  assert.ok(!w.spec.partition.startsWith('persist:'));
  assert.deepEqual(w.spec.webPreferences, {
    nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false, contextIsolation: true, sandbox: true,
    webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, experimentalFeatures: false,
  });
  assert.equal(w.spec.webPreferences, HARDENED_WEB_PREFERENCES);
  assert.ok(!('preload' in w.spec.webPreferences));
});

test('启动口令过了 120 秒：改用现铸的登录码', async () => {
  const r = rig();
  const service = new MintService();
  r.time.advance(120_000);
  r.manager.attach(service, info());
  await flush();
  assert.deepEqual(r.host.windows[0]?.loads, ['http://127.0.0.1:40123/#login=lgc_minted1']);
});

test('本机服务重启：已有的窗口换新码重新登录；窗口没有就不替你新开', async () => {
  const r = rig();
  r.manager.attach(new MintService(), info());
  r.manager.activate();
  assert.equal(r.host.windows.length, 1, '有窗口时 activate 只是把它提到前面');
  assert.equal(r.host.windows[0]?.focused, 1);
  r.manager.attach(new MintService(), { ...info(50000), bootSecret: 'lgc_BOOT2', bootSecretValidUntil: T0 + 240_000 });
  await flush();
  assert.deepEqual(r.host.windows[0]?.loads, ['http://127.0.0.1:40123/#login=lgc_BOOT', 'http://127.0.0.1:50000/#login=lgc_BOOT2']);
  r.host.windows[0]?.close();
  r.manager.attach(new MintService(), { ...info(50001), bootSecret: 'lgc_BOOT3', bootSecretValidUntil: T0 + 240_000 });
  await flush();
  assert.equal(r.host.windows.length, 1, '窗口都关了，服务重启也不新开');
});

test('两个窗口、一次重启：一个用启动口令，另一个现铸，不会两个用同一个一次性的码', async () => {
  const r = rig();
  r.manager.attach(new MintService(), info());
  r.manager.newWindow();
  assert.equal(r.host.windows.length, 2);
  r.manager.attach(new MintService(), { ...info(51000), bootSecret: 'lgc_BOOT3', bootSecretValidUntil: T0 + 120_000 });
  await flush();
  const second = r.host.windows.map((w) => w.loads.at(-1));
  assert.deepEqual(second.toSorted(), ['http://127.0.0.1:51000/#login=lgc_BOOT3', 'http://127.0.0.1:51000/#login=lgc_minted1'].toSorted());
});

test('服务没了（detach）：不再登录；窗口留着；迟到的铸码结果不会加载到窗口里', async () => {
  const r = rig();
  const service = new MintService();
  r.time.advance(200_000);
  r.manager.attach(service, info());
  r.manager.detach();
  await flush();
  assert.deepEqual(r.host.windows[0]?.loads, []);
  assert.equal(r.manager.count, 1);
  r.manager.activate();
  r.manager.newWindow();
  assert.equal(r.host.windows.length, 1);
});

test('铸码失败：只记日志，窗口停在原处，不抛错', async () => {
  const r = rig();
  const service = new MintService();
  service.failMint = true;
  r.time.advance(200_000);
  r.manager.attach(service, info());
  await flush();
  assert.deepEqual(r.host.windows[0]?.loads, []);
  assert.match(r.log.text, /没能铸到登录码/);
});

test('窗口关了：不再算数；窗口都关了再要窗口，新开一个并现铸或用有效口令登录', async () => {
  const r = rig();
  r.manager.attach(new MintService(), info());
  r.host.windows[0]?.close();
  assert.equal(r.manager.count, 0);
  r.time.advance(200_000);
  r.manager.activate();
  await flush();
  assert.equal(r.manager.count, 1);
  assert.match(r.host.windows[1]?.loads[0] ?? '', /#login=lgc_minted/);
});

test('标题由外壳设：新旧窗口都用最新的标题', () => {
  const r = rig();
  r.manager.attach(new MintService(), info());
  r.manager.setTitle('⚠ 标识 — Product');
  assert.deepEqual(r.host.windows[0]?.titles, ['⚠ 标识 — Product']);
  r.host.windows[0]?.close();
  r.manager.activate();
  assert.equal(r.host.windows[1]?.spec.title, '⚠ 标识 — Product');
});

test('导航只许留在本机服务的来源上；别的来源、别的端口、不是网址的都拦', () => {
  const r = rig();
  r.manager.attach(new MintService(), info());
  const allow = r.host.windows[0]?.spec.allowNavigation;
  assert.ok(allow);
  assert.equal(allow('http://127.0.0.1:40123/some/page'), true);
  assert.equal(allow('http://127.0.0.1:40124/'), false);
  assert.equal(allow('http://localhost:40123/'), false);
  assert.equal(allow('https://127.0.0.1:40123/'), false);
  assert.equal(allow('file:///etc/passwd'), false);
  assert.equal(allow('not a url'), false);
  assert.equal(isServiceNavigation('http://127.0.0.1:40123@evil.example/', 40123), false);
});

test('被拦下的网页链接：弹确认框（默认取消），你点了打开才交给系统浏览器；窗口本身不新开', async () => {
  const r = rig();
  r.manager.attach(new MintService(), info());
  r.host.windows[0]?.spec.onBlocked('https://例子.中国/路径?q=1');
  const pending = r.dialogs.confirms[0];
  assert.ok(pending);
  assert.equal(pending.spec.defaultButton, 'cancel');
  assert.match(pending.spec.paragraphs.join('\n'), /xn--/, '给你看的是规范化后的写法');
  assert.deepEqual(r.opened, []);
  pending.answer({ button: 'confirm', acknowledged: false });
  await flush();
  assert.equal(r.opened.length, 1);
  assert.equal(r.host.windows.length, 1);
});

test('外部链接：点取消不打开；不是网页链接的（javascript:、file:）直接拦，不弹框；同时只弹一个', async () => {
  const r = rig();
  r.manager.attach(new MintService(), info());
  const onBlocked = r.host.windows[0]?.spec.onBlocked;
  assert.ok(onBlocked);
  onBlocked('javascript:alert(1)');
  onBlocked('file:///etc/passwd');
  assert.equal(r.dialogs.confirms.length, 0);
  onBlocked('https://a.example/');
  onBlocked('https://b.example/');
  assert.equal(r.dialogs.confirms.length, 1);
  r.dialogs.confirms[0]?.answer({ button: 'cancel', acknowledged: false });
  await flush();
  assert.deepEqual(r.opened, []);
  onBlocked('https://c.example/');
  assert.equal(r.dialogs.confirms.length, 2);
  assert.deepEqual(externalLink('ftp://x/'), { ok: false });
});

test('日志不记窗口地址、登录码、启动口令', async () => {
  const r = rig();
  const service = new MintService();
  r.manager.attach(service, info());
  r.time.advance(200_000);
  r.manager.attach(service, info());
  await flush();
  r.host.windows[0]?.spec.onBlocked('https://secret-host.example/x');
  assert.doesNotMatch(r.log.text, /127\.0\.0\.1|lgc_|login=|secret-host|40123/);
});
