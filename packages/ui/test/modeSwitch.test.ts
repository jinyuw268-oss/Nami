// Scan (07 Section 8.3): A sharp banner is displayed on the top of the top when completely released; a full release of the first confirmation box and a no-order cancellation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WorldState } from '@product/projection';
import { App } from '../src/app/App.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { withDraft } from '../src/store/local.js';
import { StoreProvider } from '../src/store/react.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeClient } from './support/fakeClient.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, messageId, taskId } from './support/storeHarness.js';
import { world } from './support/chatFixtures.js';

function mount(state: WorldState) {
  const env = createFakeEnv(600_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  const client = createFakeClient();
  let n = 0;
  const store = createUiStore({
    client, world: worldModel, clock, server, newCommandId: () => cmdId(++n), newTaskId: () => taskId(++n), newMessageId: () => messageId(++n),
  });
  store.start();
  client.resolveBootstrap({ atSeq: 10, projectionVersion: worldModel.projection.projectionVersion, state: { ...state, headSeq: 10 } });
  const html = (): string => {
    env.runFrame();
    return renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: (at: number) => `T${at}` }) }));
  };
  return { store, client, html, dispose: () => { store.stop(); clock.dispose(); } };
}

test('[P2-14] 完全放开：顶栏标出当前档，横幅和窗口红框出现', async () => {
  const state = world({});
  state.mode = { value: 'full_access', since: 1, basis: [1] };
  const m = mount(state);
  await flush();
  const html = m.html();
  assert.match(html, /data-test="policy\.mode"/);
  assert.match(html, /完全放开中：Agent 的操作不再先问你，命令不在沙箱里运行/);
  assert.match(html, /data-banner-id="full_access"/);
  assert.match(html, /c-app--full-access/);
  m.dispose();
});

test('[P2-14] 确认框在场时还没发 policy.setMode', async () => {
  const m = mount(world({}));
  await flush();
  m.store.local((local) => withDraft(local, 'policy.mode.confirm', '1'));
  const html = m.html();
  assert.match(html, /data-test="policy\.full_access\.cancel"/);
  assert.equal(m.client.sent.length, 0);
  m.dispose();
});
