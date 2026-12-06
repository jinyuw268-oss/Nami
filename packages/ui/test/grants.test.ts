// Page of authorization (05 Section 6.5): Effective authorization is listed in the settings, denoting issuance grant.revoke...not listed as cancelled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ApprovalId, DeviceId, GrantId } from '@product/protocol';
import type { GrantState, WorldState } from '@product/projection';
import { SettingsPage } from '../src/app/SettingsPage.js';
import { revokeGrant } from '../src/app/GrantsSection.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { StoreProvider } from '../src/store/react.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeClient } from './support/fakeClient.js';
import { tracked, world } from './support/chatFixtures.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, messageId, taskId } from './support/storeHarness.js';

const grantId = (n: number): GrantId => `grt_${String(n).padStart(26, '0')}` as GrantId;
const deviceId = `dev_${'9'.padStart(26, '0')}` as DeviceId;

function grant(n: number, extra: Partial<GrantState> = {}): GrantState {
  return {
    grantId: grantId(n), kind: 'site', scope: 'always',
    matcher: { kind: 'site', rule: { host: `host-${n}.example`, subdomains: false } },
    appliesTo: 'team', origin: { kind: 'settings' },
    createdSeq: n, createdBy: { kind: 'user' }, status: tracked('active', n), uses: 2,
    ...extra,
  };
}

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
    return renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(SettingsPage, { formatTime: (at: number) => `T${at}` }) }));
  };
  return { store, client, html, dispose: () => { store.stop(); clock.dispose(); } };
}

test('[P2-14] 设置里列出有效授权，已撤销的不出现；撤销发 grant.revoke', async () => {
  const active = grant(1);
  const phone = grant(2, {
    matcher: { kind: 'site', rule: { host: 'phone.example', subdomains: true } },
    origin: { kind: 'approval', approvalId: `apr_${'3'.padStart(26, '0')}` as ApprovalId },
    createdBy: { kind: 'user', deviceId },
    uses: 0,
  });
  const revoked = grant(3, { status: tracked('revoked', 4), matcher: { kind: 'site', rule: { host: 'gone.example', subdomains: false } } });
  const state = world({});
  state.grants = { [active.grantId]: active, [phone.grantId]: phone, [revoked.grantId]: revoked };
  const m = mount(state);
  await flush();
  const html = m.html();
  assert.match(html, /data-test="grants\.section"/);
  assert.match(html, /host-1\.example/);
  assert.match(html, /以后都/);
  assert.match(html, /全队/);
  assert.match(html, /你批准/);
  assert.match(html, /用过 2 次/);
  assert.match(html, /在设置里添加/);
  assert.match(html, /T1000/);
  assert.match(html, /phone\.example 及其所有子域名/);
  assert.match(html, /在一台设备上批准/);
  assert.match(html, /来自一次审批/);
  assert.doesNotMatch(html, /gone\.example/);
  assert.match(html, /data-test="grants\.revoke"/);
  assert.equal(m.client.sent.length, 0);
  const outcome = revokeGrant(m.store, active.grantId);
  assert.equal(m.client.sent.length, 1);
  assert.equal(m.client.sent[0]?.name, 'grant.revoke');
  assert.deepEqual(m.client.sent[0]?.params, { grantId: active.grantId });
  m.client.sent[0]?.resolve({ commandId: m.client.sent[0].commandId ?? cmdId(1), status: 'applied', seq: 11, events: [11] });
  await outcome;
  m.dispose();
});
