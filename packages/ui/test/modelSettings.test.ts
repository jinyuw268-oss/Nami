import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError } from '@product/client';
import type { ConnectionTestReport } from '@product/protocol';
import type { StreamFrame } from '@product/protocol';
import { App } from '../src/app/App.js';
import { latestConnectionReport, modelSetupHint, openModelSettings, saveProviderKey, setDefaultModel, startConnectionTest } from '../src/app/ModelSettings.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { StoreProvider } from '../src/store/react.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeClient } from './support/fakeClient.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, helloFrame, messageId, started, taskId } from './support/storeHarness.js';
import { world } from './support/chatFixtures.js';
import { TEMPLATE, offer, summary } from './support/modelFixtures.js';

// Command from the smallest "model" page of the settings (07 § 11.1): Filling key secret.set"Just write it and not read it.provider.save (as submitted)
// Select Default Model models.setDefault"Tracing Connections."provider.test"Received," after the results.provider.connection_tested; no optimistic updates.
// If no default model is set, or if the default model is not used, the dialogue view is given to the entry to this page.

test('[E-01] 保存密钥：secret.set 写进目录给的密钥位（去掉首尾空白）；这家还没配过就接着 provider.save，请求体原样是模板；密钥不进本地状态', async () => {
  const h = await started();
  const outcome = saveProviderKey(h.store, offer(false), '  sk-test-0001\n');
  assert.equal(h.client.sent[0]?.name, 'secret.set');
  assert.deepEqual(h.client.sent[0]?.params, { slot: 'provider:deepseek', value: 'sk-test-0001' });
  h.client.sent[0]?.resolve({ commandId: h.client.sent[0].commandId ?? 'cmd_x', status: 'applied', seq: 2 });
  await flush();
  assert.equal(h.client.sent[1]?.name, 'provider.save');
  assert.equal(h.client.sent[1]?.params, TEMPLATE);
  h.client.sent[1]?.resolve({ commandId: h.client.sent[1].commandId ?? 'cmd_y', status: 'applied', seq: 2 });
  assert.equal((await outcome)?.ok, true);
  h.env.runFrame();
  assert.doesNotMatch(JSON.stringify(h.store.getSnapshot().local), /sk-test/);
});

test('[E-01] 已经配过的只写密钥，不再 provider.save；密钥没写成就不往下走；空的不发', async () => {
  const h = await started();
  const configured = saveProviderKey(h.store, offer(true), 'sk-a');
  h.client.sent[0]?.resolve({ commandId: h.client.sent[0].commandId ?? 'cmd_x', status: 'applied', seq: 2 });
  assert.equal((await configured)?.ok, true);
  assert.deepEqual(h.client.sent.map((s) => s.name), ['secret.set']);
  const failed = saveProviderKey(h.store, offer(false), 'sk-b');
  h.client.sent[1]?.reject(new ApiError({ code: 'key_store_locked', status: 409, message: '', retryable: false }));
  assert.equal((await failed)?.ok, false);
  assert.deepEqual(h.client.sent.map((s) => s.name), ['secret.set', 'secret.set']);
  assert.equal(await saveProviderKey(h.store, offer(false), '   '), undefined);
});

test('[E-01] 设默认模型发 models.setDefault；测试连接发 provider.test，记下发出时的序号（结果在这之后的 provider.connection_tested 里）', async () => {
  const h = await started();
  const set = setDefaultModel(h.store, 'deepseek', 'deepseek-flash');
  assert.equal(h.client.sent[0]?.name, 'models.setDefault');
  assert.deepEqual(h.client.sent[0]?.params, { modelRef: { providerId: 'deepseek', modelId: 'deepseek-flash' } });
  h.client.sent[0]?.resolve({ commandId: h.client.sent[0].commandId ?? 'cmd_x', status: 'applied', seq: 2 });
  await set;
  const testing = startConnectionTest(h.store, 'deepseek', 'deepseek-flash');
  assert.equal(h.client.sent[1]?.name, 'provider.test');
  assert.deepEqual(h.client.sent[1]?.params, { providerId: 'deepseek', modelId: 'deepseek-flash' });
  h.client.sent[1]?.resolve({ commandId: h.client.sent[1].commandId ?? 'cmd_y', status: 'accepted' });
  const result = await testing;
  assert.equal(result.outcome.ok, true);
  assert.equal(result.afterSeq, h.store.getSnapshot().headSeq);
});

test('[E-01] 页面重开以后留下这家最近一次测试连接的结果，别家的不算', () => {
  const report = (providerId: string, at: number): ConnectionTestReport => ({ providerId, modelId: 'm', at } as never);
  assert.equal(latestConnectionReport([report('deepseek', 1), report('other', 9), report('deepseek', 2)], 'deepseek')?.at, 2);
  assert.equal(latestConnectionReport([report('other', 9)], 'deepseek'), undefined);
});

test('[E-01] 对话视图的入口：没设默认模型时写明会被拦下；默认模型用不了时写原因；能用时不出；“去设置模型”切到设置页', async () => {
  const ref = { providerId: 'deepseek', modelId: 'deepseek-flash' };
  const at = (value: typeof ref | null) => ({ ...world({}), defaultModel: { value, since: 1, basis: [1] } });
  assert.match(modelSetupHint(at(null), []) ?? '', /还没有设默认模型/);
  assert.equal(modelSetupHint(at(ref), [summary('deepseek-flash', 'F', ['no_credentials'])]), '默认模型现在用不了：未配置密钥');
  assert.equal(modelSetupHint(at(ref), [summary('deepseek-flash', 'F')]), undefined);
  const h = await started();
  openModelSettings(h.store);
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().local.view, 'settings');
});

test('[E-01] 桌面会话里没设默认模型：对话视图上方有这句话和“去设置模型”', async () => {
  const env = createFakeEnv(600_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  const client = createFakeClient();
  let n = 0;
  const store = createUiStore({ client, world: worldModel, clock, server, newCommandId: () => cmdId(++n), newTaskId: () => taskId(++n), newMessageId: () => messageId(++n) });
  store.start();
  const stream = client.resolveBootstrap({ atSeq: 10, projectionVersion: worldModel.projection.projectionVersion, state: { ...world({}), headSeq: 10 } });
  await flush();
  stream.emit({ ...helloFrame(600_000), projectionVersion: worldModel.projection.projectionVersion } as StreamFrame);
  env.runFrame();
  const html = renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: (at: number) => `T${at}` }) }));
  assert.match(html, /data-test="chat\.model-setup"[^>]*>还没有设默认模型/);
  assert.match(html, /data-test="chat\.model-setup\.go"[^>]*>去设置模型</);
  store.stop();
  clock.dispose();
});
