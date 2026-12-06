import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { StreamFrame } from '@product/protocol';
import { App } from '../src/app/App.js';
import { SettingsPage, editSetting, parsePathList, saveSetting, settingControl } from '../src/app/SettingsPage.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { StoreProvider } from '../src/store/react.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { world } from './support/chatFixtures.js';
import { createFakeClient } from './support/fakeClient.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, harness, helloFrame, messageId, started, taskId } from './support/storeHarness.js';

// Section 11.1 "Darkboxes of Order" and "Security Note": Minimum version of the set-up page for Phase 1.settings.set (a) Issue, effective only for subsequent commencement orders;
// Values now valid WorldState.settings It's the input frame.

const fmt = (at: number): string => `T${at}`;
type Harness = ReturnType<typeof harness>;
const page = (h: Harness): string => renderToStaticMarkup(createElement(StoreProvider, { store: h.store, children: createElement(App, { formatTime: fmt }) }));
const settingsPage = (h: Harness): string => renderToStaticMarkup(createElement(StoreProvider, { store: h.store, children: createElement(SettingsPage, { formatTime: fmt }) }));
type Hello = Extract<StreamFrame, { kind: 'hello' }>;

test('[E-01] 路径列表：一行一个，去掉首尾空白和空行，保留顺序', () => {
  assert.deepEqual(parsePathList('  out/tmp/s1/ssh \n\nout/tmp/s1/aws\r\n   \nout/tmp/s1/docker.sock'), ['out/tmp/s1/ssh', 'out/tmp/s1/aws', 'out/tmp/s1/docker.sock']);
  assert.deepEqual(parsePathList(''), []);
});

test('[E-01] 保存“沙箱里不能读的位置”：settings.set 带路径数组；成功后记一笔“已保存”，改动草稿就清掉', async () => {
  const h = await started();
  h.store.local((l) => ({ ...l, drafts: { ...l.drafts, 'settings:exec.denyRead': 'out/tmp/s1/ssh\nout/tmp/s1/aws' } }));
  h.env.runFrame();
  const outcome = saveSetting(h.store, 'exec.denyRead');
  const sent = h.client.sent[0];
  assert.equal(sent?.name, 'settings.set');
  assert.deepEqual(sent?.params, { key: 'exec.denyRead', value: ['out/tmp/s1/ssh', 'out/tmp/s1/aws'] });
  sent?.resolve({ commandId: sent.commandId ?? 'cmd_x', status: 'applied', seq: 2 });
  assert.equal((await outcome)?.ok, true);
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().local.drafts['settings:saved:exec.denyRead'], '1');
});

test('[E-01] 四项各发各的键：套接字是路径数组，本机端口和公网是布尔', async () => {
  const h = await started();
  h.store.local((l) => ({ ...l, drafts: { ...l.drafts, 'settings:exec.allowUnixSockets': 'out/tmp/s1/docker.sock', 'settings:exec.allowLocalBinding': '1' } }));
  h.env.runFrame();
  const outcomes = [saveSetting(h.store, 'exec.allowUnixSockets'), saveSetting(h.store, 'exec.allowLocalBinding'), saveSetting(h.store, 'exec.netAllowAll')];
  assert.deepEqual(h.client.sent.map((s) => s.params), [
    { key: 'exec.allowUnixSockets', value: ['out/tmp/s1/docker.sock'] },
    { key: 'exec.allowLocalBinding', value: true },
    { key: 'exec.netAllowAll', value: false },
  ]);
  for (const sent of h.client.sent) sent.resolve({ commandId: sent.commandId ?? 'cmd_x', status: 'applied', seq: 2 });
  await Promise.all(outcomes);
  await flush();
});

test('[E-01] 设置页：四项、每项写明后果；只对以后启动的命令生效；每项写现在生效的值（WorldState.settings，Z-458）；下面是安全说明 12 条', async () => {
  const h = await started();
  const html = settingsPage(h);
  assert.match(html, /data-test="settings\.page"/);
  assert.match(html, /命令的沙箱/);
  for (const title of ['沙箱里不能读的位置', '允许命令连接的本机套接字', '允许命令监听和连接本机端口', '命令访问公网网站不再逐个问']) assert.match(html, new RegExp(title), title);
  assert.match(html, /默认是空的：SSH 密钥、云服务凭据、<code>~\/\.npmrc<\/code> 里的令牌、浏览器资料都读得到/);
  assert.match(html, /不认代理设置、自己直接联网的程序照样连不上/);
  assert.match(html, /只对以后启动的命令生效/);
  assert.match(html, /每项下面写着现在生效的值/);
  assert.equal((html.match(/data-test="settings\.save"/g) ?? []).length, 4);
  assert.match(html, /data-test="page\.safety"/);
  assert.equal((html.match(/c-safety__item/g) ?? []).length, 12);
  assert.equal(settingControl('exec.denyRead'), 'settings.exec.denyRead');
});

function withSettings(settings: Record<string, unknown>) {
  const env = createFakeEnv(600_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  const client = createFakeClient();
  let n = 0;
  const store = createUiStore({ client, world: worldModel, clock, server, newCommandId: () => cmdId(++n), newTaskId: () => taskId(++n), newMessageId: () => messageId(++n) });
  store.start();
  const tracked = Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, { value, since: 3000, basis: [3] }]));
  client.resolveBootstrap({ atSeq: 10, projectionVersion: worldModel.projection.projectionVersion, state: { ...world({}), settings: tracked, headSeq: 10 } });
  const html = (): string => { env.runFrame(); return renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(SettingsPage, { formatTime: fmt }) })); };
  return { env, client, store, html, dispose: () => { store.stop(); clock.dispose(); } };
}

test('[E-01] 现在生效的值（WorldState.settings）：输入框没改过就是它，每项下面写“现在生效：…”；没改过的项按默认值（空、关着）', async () => {
  const m = withSettings({ 'exec.denyRead': ['out/tmp/s1/ssh', 'out/tmp/s1/aws'], 'exec.netAllowAll': true });
  await flush();
  const html = m.html();
  assert.match(html, /<li[^>]*data-key="exec\.denyRead"[\s\S]*?<textarea[^>]*>out\/tmp\/s1\/ssh\nout\/tmp\/s1\/aws<\/textarea>[\s\S]*?现在生效：out\/tmp\/s1\/ssh、out\/tmp\/s1\/aws/);
  assert.match(html, /<li[^>]*data-key="exec\.allowUnixSockets"[\s\S]*?现在生效：空/);
  assert.match(html, /<li[^>]*data-key="exec\.allowLocalBinding"[\s\S]*?现在生效：关着/);
  assert.match(html, /<li[^>]*data-key="exec\.netAllowAll"[\s\S]*?<input type="checkbox" checked=""[\s\S]*?现在生效：打开/);
  m.dispose();
});

test('[E-01] 没改就保存发的是现在生效的值；改成空的也能保存（清空列表）', async () => {
  const m = withSettings({ 'exec.denyRead': ['out/tmp/s1/ssh'] });
  await flush();
  m.env.runFrame();
  const first = saveSetting(m.store, 'exec.denyRead');
  assert.deepEqual(m.client.sent[0]?.params, { key: 'exec.denyRead', value: ['out/tmp/s1/ssh'] });
  m.client.sent[0]?.resolve({ commandId: m.client.sent[0].commandId ?? 'cmd_x', status: 'applied' });
  await first;
  editSetting(m.store, 'exec.denyRead', '');
  m.env.runFrame();
  assert.match(m.html(), /<li[^>]*data-key="exec\.denyRead"[\s\S]*?<textarea[^>]*><\/textarea>/, '改成空的就显示空的，不退回现在的值');
  const second = saveSetting(m.store, 'exec.denyRead');
  assert.deepEqual(m.client.sent[1]?.params, { key: 'exec.denyRead', value: [] });
  m.client.sent[1]?.resolve({ commandId: m.client.sent[1].commandId ?? 'cmd_y', status: 'applied' });
  await second;
  m.dispose();
});

test('[E-01] 顶栏：桌面会话多一个“设置”标签；手机（设备会话）没有；视图是设置时主区是设置页', async () => {
  const desktop = await started();
  desktop.stream.emit(helloFrame(1_000_000));
  desktop.env.runFrame();
  assert.match(page(desktop), />设置</);
  desktop.store.local((l) => ({ ...l, view: 'settings' }));
  desktop.env.runFrame();
  assert.match(page(desktop), /data-test="settings\.page"/);

  const phone = await started();
  const hello = helloFrame(1_000_000) as Hello;
  phone.stream.emit({ ...hello, session: { scope: 'device' } } as Hello);
  phone.env.runFrame();
  assert.doesNotMatch(page(phone), />设置</);
});

test('[E-01] 断开时设置里的保存都不能点', async () => {
  const h = await started();
  h.stream.emit(helloFrame(1_000_000) as StreamFrame);
  h.stream.setState({ kind: 'disconnected', since: 1, attempt: 1 });
  h.store.local((l) => ({ ...l, view: 'settings' }));
  h.env.runFrame();
  assert.equal((page(h).match(/data-test="settings\.save"[^>]*disabled=""/g) ?? []).length, 4);
});
