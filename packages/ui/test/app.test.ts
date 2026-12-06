import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ComponentEntry, StreamFrame } from '@product/protocol';
import { App } from '../src/app/App.js';
import { LoginPage } from '../src/app/pages.js';
import { StoreProvider } from '../src/store/react.js';
import { toyEvent, toyStateAt } from './support/toyWorld.js';
import { flush, harness, helloFrame, started } from './support/storeHarness.js';

// 07 Section 4,12.1: Page skeleton. Component pair renderToStaticMarkup Strings from (not available)DOM Achieved; click and focus left P1-26 It's...Playwright.

const fmt = (at: number): string => `T${at}`;
type Harness = ReturnType<typeof harness>;
const page = (h: Harness, render?: (view: string) => ReactElement | null): string =>
  renderToStaticMarkup(createElement(StoreProvider, { store: h.store, children: createElement(App, { formatTime: fmt, ...(render === undefined ? {} : { renderView: render }) }) }));
type Hello = Extract<StreamFrame, { kind: 'hello' }>;
const helloWith = (components: ComponentEntry[]): Hello => {
  const base = helloFrame(1_000_000) as Hello;
  return { ...base, components: { ...base.components, components } };
};
const comp = (slot: ComponentEntry['slot'], plugin: string): ComponentEntry =>
  ({ slot, plugin: plugin as ComponentEntry['plugin'], version: '1.0.0', trust: 'trusted', builtin: false, protected: true, state: 'active' });

test('[E-01] 第一次连接中：静态的“正在连接本机服务”页，没有顶栏，不显示任何 Agent', () => {
  const h = harness();
  const html = page(h);
  assert.match(html, /data-test="page\.connecting"/);
  assert.match(html, /正在连接本机服务/);
  assert.doesNotMatch(html, /data-test="top-bar"/);
});

test('[E-01] 已连接：顶栏（产品名、对话标签、连接状态）、主区、详情栏；没有横幅层', async () => {
  const h = await started();
  h.stream.emit(helloFrame(1_000_000));
  h.stream.setState({ kind: 'live' });
  h.env.runFrame();
  const html = page(h, (view) => createElement('p', null, `视图：${view}`));
  assert.match(html, /data-test="app"/);
  assert.match(html, /本产品/);
  assert.match(html, /aria-current="page"[^>]*>对话</);
  assert.match(html, /data-test="connection-status">已连接</);
  assert.match(html, /视图：chat/);
  assert.match(html, /选中一个 Agent 或任务看详情/);
  assert.doesNotMatch(html, /data-test="banner-layer"/);
  assert.doesNotMatch(html, /c-app--grayed/);
});

test('[E-01] 断开：整屏变灰、标签禁用、灰条写最后更新于几点；时间用注入的格式化', async () => {
  const h = await started();
  h.stream.emit(helloFrame(1_000_000));
  h.stream.setState({ kind: 'disconnected', since: 1_000_500, lastFrameAt: 1_000_000, attempt: 1 });
  h.env.runFrame();
  const html = page(h);
  assert.match(html, /c-app--grayed/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /<button[^>]*disabled=""/);
  assert.match(html, /与本机服务断开 · 最后更新于 T1000000/);
  assert.match(html, /data-test="connection-status">已断开</);
});

test('[E-01] 需要登录：未授权页写明原因，并把桌面与单独运行两种办法都写出来', async () => {
  const h = await started();
  h.stream.setState({ kind: 'unauthorized', reason: 'expired' });
  h.env.runFrame();
  const html = page(h);
  assert.match(html, /data-test="page\.unauthorized"/);
  assert.match(html, /登录已过期/);
  assert.match(html, /请从应用里重新打开窗口/);
  assert.match(html, /到运行本机服务的终端输入 login/);
});

test('[E-01] 界面版本与本机服务不一致：只显示静态说明，不显示任何状态', async () => {
  const h = harness();
  h.store.start();
  h.client.resolveBootstrap({ atSeq: 9, projectionVersion: 'other@2', state: toyStateAt(9) });
  await flush();
  h.env.runFrame();
  const html = page(h);
  assert.match(html, /data-test="page\.fault"/);
  assert.match(html, /界面版本与本机服务不一致，请重新加载/);
  assert.doesNotMatch(html, /data-test="top-bar"/);
});

test('[E-01] 推算出错：显示静态说明', async () => {
  const h = await started();
  h.stream.emit({ kind: 'event', event: toyEvent(1) });
  h.env.runFrame();
  assert.match(page(h), /推算状态时出了错/);
});

test('[E-01] 横幅超过 3 条折叠成“还有 N 条”；每条带稳定的 id 和 data-test', async () => {
  const h = await started();
  h.stream.emit({ ...helloWith(['journal', 'policy', 'sandbox', 'gateway', 'secrets'].map((slot) => comp(slot as ComponentEntry['slot'], `test.${slot}`))) });
  h.stream.setState({ kind: 'live' });
  h.env.runFrame();
  const html = page(h);
  assert.equal(html.match(/data-test="banner"/g)?.length, 3);
  assert.match(html, /还有 2 条/);
  assert.match(html, /data-banner-id="component\.journal"/);
});

test('[E-01] 第三方写的文字（插件标识）一律当文本输出，尖括号被转义', async () => {
  const h = await started();
  h.stream.emit(helloWith([comp('journal', 'test.<script>x</script>')]));
  h.stream.setState({ kind: 'live' });
  h.env.runFrame();
  const html = page(h);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /test\.&lt;script&gt;x&lt;\/script&gt;/);
});

test('[E-01] 页面里没有内联样式属性、没有内联脚本', async () => {
  const h = await started();
  h.stream.emit(helloWith([comp('journal', 'test.j')]));
  h.stream.setState({ kind: 'live' });
  h.env.runFrame();
  const html = page(h);
  assert.doesNotMatch(html, / style=/);
  assert.doesNotMatch(html, /<script/);
});

test('[E-01] 登录页：两种办法都写；登录中只写“正在登录”；失败时加一行红字', () => {
  const idle = renderToStaticMarkup(createElement(LoginPage));
  assert.match(idle, /请从应用里重新打开窗口/);
  assert.match(idle, /终端输入 login/);
  const working = renderToStaticMarkup(createElement(LoginPage, { working: true }));
  assert.match(working, /正在登录…/);
  assert.doesNotMatch(working, /终端输入 login/);
  const failed = renderToStaticMarkup(createElement(LoginPage, { failure: '登录码无效' }));
  assert.match(failed, /role="alert"/);
  assert.match(failed, /登录没有成功：登录码无效/);
});

test('[E-01] 被拒绝：整屏变灰、红条写服务端的话、小字是错误码、有“重新连接”按钮（07 第 12.1 节）', async () => {
  const h = await started();
  h.stream.emit(helloFrame(1_000_000));
  h.stream.setState({ kind: 'rejected', status: 403, code: 'bad_host', message: '主机名 <b>不对</b>' });
  h.env.runFrame();
  const html = page(h);
  assert.match(html, /c-app--grayed/);
  assert.match(html, /本机服务拒绝了这个连接：主机名 &lt;b&gt;不对&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /<small[^>]*>bad_host<\/small>/);
  assert.match(html, /data-test="banner\.reconnect"[^>]*>重新连接</);
  assert.match(html, /data-test="connection-status">连接被拒绝</);
});
